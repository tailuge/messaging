// Match-result upload: the write path ported from the scoreboard's
// /api/match-results. The record building, the replay split, the Elo math and
// the exact command list of the writes all live here.
//
// WRITES_ENABLED is the one switch deciding whether that command list is sent.
// It is true: an upload runs the read (`HMGET elo:<ruleType>`, so the Elo maths
// sees live ratings), sends the SET/ZADD/ZREMRANGEBYRANK/HSET list as one
// pipeline and answers 201 with the record it built. Flip it to false to get the
// dry run back — same read, same answer, no KV write — which is the off-ramp if
// the writes ever need to stop quickly; the handler body needs no other edit.
//
// Imports follow the rule that njs enforces: one default export per module,
// members aliased locally. Named imports fail at load time with
// "Non-default import is not supported".
import upstash from './upstash.njs';
import nchanMeta from './nchan_meta.js';
import clubpoints from './clubpoints.njs';

// One upload is a read (HMGET for the Elo maths) plus one write pipeline, so it
// gets its own line in the per-caller KV counters.
const kvMatch = upstash.scoped("match");
const netBucketBatch = upstash.netBucketBatch;
const estimateResponseHeaderBytes = upstash.estimateResponseHeaderBytes;
const geoForRequest = nchanMeta.geoForRequest;

// Only failures are logged: a successful upload is a routine write, and the old
// entry line (plus one per write) drowned the dashboard's NJS log panel. Every
// line this module still writes carries LOG_TAG, so failures stay greppable in
// njs_error.log — the same file /api/stats tails for the dashboard.
const LOG_TAG = "MATCH-RESULT: ";

function logMatchResult(message) {
    ngx.log(ngx.ERR, LOG_TAG + message);
}

// The single place the port decides whether it is allowed to mutate the KV.
const WRITES_ENABLED = true;

// This route's row in the usage page's bytes-by-route table. The slug has to
// match API_SLUGS in nchan_meta.js and apiSlug in api.njs: readNet turns every
// `e:<slug>`/`c:<slug>` key into one row labelled `/api/<slug>`.
const ROUTE_SLUG = "match-results";

// Kept identical to the scoreboard: the replay blob lives for 5 days, and the
// recent-matches window is the newest 32 entries (ranks 0 to -33).
const REPLAY_TTL_S = 432000;
const MATCH_RESULTS_KEY = "match_results";
const MATCH_RESULTS_TRIM = -33;
// Ranks 0 to -33, i.e. the newest 32 entries, are what the sorted set keeps.
// /api/summary reads that whole window at once and serves any smaller limit by
// slicing, so there is one cached read and one key to invalidate.
const MATCH_RESULTS_WINDOW = -MATCH_RESULTS_TRIM - 1;

// Classic Elo, per the spec: K = 32, no deviation, no volatility, no decay.
const K_FACTOR = 32;
const DEFAULT_RATING = 1500;

// The three counters noteApiOut writes in api.njs, repeated here because that
// helper is private to the dispatcher and this module answers its own requests
// rather than going through it. Same keys, same meaning: egress bytes, call
// count, and the request body total the footer chart reads.
function noteResponseBytes(r, payload, status) {
    const minute = Math.floor(Date.now() / 60000);
    const updates = [
        ["e:" + ROUTE_SLUG, payload.length],
        ["c:" + ROUTE_SLUG, 1],
        ["api.hdr_out", estimateResponseHeaderBytes(r, status || 200)],
    ];
    const inBytes = parseInt(r.headersIn['content-length'], 10);
    if (inBytes > 0) updates.push(['api.in', inBytes]);
    netBucketBatch(minute, updates);
}

// The response writer, the one place a reply leaves this module. It counts the
// reply so the usage page has a row for this route, and logs the unhappy path:
// any non-2xx answer is recorded with its status and body, so a bad upload is
// visible without each call site remembering to log. Success logs nothing.
function json(r, status, obj) {
    const payload = JSON.stringify(obj);
    r.headersOut['Content-Type'] = 'application/json';
    noteResponseBytes(r, payload, status);
    if (status >= 400) logMatchResult("answered " + status + " body=" + payload);
    r.return(status, payload);
}

// 8 random hex chars, the scoreboard's getUID algorithm, inlined because nothing
// bundles that TypeScript helper into the image. Replay keys and URLs keep the
// shape the scoreboard's readers (and any issued URL) expect.
function uid() {
    return "xxxxxxxx".replace(/x/g, function () {
        return Math.floor(Math.random() * 16).toString(16);
    });
}

// UTC day, the elo-history hash field, exactly as the scoreboard writes it.
function historyDate(ms) {
    return new Date(ms).toISOString().split("T")[0];
}

// ---- ratings ---------------------------------------------------------------

// One stored rating hash value. Anything unreadable is treated as a fresh player
// rather than an error: the upload must still succeed, and an unknown player
// starts at 1500 by the spec.
function readRating(raw) {
    let parsed = null;
    if (raw) {
        try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
    }
    const stored = parsed && typeof parsed === "object" ? parsed : {};
    const rating = Math.round(Number(stored.rating));
    return {
        rating: Number.isFinite(rating) ? rating : DEFAULT_RATING,
        gamesPlayed: parseInt(stored.gamesPlayed, 10) || 0,
        wins: parseInt(stored.wins, 10) || 0,
        losses: parseInt(stored.losses, 10) || 0,
    };
}

// All seven existing keys, so no reader can break on a missing field. rd and
// volatility are inert now, but they stay because /api/elo and the player page
// still read the hash expecting them.
function ratingJson(rating, gamesPlayed, wins, losses, lastUpdated) {
    return JSON.stringify({
        rating: rating,
        rd: 0,
        volatility: 0,
        lastUpdated: lastUpdated,
        gamesPlayed: gamesPlayed,
        wins: wins,
        losses: losses,
    });
}

// Plain Elo. Both stored ratings are rounded to integers, one integer delta is
// computed, and the loser loses exactly what the winner gains — rounding the two
// new values independently would let that drift by a point. Both players carry
// the same `lastUpdated`, which is what the Glicko writer did.
function planRatings(winnerRaw, loserRaw, now) {
    const winner = readRating(winnerRaw);
    const loser = readRating(loserRaw);
    const expected = 1 / (1 + Math.pow(10, (loser.rating - winner.rating) / 400));
    const delta = Math.round(K_FACTOR * (1 - expected));
    return {
        delta: delta,
        winnerBefore: winner.rating,
        loserBefore: loser.rating,
        winnerAfter: winner.rating + delta,
        loserAfter: loser.rating - delta,
        winnerJson: ratingJson(winner.rating + delta, winner.gamesPlayed + 1, winner.wins + 1, winner.losses, now),
        loserJson: ratingJson(loser.rating - delta, loser.gamesPlayed + 1, loser.wins, loser.losses + 1, now),
    };
}

// ---- record ----------------------------------------------------------------

// The stored record: the posted body minus replayData, plus id, timestamp,
// hasReplay and geo. No allowlist — the lobby's recent-matches row keeps gaining
// fields, so anything the client sends is carried through.
//
// Geo comes last and only after the rest of the record is assembled, so the one
// thing here that can block on a network fetch (a cold ip_cache entry) never
// runs for a record that could not be built. The caller needs no separate timer:
// geoForRequest already bounds its own lookup.
async function buildRecord(r, body, replayData) {
    const record = {};
    const keys = Object.keys(body);
    for (let i = 0; i < keys.length; i += 1) {
        if (keys[i] === "replayData") continue;
        record[keys[i]] = body[keys[i]];
    }
    // Passed through unvalidated: rule types outside the five game types are
    // posted today (reveal is one), and the scoreboard stores whatever it gets.
    if (typeof record.ruleType === "undefined") record.ruleType = "nineball";
    record.id = uid();
    record.timestamp = Date.now();
    if (replayData) record.hasReplay = true;
    // The shared helper from nchan_meta.js: same ip_cache entry and the same
    // geo.* counters as presence traffic, so a cold upload seeds the entry the
    // lobby will read rather than warming a cache of its own.
    const geo = await geoForRequest(r);
    if (geo.country && geo.country !== "XX") {
        record.locationCountry = geo.country;
        if (geo.city) record.locationCity = geo.city;
    }
    return record;
}

// ---- recent matches (read by /api/summary) ---------------------------------

// Only these fields are read by the lobby's match table (src/client/info-panel.js):
// the rule icon, winner/loser and scores, the Ago and City columns, the replay
// button (id, locationCountry) and the arena/club/card decorations.
// Everything else in the uploaded result - user agent, browser, os, version,
// winner/loser ids, the bot flag - is dropped before the response is cached, so
// it is not re-served on every summary request. The full entry stays untouched
// in Upstash for the scoreboard.
const LOBBY_MATCH_FIELDS = [
    "id",
    "ruleType",
    "winner",
    "winnerScore",
    "loser",
    "loserScore",
    "timestamp",
    "locationCity",
    "locationCountry",
    "arenaId",
    "club",
    "card",
    "tableSize",
    "freeaim",
    "berserk",
];

function lobbyMatch(entry) {
    const match = {};
    for (let i = 0; i < LOBBY_MATCH_FIELDS.length; i += 1) {
        const field = LOBBY_MATCH_FIELDS[i];
        if (entry[field] !== undefined) match[field] = entry[field];
    }
    return match;
}

// The whole window, projected and serialised once, in a zone with no timeout:
// the entry lives until the process restarts and every upload deletes it. One
// key for the whole window keeps that invalidation to a single delete.
const RECENT_MATCHES_CACHE_KEY = "mr:recent";

function invalidateRecentMatches() {
    const dict = ngx.shared.match_results_cache;
    if (dict) dict.delete(RECENT_MATCHES_CACHE_KEY);
}

// A hit needs no serialisation of its own: the cached entry is already the JSON
// array the summary response embeds. Unreadable entries are dropped rather than
// trusted, since with no timeout a corrupt value would never age out.
function cachedRecentMatches() {
    const dict = ngx.shared.match_results_cache;
    if (!dict) return null;
    const raw = dict.get(RECENT_MATCHES_CACHE_KEY);
    if (!raw) return null;
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch (e) {
        dict.delete(RECENT_MATCHES_CACHE_KEY);
        return null;
    }
    if (!Array.isArray(parsed)) {
        dict.delete(RECENT_MATCHES_CACHE_KEY);
        return null;
    }
    return parsed;
}

// The newest matches for /api/summary, newest first. The KV read and the one
// JSON.stringify happen on a fill only; every later call parses the cached array
// and slices it.
async function recentMatches(limitMatches) {
    let matches = cachedRecentMatches();
    if (!matches) {
        const members = await kvMatch.redis("ZREVRANGE", MATCH_RESULTS_KEY, "0", String(MATCH_RESULTS_WINDOW - 1));
        matches = (Array.isArray(members) ? members : []).map((member) => lobbyMatch(JSON.parse(member)));
        const dict = ngx.shared.match_results_cache;
        if (dict) dict.set(RECENT_MATCHES_CACHE_KEY, JSON.stringify(matches));
    }
    return matches.slice(0, limitMatches);
}

// ---- writes ----------------------------------------------------------------

// The command list this upload would issue, built whether or not it will be sent
// so the dry run and the real write differ in exactly one place. The one read
// lives here: HMGET, because the Elo maths needs both current ratings before the
// HSETs can be planned.
async function planWrites(record, replayData) {
    const commands = [];
    if (replayData) commands.push(["SET", "match_replay:" + record.id, replayData, "EX", REPLAY_TTL_S]);
    commands.push(["ZADD", MATCH_RESULTS_KEY, record.timestamp, JSON.stringify(record)]);
    commands.push(["ZREMRANGEBYRANK", MATCH_RESULTS_KEY, 0, MATCH_RESULTS_TRIM]);
    // Ratings only move for a two-player result. Bot games carry a `loser`, so
    // they count; a solo or reveal upload does not.
    if (typeof record.loser === "undefined" || !record.loser) return commands;

    const ratingKey = "elo:" + record.ruleType;
    const current = await kvMatch.redis("HMGET", ratingKey, record.winner, record.loser);
    const ratings = planRatings(
        current ? current[0] : null,
        current ? current[1] : null,
        record.timestamp
    );
    const date = historyDate(record.timestamp);
    commands.push(["HSET", ratingKey, record.winner, ratings.winnerJson]);
    commands.push(["HSET", ratingKey, record.loser, ratings.loserJson]);
    // A hash, not a sorted set: field = UTC date, value = the integer rating.
    // A second result on the same day overwrites that day's point.
    commands.push(["HSET", "elo-history:" + record.ruleType + ":" + record.winner, date, String(ratings.winnerAfter)]);
    commands.push(["HSET", "elo-history:" + record.ruleType + ":" + record.loser, date, String(ratings.loserAfter)]);
    return commands;
}

// Happy path only: a malformed body throws and is answered 500 by the catch
// below, which is the spec's stance (no input validation on this route).
async function matchResult(r) {
    try {
        const body = JSON.parse(r.requestText || "{}");
        // Crawler uploads are acknowledged but never stored: the Facebook link
        // preview bot posts here with its own userAgent and no real match.
        if (typeof body.userAgent === "string" && body.userAgent.indexOf("facebookexternalhit") !== -1) {
            return json(r, 201, body);
        }
        const replayData = body.replayData;
        const record = await buildRecord(r, body, replayData);
        const commands = await planWrites(record, replayData);
        if (WRITES_ENABLED) {
            try {
                await kvMatch.redisPipeline(commands);
            } finally {
                // Dropped even if the pipeline failed: a partial write may have
                // landed, and one refetch is cheaper than a list that stays stale
                // until the next restart. The dry run invalidates nothing.
                invalidateRecentMatches();
            }
            if (record.club) {
                const twoPlayers = record.loserScore != null;
                const points = record.winnerScore + (twoPlayers ? record.loserScore : 0);
                await clubpoints.addPoints(record.club, points, twoPlayers ? 2 : 1);
            }
        }
        return json(r, 201, record);
    } catch (e) {
        logMatchResult("failed: " + (e && e.stack ? e.stack : e));
        return json(r, 500, { error: 'Internal Server Error', message: e && e.message ? e.message : String(e) });
    }
}

// Exported on the default (the only kind of import this njs accepts) so the pure
// record building and the Elo maths can be exercised without the route.
export default { matchResult, recentMatches, buildRecord, planWrites, planRatings, readRating, uid, WRITES_ENABLED };
