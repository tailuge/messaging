// The Upstash helpers live in upstash.njs so another API module can publish
// through the same code instead of copying it; `up.*` accounting in net_stats
// therefore covers every caller. The module is imported by its default export
// because this njs rejects named imports ("Non-default import is not
// supported"), so the members are aliased here and the call sites below are
// unchanged.
import upstash from './upstash.njs';
// The match-result write path lives in matchresult.njs; the router only
// dispatches to it, so this file stays a dispatcher.
import matchresult from './matchresult.njs';
// Club points (one KV key, in-memory cache with ETag) live in clubpoints.njs.
import clubpoints from './clubpoints.njs';
// Pending club submissions (one KV key, no cache) live in clubpending.njs.
import clubpending from './clubpending.njs';
// Built-in njs module, OpenSSL-backed and synchronous. Only summaryBody() uses
// it, to derive the response validator.
import crypto from 'crypto';

const netBucket = upstash.netBucket;
const netBucketBatch = upstash.netBucketBatch;
const estimateResponseHeaderBytes = upstash.estimateResponseHeaderBytes;
// One KV scope per feature that reaches Upstash, so /api/net/history can rank
// them separately instead of showing a single `up.*` lump: the usage pipeline,
// the arena, and the lobby summary (hiscores, ELO). The recent-matches read is
// matchresult.njs's, so it lands under `up.match.*`.
const kvUsage = upstash.scoped("usage");
const kvArena = upstash.scoped("arena");
const kvSummary = upstash.scoped("summary");

function json(r, status, obj) {
    return jsonText(r, status, JSON.stringify(obj));
}

// The response writer for bodies that are already serialised. A summary_cache
// entry is stored as the exact JSON the response carries, so a cache hit hands
// the string straight back instead of parsing it for json() to stringify it
// again. The byte count is identical either way, and this is the payload the
// caller would have sent.
function jsonText(r, status, payload) {
    r.headersOut['Content-Type'] = 'application/json';
    noteApiOut(r, payload, status);
    r.return(status, payload);
}

function logApi(message) {
    ngx.log(ngx.ERR, "API: " + message);
}

// Routes collapse to a fixed set of slugs so the zone stays bounded; the prefix
// test keeps /api/usage/<metric> on the "usage" row.
function apiSlug(uri) {
    if (uri === '/api/summary') return 'summary';
    if (uri.indexOf('/api/usage') === 0) return 'usage';
    if (uri.indexOf('/api/arena') === 0) return 'arena';
    if (uri.indexOf('/api/hiscores') === 0) return 'hiscores';
    if (uri === '/api/match-results') return 'match-results';
    if (uri === '/api/clubs/points') return 'clubs-points';
    if (uri === '/api/clubs/pending') return 'clubs-pending';
    if (uri === '/api/hello') return 'hello';
    return 'other';
}

// `payload` is already built by the caller; counting it is a length read.
// These are pre-gzip bytes.
function noteApiOut(r, payload, status) {
    const minute = Math.floor(Date.now() / 60000);
    const slug = apiSlug(r.uri);
    const updates = [
        ['e:' + slug, payload.length],
        ['c:' + slug, 1],
        ['api.hdr_out', estimateResponseHeaderBytes(r, status || 200)],
    ];
    const inBytes = parseInt(r.headersIn['content-length'], 10);
    if (inBytes > 0) updates.push(['api.in', inBytes]);
    netBucketBatch(minute, updates);
}

// Liveness test endpoint. Deliberately reports nothing about the environment
// (it used to echo UPSTASH_URL).
async function hello(r) {
    r.headersOut['Content-Type'] = 'text/plain';
    noteApiOut(r, "hello\n", 200);
    r.return(200, "hello\n");
}

// Every metric the usage dashboard charts: the language pages, the game/blog
// pages (map, reveal), and the activity counters (lobby traffic, game activity,
// challenges, accepts). `onlinePeakUsage` rides along: it is the daily peak of
// online users, written by nchan_meta.js as it rises in exactly this shape, and
// listed here so one GET /api/usage answers it too. GET /api/usage returns them
// all in one response, which is cached for an hour as a single
// summary_cache entry below, so a dashboard load costs one cached read instead
// of one backend read per metric.
const USAGE_KEYS = ["chineseUsage", "koreanUsage", "germanUsage", "turkishUsage", "vietnameseUsage", "japaneseUsage", "spanishUsage", "dutchUsage", "snookerUsage", "nineballUsage", "eightballUsage", "threecushionUsage", "mapUsage", "revealUsage", "challengeUsage", "lobbyUsage", "gameUsage", "createTableUsage", "joinTableUsage", "completeUsage", "onlinePeakUsage"];
const USAGE_METRIC_RE = /^[a-zA-Z0-9_-]+$/;
// Daily counts only change once a day, so the usage dashboard reads are cached
// for an hour via an explicit per-entry TTL overriding summary_cache's 30s
// zone default. Mind the units: the njs shared-dict TTL argument is
// MILLISECONDS, while the zone's `timeout=` directive takes nginx time syntax
// (seconds).
const ONE_HOUR_MS = 60 * 60 * 1000;
const USAGE_CACHE_TTL_MS = ONE_HOUR_MS;

// One in-memory entry of pending usage counts, in the net_stats zone beside the
// minute buckets: `u:pending` holds a JSON object of `<metric>Usage` -> count.
// readNet() only ever reads `n:<minute>` keys, so /api/net/history never sees
// it, and the zone's 7d default TTL is the only lifetime it needs (losing it
// loses just the pending batch). Restart-lossy by design, like every other
// counter in that zone.
const USAGE_PENDING_KEY = "u:pending";
// Counted across all metrics, not per metric, so twenty-five calls to one
// metric flush whatever the others have accumulated too.
const USAGE_FLUSH_AT = 25;

// Records one occurrence of `metric` for today (UTC). Counters live in the same
// Upstash sorted sets the scoreboard's usage dashboard reads: key
// `<metric>Usage`, member `{"date":"YYYY-MM-DD"}`, score = running daily count.
//
// Counted in memory and written in batches: only the call that reaches the
// threshold reaches Upstash, and it sends ONE pipeline with one ZINCRBY per
// distinct metric carrying that metric's accumulated amount (typically 1-3
// commands, at most USAGE_FLUSH_AT). Two known holes, both accepted: the two
// nginx workers can lose an increment when they race on the shared dict's
// get/set pair, and a failed flush is logged and its batch dropped. The member
// date is read at flush time, so the batch is attributed to the UTC day it
// flushes on.
async function usage(r) {
    const match = r.uri.match(/^\/api\/usage\/(.+)$/);
    if (!match) return json(r, 400, { error: "Missing key" });
    let metric;
    try {
        metric = decodeURIComponent(match[1]);
    } catch (e) {
        return json(r, 400, { error: "Invalid metric name" });
    }
    if (!USAGE_METRIC_RE.test(metric)) return json(r, 400, { error: "Invalid metric name" });

    const key = metric.endsWith("Usage") ? metric : metric + "Usage";
    const dict = ngx.shared.net_stats;
    const raw = dict.get(USAGE_PENDING_KEY);
    let pending = {};
    if (raw) {
        try { pending = JSON.parse(raw) || {}; } catch (e) { pending = {}; }
    }
    pending[key] = (parseInt(pending[key], 10) || 0) + 1;

    const keys = Object.keys(pending);
    let total = 0;
    for (let i = 0; i < keys.length; i += 1) total += pending[keys[i]];

    if (total < USAGE_FLUSH_AT) {
        dict.set(USAGE_PENDING_KEY, JSON.stringify(pending));
    } else {
        // Reset before awaiting: calls arriving during the round trip start a
        // fresh batch instead of being wiped out with this one.
        dict.set(USAGE_PENDING_KEY, "{}");
        const date = new Date().toISOString().split("T")[0];
        const member = JSON.stringify({ date: date });
        const commands = [];
        for (let i = 0; i < keys.length; i += 1) {
            commands.push(["ZINCRBY", keys[i], String(pending[keys[i]]), member]);
        }
        try {
            await kvUsage.redisPipeline(commands);
        } catch (e) {
            logApi("usage flush failed keys=" + keys.join(",") + ": " + (e && e.message ? e.message : e));
        }
    }

    // Nothing reads this response: src/client/logusage.js only checks r.ok.
    // Answer with an empty body so a counter write sends no payload, and record
    // the call (zero response bytes) before returning. Every call answers 200,
    // including one whose flush failed.
    noteApiOut(r, "");
    return r.return(200);
}

function normalizeUsage(result) {
    const rows = [];
    if (!Array.isArray(result)) return rows;

    for (let i = 0; i < result.length; i += 1) {
        let member;
        let score;
        if (Array.isArray(result[i])) {
            member = result[i][0];
            score = result[i][1];
        } else if (i + 1 < result.length && typeof result[i] !== "object") {
            member = result[i];
            score = result[++i];
        } else if (result[i] && typeof result[i] === "object") {
            member = result[i].value;
            score = result[i].score;
        }

        try {
            const parsed = typeof member === "string" ? JSON.parse(member) : member;
            const count = Number(score);
            if (parsed && parsed.date && Number.isFinite(count)) {
                rows.push({ date: parsed.date, count });
            } else {
                logApi("usage malformed entry member=" + String(member) + " score=" + String(score));
            }
        } catch (e) {
            logApi("usage member parse failed: " + (e && e.message ? e.message : e));
        }
    }
    rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    return rows;
}

async function usageStats(r) {
    // One entry for the whole set, so the dashboard's single fetch is served
    // from the shared dict for USAGE_CACHE_TTL_MS and only a miss reaches
    // Upstash. Counts change at most once a day, so the hour is
    // invisible — there is deliberately no invalidation on write.
    const cacheKey = "usage:all";
    const cached = ngx.shared.summary_cache.get(cacheKey);
    if (cached) return etagJsonText(r, cached);

    let results;
    try {
        // Every ZRANGE in one pipeline request rather than one round trip per
        // key: this is the only place the whole set is read.
        results = await kvUsage.redisPipeline(USAGE_KEYS.map(function (key) {
            return ["ZRANGE", key, "0", "-1", "WITHSCORES"];
        }));
    } catch (e) {
        logApi("usage fetch failed: " + (e && e.stack ? e.stack : e));
        throw e;
    }

    const data = {};
    for (let i = 0; i < USAGE_KEYS.length; i += 1) {
        data[USAGE_KEYS[i]] = normalizeUsage(results[i]);
    }
    const payload = JSON.stringify(data);
    ngx.shared.summary_cache.set(cacheKey, payload, USAGE_CACHE_TTL_MS);
    return etagJsonText(r, payload);
}

// GET /api/usage/<metric> — daily counts for one metric, shaped as
// [{date,count}] for the usage dashboard's charts.
async function usageSeries(r) {
    const match = r.uri.match(/^\/api\/usage\/(.+)$/);
    if (!match) return json(r, 400, { error: "Missing key" });
    let metric;
    try {
        metric = decodeURIComponent(match[1]);
    } catch (e) {
        return json(r, 400, { error: "Invalid metric name" });
    }
    if (!USAGE_METRIC_RE.test(metric)) return json(r, 400, { error: "Invalid metric name" });

    const keyName = metric.endsWith("Usage") ? metric : metric + "Usage";
    const cacheKey = "usage:" + keyName;
    const cached = ngx.shared.summary_cache.get(cacheKey);
    if (cached) return etagJsonText(r, cached);

    const result = await kvUsage.redis("ZRANGE", keyName, "0", "-1", "WITHSCORES");
    const rows = normalizeUsage(result);
    const payload = JSON.stringify(rows);
    ngx.shared.summary_cache.set(cacheKey, payload, USAGE_CACHE_TTL_MS);
    return etagJsonText(r, payload);
}

// GET /api/summary — lobby scoreboard, backed by the same Upstash KV the
// scoreboard writes. The whole response is cached in the njs shared dict for
// SUMMARY_CACHE_TTL_MS (120s, passed explicitly so the zone's 30s default keeps
// serving the sagu hiscores entry), keyed by both params.
// Order is not alphabetical: the lobby renders one rankings table per key in
// this list, top to bottom, so this array is the panel's layout.
const RULE_TYPES = ["threecushion", "sagu", "snooker", "nineball", "eightball", "libre"];
// The ELO ranking reads every player in every rule type, so it is cached for an
// hour independently of the response cache's 120s TTL. Same milliseconds rule
// as ONE_HOUR_MS above.
const ELO_CACHE_TTL_MS = ONE_HOUR_MS;
// The summary response itself: 120s, passed as an explicit per-entry TTL
// (milliseconds) so the zone's 30s default still applies to the sagu hiscores
// entry, which passes none.
const SUMMARY_CACHE_TTL_MS = 120 * 1000;

function positiveInt(value, fallback) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

// The caller hands over JSON ScoreData members already ordered by Redis
// (ZREVRANGE, high-to-low), so the panel's best-score-first order comes straight
// from the sorted set and nothing is re-sorted or reversed here.
function parseHiscores(result) {
    const members = (Array.isArray(result) ? result : []).map((member) => JSON.parse(member));
    return members.map((s) => ({
        name: s.name,
        id: s.id,
        score: Math.floor(s.score),
    }));
}

// Inactivity decay, mirroring the scoreboard's applyInactivity(): RD grows with
// the days since the last rated game, up to 350, and the rating itself is left
// alone. Glicko's tuning constant is 50, same as the TS side.
const INACTIVITY_C = 50;
const MAX_RD = 350;
const MS_PER_DAY = 86400000;

function decayedRd(p) {
    const storedRd = typeof p.rd === "number" ? p.rd : MAX_RD;
    // A missing or zero lastUpdated means "never", which the cap already covers.
    const days = (Date.now() - (p.lastUpdated || 0)) / MS_PER_DAY;
    return Math.min(Math.sqrt(storedRd * storedRd + INACTIVITY_C * INACTIVITY_C * days), MAX_RD);
}

function parseTopPlayers(result, limitElo) {
    // The hash field is the player name; the stored value has no name of its own.
    const hash = scoresFromHgetall(result);
    // Ordered on the rounded conservative rating (rating - 2*decayed RD), the same
    // key /elo sorts on, so these rows are the scoreboard's rows in the same order.
    // The number kept for the lobby stays the rating itself: decay only inflates
    // RD, so the shown values are /elo's Rating column and need not descend. Equal
    // conservative ratings keep the hash's arbitrary order, as on /elo.
    const players = Object.keys(hash).map((name) => {
        const p = JSON.parse(hash[name]);
        const rd = decayedRd(p);
        return {
            name: name,
            rating: Math.round(p.rating),
            conservativeRating: Math.round(p.rating - 2 * rd),
        };
    });
    players.sort((a, b) => b.conservativeRating - a.conservativeRating);
    // Trimmed here, while the ELO list is built for the cache, so only the rows the
    // lobby draws ever leave the box; the response body is cached from that result.
    return players.slice(0, limitElo).map((p) => ({ name: p.name, rating: p.rating }));
}

// Only the rules whose HiScore table the lobby renders. Eightball has no
// HiScore table in the panel at all. Sagu has its own feed (/api/hiscores/sagu)
// for the challenge page, and the summary reads the same set for the panel's
// four rows. Pinned rather than derived from RULE_TYPES, because the panel's
// table list is a layout choice. The set name is `hiscore<rule>`, so an id with
// a colon reads `hiscorethreecushion:traditional`. ELO rankings are unaffected
// either way - summaryTopPlayers() reads every rule's hash.
const HISCORE_RULE_TYPES = ["snooker", "nineball", "threecushion", "threecushion:traditional", "sagu", "libre"];

// ZREVRANGE, because the sorted set is scored by the game score: index 0 is the
// best run. ZRANGE here would return the four worst scores instead. The reads
// ride in one pipeline request: commands are still billed individually, so this
// saves round trips, not bytes. Order is preserved, so results[i] is still
// HISCORE_RULE_TYPES[i]'s set.
async function readHiscores() {
    const results = await kvSummary.redisPipeline(
        HISCORE_RULE_TYPES.map((rule) => ["ZREVRANGE", `hiscore${rule}`, "0", "3"])
    );
    const hiscores = {};
    for (let i = 0; i < HISCORE_RULE_TYPES.length; i += 1) {
        hiscores[HISCORE_RULE_TYPES[i]] = parseHiscores(results[i]);
    }
    return hiscores;
}

// GET /api/hiscores/sagu — only the sagu HiScores, best run first. The lobby's
// /api/summary reads every rule's sorted set plus the ELO hashes and the recent
// matches, but trims each to four rows; a page that shows one rule and a longer
// list should not pay for the other five. No TTL argument, so the entry lives for the
// summary_cache zone's 30s default; the summary response passes its own 120s TTL.
// The browser cache window matches /api/summary's 60s, so both pages share one
// browser staleness budget; the challenge page reads this feed
// once per load and folds a run it just uploaded into its own copy, so it never
// depends on a refetch returning the new row.
async function saguHiscores(r) {
    r.headersOut['Cache-Control'] = 'public, max-age=60, s-maxage=60';
    const rule = "sagu";
    const limit = Math.min(Math.max(positiveInt(r.args.limit, 40), 1), 100);
    const cacheKey = "hiscores:" + rule + ":" + limit;
    const cached = ngx.shared.summary_cache.get(cacheKey);
    if (cached) return etagJsonText(r, cached);

    // The challenge page's rail lists the top 60 and asks for that many; the
    // read is an inclusive 0-(limit-1) range, best first.
    let result;
    try {
        result = await kvSummary.redis("ZREVRANGE", `hiscore${rule}`, "0", String(limit - 1));
    } catch (e) {
        logApi("sagu hiscores read failed: " + (e && e.message ? e.message : e));
        return json(r, 502, { error: "Upstream error", message: e && e.message ? e.message : String(e) });
    }
    const payload = JSON.stringify({ ruleType: rule, hiscores: parseHiscores(result) });
    ngx.shared.summary_cache.set(cacheKey, payload);
    return etagJsonText(r, payload);
}

async function summaryTopPlayers(limitElo) {
    const key = `topPlayers:${limitElo}`;
    const cached = ngx.shared.summary_cache.get(key);
    if (cached) return JSON.parse(cached);

    // One pipeline for every rule's hash, for the same round-trip reason as
    // readHiscores. Ordered, so results[i] is RULE_TYPES[i]'s hash.
    const results = await kvSummary.redisPipeline(RULE_TYPES.map((rule) => ["HGETALL", `elo:${rule}`]));
    const topPlayers = {};
    for (let i = 0; i < RULE_TYPES.length; i += 1) {
        topPlayers[RULE_TYPES[i]] = parseTopPlayers(results[i], limitElo);
    }
    ngx.shared.summary_cache.set(key, JSON.stringify(topPlayers), ELO_CACHE_TTL_MS);
    return topPlayers;
}

// Both the cache hit and the miss arrive here with the body already serialised,
// so the tag is a digest of that string: no extra entry to keep in the zone, and
// a same-size update (a hiscore going 41 -> 42) still moves the tag. Truncated to
// eight hex characters because the header rides on every response, 304s included;
// 32 bits is ample for a cache validator, where a collision costs one stale body.
// Weak, because gzip weakens a strong tag anyway (the filter rewrites it to W/...
// when it compresses the body).
function etagJsonText(r, payload) {
    const etag = 'W/"' + crypto.createHash('md5').update(payload).digest('hex').slice(0, 8) + '"';
    r.headersOut['ETag'] = etag;
    if (r.headersIn['if-none-match'] === etag) {
        // A 304 has no body, so jsonText() would count bytes that were not sent.
        // An empty payload still records the call and the header estimate.
        noteApiOut(r, "", 304);
        return r.return(304);
    }
    return jsonText(r, 200, payload);
}

async function summary(r) {
    // The lobby reads this once per page load, so a minute of staleness costs nothing
    // visible and keeps repeat loads off this handler. Set on both the browser and
    // the shared-cache side: leaving max-age at 0 would still send every reload back
    // to the CDN.
    r.headersOut['Cache-Control'] = 'public, max-age=60, s-maxage=60';
    const limitElo = positiveInt(r.args.limitElo, 4);
    const limitMatches = positiveInt(r.args.limitMatches, 32);
    const key = `summary:${limitElo}:${limitMatches}`;

    const cached = ngx.shared.summary_cache.get(key);
    if (cached) {
        return etagJsonText(r, cached);
    }

    const results = await Promise.all([
        readHiscores(),
        summaryTopPlayers(limitElo),
        matchresult.recentMatches(limitMatches),
    ]);
    const payload = JSON.stringify({ hiscores: results[0], topPlayers: results[1], recentMatches: results[2] });
    ngx.shared.summary_cache.set(key, payload, SUMMARY_CACHE_TTL_MS);
    return etagJsonText(r, payload);
}

const K_ACTIVE = "arena:active";
const K_ARCHIVED = "arena:archived";
const K_WINNERS = "arena:winners";
const K_HOURLY_LOCK = "arena:hourly:lock";
const RESULT_HISTORY_LIMIT = 20;
const ARENA_DURATION_MINUTES = [10, 30];
// Duplicate-result guard: a challengeId older than this is pruned from the
// per-arena scored set. This is the only place a clock is involved — arena keys
// (record, scores, scored) carry no TTL at all. They are deleted wholesale when
// the arena is evicted from the 20-snapshot archive (see tidyFinishedArenas).
const RESULT_DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;
const SEEDED_PLAYERS = [
    { playerId: "bot-thefarjaw", name: "TheFarJaw" },
    { playerId: "bot-clawbreak", name: "ClawBreak" },
];

function arenaKeys(arenaId) {
    const id = encodeURIComponent(String(arenaId));
    return {
        arena: `arena:${id}`,
        scores: `arena:${id}:scores`,
        scored: `arena:${id}:scored`,
    };
}

function validArenaId(id) {
    return typeof id === "string" && /^[A-Za-z0-9_-]+$/.test(id);
}

function transition(arena) {
    const now = Date.now();
    if (arena.status !== "finished" && now >= arena.endTime) arena.status = "finished";
    else if (arena.status === "scheduled" && now >= arena.startTime) arena.status = "active";
    return arena;
}

async function loadArena(arenaId) {
    const keys = arenaKeys(arenaId);
    const raw = await kvArena.redis("GET", keys.arena);
    if (!raw) return null;
    let arena;
    try { arena = JSON.parse(raw); } catch (e) { throw new Error("Arena data corrupted in KV"); }
    const before = arena.status;
    transition(arena);
    if (arena.status !== before) await kvArena.redis("SET", keys.arena, JSON.stringify(arena));
    return arena;
}

// The arena record (`arena:<id>`) and its index entry (`arena:active`) carry the
// same JSON, and every Upstash call is one billed round trip (minbandwidth.md
// §6), so the pair goes in one pipeline: three arena handlers used to spend two
// calls and a TLS handshake on the same payload. A pipeline is not atomic, so a
// failure can still leave the record written without the index entry — exactly
// what the two sequential calls could do, and the next write for that arena
// repairs it.
function writeArena(arenaId, arena, ifAbsent) {
    const keys = arenaKeys(arenaId);
    const payload = JSON.stringify(arena);
    const set = ifAbsent
        ? ["SET", keys.arena, payload, "NX"]
        : ["SET", keys.arena, payload];
    return kvArena.redisPipeline([set, ["HSET", K_ACTIVE, arenaId, payload]]);
}

function requireActive(arena) {
    if (!arena) return "No arena found";
    if (arena.status === "scheduled") return "Arena has not started yet";
    if (arena.status === "finished") return "Arena has already ended";
    return null;
}

function scoresFromHgetall(result) {
    const scores = {};
    if (!result || !Array.isArray(result)) return scores;
    for (let i = 0; i + 1 < result.length; i += 2) {
        scores[String(result[i])] = String(result[i + 1]);
    }
    return scores;
}

function scoreFor(scores, id) {
    return {
        points: parseInt(scores[`p:${id}`], 10) || 0,
        wins: parseInt(scores[`w:${id}`], 10) || 0,
        games: parseInt(scores[`g:${id}`], 10) || 0,
    };
}

function buildLeaderboard(arena, scores) {
    const rows = arena.players.map((rec) => ({
        playerId: rec.playerId,
        name: rec.name,
        points: scoreFor(scores, rec.playerId).points,
        wins: scoreFor(scores, rec.playerId).wins,
        games: scoreFor(scores, rec.playerId).games,
    }));
    rows.sort((a, b) => b.points - a.points ||
        (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0));
    return rows;
}

async function readBody(r) {
    try { return JSON.parse(r.requestText || "{}"); } catch (e) { return null; }
}

function arenaIdFromUri(r, suffix) {
    const match = r.uri.match(new RegExp("^/api/arena/([^/]+)/" + suffix + "$"));
    return match ? decodeURIComponent(match[1]) : null;
}

function parseHashEntries(result) {
    const entries = [];
    if (!result) return entries;
    if (Array.isArray(result)) {
        for (let i = 0; i + 1 < result.length; i += 2) {
            entries.push([String(result[i]), result[i + 1]]);
        }
    } else if (typeof result === "object") {
        const keys = Object.keys(result);
        for (let i = 0; i < keys.length; i += 1) {
            const k = keys[i];
            entries.push([k, result[k]]);
        }
    }
    return entries;
}

// ---- scheduled restart -----------------------------------------------------
// Render restarts this service once a day, at 22:00 GMT, but only when the
// process has been up for more than 3 hours. A fresh process gives back the
// in-memory slabs (Nchan's 32M message buffer, the njs zones) and clears
// whatever a long uptime collects, without a manual redeploy.
//
// The arena roll is the hook: tidyFinishedArenas() is the one server-side job
// that already runs on its own low-frequency schedule (an <active-arenas>
// mount or a results read). Outside 22:00 GMT, after the day is marked, or with
// too little uptime, this returns before any network call, so the cost is one
// Render request per day at most. Without RENDER_API_KEY the whole thing is a
// no-op.
const RESTART_HOUR_GMT = 22;
// The uptime gate is what stops a loop. A restart brings the process back with
// an uptime near zero, so the rest of that 22:00 hour (and the next day, until
// it has been up long enough) cannot restart it again.
const RESTART_MIN_UPTIME_SECONDS = 3 * 60 * 60;
// One entry in system_stats, holding the GMT day of the last request. It lives
// as long as the process, which is exactly the restart it asked for: a second
// mount in the same hour finds the mark and stays quiet, and the restarted
// process starts with an empty dict.
const RESTART_DAY_KEY = "restart_day";
// The Render service this container runs in: the srv- id in the dashboard URL.
// Used when RENDER_SERVICE_ID is not set, so a fork can point at its own service
// without editing this file.
const RENDER_SERVICE_ID = "srv-ctk5bmtds78s73eteil0";

// Uptime of this process in seconds, from the `start_time` entry nchan_meta.js
// keeps in system_stats. That zone has no timeout, so the entry lasts as long
// as the process. When the entry is missing (no /api/stats or /api/net/history
// request since the container started), read it from /proc/1: PID 1 in the
// container is the nginx master, so its mtime is the container start. The
// value is stored and logged once. If /proc/1 cannot be read, return null and
// the caller does nothing (never store a guessed time).
function uptimeSeconds() {
    const dict = ngx.shared.system_stats;
    let startTime = dict ? parseInt(dict.get("start_time"), 10) : NaN;
    if (!(startTime > 0)) {
        let source = "proc1";
        try {
            startTime = require("fs").statSync("/proc/1").mtime.getTime();
        } catch (e) {
            startTime = NaN;
        }
        if (!(startTime > 0)) return null;
        if (dict) dict.set("start_time", String(startTime));
        logApi("start_time set source=" + source + " start=" + new Date(startTime).toISOString());
    }
    return Math.max(0, Math.floor((Date.now() - startTime) / 1000));
}

async function restart() {
    const now = new Date();
    const uptime = uptimeSeconds();
    if (now.getUTCHours() !== RESTART_HOUR_GMT) return false;
    const serviceId = process.env.RENDER_SERVICE_ID || RENDER_SERVICE_ID;
    const apiKey = process.env.RENDER_API_KEY;
    if (!apiKey) {
        logApi("restart skipped service=" + serviceId + " reason=no-api-key");
        return false;
    }
    if (uptime === null || uptime < RESTART_MIN_UPTIME_SECONDS) {
        logApi("restart skipped service=" + serviceId + " reason=uptime uptime=" + (uptime === null ? "unknown" : uptime + "s") + " min=" + RESTART_MIN_UPTIME_SECONDS + "s");
        return false;
    }
    const day = now.toISOString().split("T")[0];
    // Marked before the request, not after: a failed or slow call must not be
    // retried by every arena mount in the rest of the hour.
    const dict = ngx.shared.system_stats;
    if (dict) {
        if (dict.get(RESTART_DAY_KEY) === day) {
            logApi("restart skipped service=" + serviceId + " reason=already-done day=" + day);
            return false;
        }
        dict.set(RESTART_DAY_KEY, day);
    }
    try {
        const res = await ngx.fetch(
            `https://api.render.com/v1/services/${serviceId}/restart`,
            {
                method: "POST",
                headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
                // The endpoint takes no parameters; the body only gives the POST
                // a Content-Length.
                body: "{}",
            }
        );
        if (res.status >= 200 && res.status < 300) {
            logApi("restart requested service=" + serviceId + " uptime=" + uptime + "s status=" + res.status);
            return true;
        }
        let detail = "";
        try {
            detail = String(await res.text()).slice(0, 300);
        } catch (e) {}
        logApi("restart failed service=" + serviceId + " uptime=" + uptime + "s status=" + res.status + " body=" + detail);
        return false;
    } catch (e) {
        logApi("restart failed service=" + serviceId + " uptime=" + uptime + "s: " + (e && e.message ? e.message : e));
        return false;
    }
}

// Reads arena:active, archives/finalizes every ended arena, and returns the
// entries still in the hash. Callers that list the active arenas (arenaList)
// use that return value instead of reading the same hash a second time. Returns
// null when the read or the tidy failed, so a listing caller can fall back to
// reading the hash itself.
async function tidyFinishedArenas() {
    // This sweep is the server's own clock, so the daily restart rides here. In
    // all but one call a day restart() returns without touching the network.
    await restart();
    try {
        const raw = await kvArena.redis("HGETALL", K_ACTIVE);
        const entries = parseHashEntries(raw);
        // No arenas is the normal quiet state, not an event: this used to log on
        // every /api/arena mount when the index was empty, which was the highest
        // volume line the arena routes produced and carried no information.
        if (entries.length === 0) return entries;

        const staleIds = [];
        const archiveArgs = [];
        const winnerEntries = []; // [{userName, arenaId}]
        const now = Date.now();

        for (let i = 0; i < entries.length; i += 1) {
            const id = entries[i][0];
            let arena = null;
            try {
                arena = typeof entries[i][1] === "string" ? JSON.parse(entries[i][1]) : entries[i][1];
            } catch (e) {}

            if (!arena) {
                logApi("tidy no-arena id=" + id + " removing from active");
                staleIds.push(id);
                continue;
            }

            // The active-hash copy is not necessarily transitioned by the lobby
            // read path. endTime is therefore authoritative here; status is only
            // an additional signal for already-finalized records.
            const ended = arena.status === "finished" ||
                (typeof arena.endTime === "number" && now >= arena.endTime);
            if (!ended) {
                continue;
            }

            staleIds.push(id);
            const players = Array.isArray(arena.players) ? arena.players : [];
            const entrantCount = players.length;
            const activeEntrantCount = players.filter((p) => p.active).length;
            // An entrant remains an entrant even after leaving. The two seeded
            // players are part of players, so a real join makes this count > 2.
            if (entrantCount > 2) {
                arena.status = "finished";
                arena.entrantCount = entrantCount;
                arena.activeEntrantCount = activeEntrantCount;
                const scores = scoresFromHgetall(await kvArena.redis("HGETALL", arenaKeys(id).scores));
                const leaderboard = buildLeaderboard(arena, scores);
                const winner = leaderboard.find((row) => row.points > 0);
                if (winner) {
                    arena.winner = winner.name;
                    arena.winnerId = winner.playerId;
                    winnerEntries.push({ userName: arena.winner, arenaId: id, endTime: arena.endTime });
                    logApi("tidy archiving id=" + id + " winner=" + winner.name +
                        " entrantCount=" + entrantCount);
                } else {
                    delete arena.winner;
                    delete arena.winnerId;
                    logApi("tidy archiving id=" + id + " no winner entrantCount=" + entrantCount);
                }

                // The sorted-set member is the complete final snapshot. Its
                // score preserves end-time order, so results need no MGET.
                archiveArgs.push(String(Number(arena.endTime) || now), JSON.stringify(arena));
            } else {
                const keys = arenaKeys(id);
                await kvArena.redis("DEL", keys.arena, keys.scores, keys.scored);
            }
        }

        // Archive first, then remove the active-hash entries. If cleanup is
        // interrupted, a later tidy can safely retry the same final snapshot.
        if (archiveArgs.length > 0) {
            await kvArena.redis.apply(null, ["ZADD", K_ARCHIVED, "NX"].concat(archiveArgs));
            // Mirror the archive with a bounded winner list for the
            // front-end top-winners view: newest first, no-winner arenas
            // skipped, trimmed to the same 20-entry window. LPUSH+LTRIM, so
            // the list can never exceed RESULT_HISTORY_LIMIT.
            // Each entry is a JSON-encoded {userName, arenaId} object.
            // Multi-value LPUSH reverses the argument order, so sort by end
            // time ascending and push oldest-first: the newest winner ends up
            // at the head of the list even when several arenas finish in one
            // tidy pass.
            if (winnerEntries.length > 0) {
                winnerEntries.sort((a, b) => (a.endTime || 0) - (b.endTime || 0));
                const serialised = winnerEntries.map(function(e) {
                    return JSON.stringify({ userName: e.userName, arenaId: e.arenaId });
                });
                await kvArena.redis.apply(null, ["LPUSH", K_WINNERS].concat(serialised));
                // Drop the memoized /api/arena/winners response as soon as the
                // write lands, so a new winner is visible immediately rather
                // than after the 30-minute TTL. Deleting before the LTRIM keeps
                // a failed trim from leaving a stale list behind.
                invalidateArenaWinners();
                await kvArena.redis("LTRIM", K_WINNERS, "0", String(RESULT_HISTORY_LIMIT - 1));
            }
        }
        if (staleIds.length > 0) {
            await kvArena.redis.apply(null, ["HDEL", K_ACTIVE].concat(staleIds));
            // The active list is stale now.
            invalidateArenaListCache();
        }

        // Keep the newest 20 snapshots — a rolling history of finished arenas.
        // Rank 0 is the oldest because archive scores are end times, so the
        // entries evicted by a roll are the lowest ranked ones. Eviction owns the
        // whole lifecycle of an arena's KV: `arena:<id>`, `:scores` and `:scored`
        // have no TTL, so they live exactly as long as the snapshot that
        // represents them. Only a pass that added a snapshot can push the archive
        // over the limit, so the count check stays behind the same guard and the
        // quiet path keeps its call budget.
        if (archiveArgs.length > 0) {
            const count = Number(await kvArena.redis("ZCARD", K_ARCHIVED)) || 0;
            if (count > RESULT_HISTORY_LIMIT) {
                const evictCount = count - RESULT_HISTORY_LIMIT;
                // ZPOPMIN returns [member, score, ...] — the flat pair shape
                // parseHashEntries already walks — and removes the entries in the
                // same call. Removing before deleting is deliberate: if the work
                // is interrupted, the only possible outcome is invisible orphan
                // keys, never an archived arena listed with its records gone.
                const evicted = parseHashEntries(await kvArena.redis("ZPOPMIN", K_ARCHIVED, String(evictCount)));
                const delKeys = [];
                for (let i = 0; i < evicted.length; i += 1) {
                    let evictedId = null;
                    try {
                        const parsed = JSON.parse(evicted[i][0]);
                        evictedId = parsed && parsed.id ? String(parsed.id) : null;
                    } catch (e) {
                        // Legacy id-only member from the pre-snapshot format.
                        evictedId = validArenaId(evicted[i][0]) ? String(evicted[i][0]) : null;
                    }
                    if (evictedId) {
                        const keys = arenaKeys(evictedId);
                        delKeys.push(keys.arena, keys.scores, keys.scored);
                    } else {
                        logApi("tidy evicted unidentifiable snapshot, keys cannot be deleted");
                    }
                }
                if (delKeys.length > 0) {
                    await kvArena.redis.apply(null, ["DEL"].concat(delKeys));
                }
            }
        }

        // Everything removed from arena:active above was pushed to staleIds, so
        // the write left exactly `entries` minus those ids in the hash. That is
        // what a listing caller would read back, so hand it over instead of
        // paying a second HGETALL.
        if (staleIds.length === 0) return entries;
        const survivors = [];
        for (let i = 0; i < entries.length; i += 1) {
            if (staleIds.indexOf(entries[i][0]) === -1) survivors.push(entries[i]);
        }
        return survivors;
    } catch (e) {
        logApi("tidyFinishedArenas error: " + (e && e.message ? e.message : e));
        return null;
    }
}

// The winners list only changes when tidyFinishedArenas() archives an arena, so
// the serialised response is memoized in the summary_cache zone (the one
// /api/summary and the usage reads already use) for the 30 minutes the
// Cache-Control header advertises, and dropped at that one write. A hit costs
// no Upstash round trip at all; a miss is the same one LRANGE it always was.
// In-memory, so a restart simply refills on the next request.
const WINNERS_CACHE_KEY = "arena:winners";
const WINNERS_CACHE_TTL_MS = 30 * 60 * 1000;

function invalidateArenaWinners() {
    ngx.shared.summary_cache.delete(WINNERS_CACHE_KEY);
}

// Read cache for GET /api/arena (the active-arena list), in the same
// summary_cache zone. The lobby mounts <active-arenas> on each load, and the
// list costs one HGETALL plus the tidy sweep, so five minutes of reuse removes
// most of those reads. Only the list is cached: GET /api/arena/:id is seldom
// called and must show live scores when it is, so it always reads KV. Every
// write that changes the list drops the entry, so a user sees their own change
// at once; the TTL only bounds what other viewers see and the status roll
// (scheduled -> active -> finished), which each hit re-applies.
const ARENA_LIST_CACHE_KEY = "arena:list";
const ARENA_LIST_CACHE_TTL_MS = 5 * 60 * 1000;

function invalidateArenaListCache() {
    const dict = ngx.shared.summary_cache;
    if (!dict) return;
    dict.delete(ARENA_LIST_CACHE_KEY);
}

async function arenaWinnersGet(r) {
    // The whole response body is cached, so a hit needs no serialisation of its
    // own; the path below only runs on a miss.
    const cached = ngx.shared.summary_cache.get(WINNERS_CACHE_KEY);
    if (cached) {
        r.headersOut['Cache-Control'] = 'public, max-age=1800';
        return jsonText(r, 200, cached);
    }

    // Plain LRANGE read: no tidy, no parsing, no compute. The list is bounded
    // by LPUSH+LTRIM at write time and already ordered newest-first.
    // Each entry is a JSON-encoded {userName, arenaId} object; plain strings
    // are tolerated as a fallback for any legacy data.
    const raw = (await kvArena.redis("LRANGE", K_WINNERS, "0", String(RESULT_HISTORY_LIMIT - 1))) || [];
    const winners = [];
    const list = Array.isArray(raw) ? raw : [];
    for (let i = 0; i < list.length; i += 1) {
        const entry = list[i];
        if (typeof entry === "string") {
            try {
                const parsed = JSON.parse(entry);
                if (parsed && typeof parsed.userName === "string" && typeof parsed.arenaId === "string") {
                    winners.push(parsed);
                    continue;
                }
            } catch (e) {}
            // Legacy plain-name string — skip (KV was cleared as part of migration)
        } else if (entry && typeof entry === "object" && typeof entry.userName === "string") {
            winners.push({ userName: entry.userName, arenaId: String(entry.arenaId || "") });
        }
    }
    // The list only changes when an arena finishes, so half an hour of browser
    // cache is cheap and keeps repeat lobby/arena page loads off the network.
    // Set on the success path only, so an upstream error is never cached.
    const payload = JSON.stringify({ status: "success", winners });
    ngx.shared.summary_cache.set(WINNERS_CACHE_KEY, payload, WINNERS_CACHE_TTL_MS);
    r.headersOut['Cache-Control'] = 'public, max-age=1800';
    return jsonText(r, 200, payload);
}

async function arenaList(r) {
    const dict = ngx.shared.summary_cache;
    const cached = dict.get(ARENA_LIST_CACHE_KEY);
    if (cached) {
        try {
            const arenas = JSON.parse(cached);
            for (let i = 0; i < arenas.length; i += 1) transition(arenas[i]);
            arenas.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            return json(r, 200, { status: "success", arenas: arenas });
        } catch (e) {}
    }

    // Tidy before listing so an arena the client is about to see as ended is
    // archived and its winner written to arena:winners in the same round trip
    // that triggers the seed of the next tournament. Client-driven: it runs on
    // each <active-arenas> load (page mount, or after an arena is created),
    // with no server timers. A cache hit skips this sweep for the TTL, so the
    // archive/seed can lag by at most ARENA_LIST_CACHE_TTL_MS.
    // The tidy hands back the entries it read, so a listing costs one
    // HGETALL instead of two; only a failed tidy falls back to reading again.
    let entries = await tidyFinishedArenas();
    if (!entries) entries = parseHashEntries(await kvArena.redis("HGETALL", K_ACTIVE));
    const arenas = [];
    for (let i = 0; i < entries.length; i += 1) {
        try {
            const arena = typeof entries[i][1] === "string" ? JSON.parse(entries[i][1]) : entries[i][1];
            if (arena && typeof arena === "object") {
                transition(arena);
                arenas.push(arena);
            }
        } catch (e) {}
    }
    arenas.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    dict.set(ARENA_LIST_CACHE_KEY, JSON.stringify(arenas), ARENA_LIST_CACHE_TTL_MS);
    return json(r, 200, { status: "success", arenas: arenas });
}

async function arenaGet(r, arenaId) {
    const arena = await loadArena(arenaId);
    if (!arena) return json(r, 404, { error: "No arena found" });
    const scores = scoresFromHgetall(await kvArena.redis("HGETALL", arenaKeys(arenaId).scores));
    return json(r, 200, { status: "success", arena, leaderboard: buildLeaderboard(arena, scores) });
}

async function arenaResultsGet(r) {
    await tidyFinishedArenas();
    const snapshots = (await kvArena.redis("ZREVRANGE", K_ARCHIVED, "0", String(RESULT_HISTORY_LIMIT - 1))) || [];
    if (!Array.isArray(snapshots) || snapshots.length === 0) {
        return json(r, 200, { status: "success", results: [] });
    }

    // Archive members are complete finalized arena snapshots, already returned
    // in newest-first order. Do not hydrate them through arena:<id> keys.
    const results = [];
    for (let i = 0; i < snapshots.length; i += 1) {
        try {
            const arena = JSON.parse(snapshots[i]);
            if (arena && typeof arena === "object") results.push(arena);
        } catch (e) {
            // Ignore legacy ID-only members left by the previous archive format.
        }
    }
    return json(r, 200, { status: "success", results });
}

async function arenaCreate(r) {
    const body = await readBody(r);
    if (!body) return json(r, 400, { error: "Invalid JSON" });
    if (typeof body.ruleType !== "string" || !body.ruleType) {
        return json(r, 400, { error: "ruleType is required" });
    }
    if (!body.options || typeof body.options !== "object" || Array.isArray(body.options)) {
        return json(r, 400, { error: "options is required" });
    }
    const start = Date.now();
    let endTime;
    let durationMinutes;
    if (typeof body.endTime === "number") {
        // Hourly-seed path: exact end time so auto arenas end on the UTC
        // hour / half-hour. The arena may run shorter than 30 minutes to
        // reach the next boundary.
        if (body.endTime <= start || body.endTime > start + 30 * 60 * 1000) {
            return json(r, 400, { error: "endTime must be between now and +30 minutes" });
        }
        durationMinutes = Math.max(1, Math.round((body.endTime - start) / 60000));
        endTime = body.endTime;
    } else {
        if (typeof body.durationMinutes !== "number" || ARENA_DURATION_MINUTES.indexOf(body.durationMinutes) === -1) {
            return json(r, 400, { error: "durationMinutes must be 10 or 30" });
        }
        durationMinutes = body.durationMinutes;
        endTime = start + durationMinutes * 60 * 1000;
    }
    const isHourlySeed = body.creatorId === "hourly-arena";
    // Clients seed the hourly arena independently, and cached old builds use a
    // different id format, so their "no active arena" checks can race and
    // create two active arenas for one slot. Serialise seeds with a short lock
    // and return the existing active hourly arena when one is already present.
    if (isHourlySeed) {
        const lock = await kvArena.redis("SET", K_HOURLY_LOCK, "1", "NX", "PX", "10000");
        if (!lock) return json(r, 409, { error: "Hourly Arena is being created" });
        const entries = parseHashEntries(await kvArena.redis("HGETALL", K_ACTIVE));
        for (let i = 0; i < entries.length; i += 1) {
            try {
                const existing = typeof entries[i][1] === "string" ? JSON.parse(entries[i][1]) : entries[i][1];
                if (!existing || typeof existing !== "object") continue;
                transition(existing);
                if (existing.creatorId === "hourly-arena" && existing.status !== "finished" && existing.endTime > start) {
                    await kvArena.redis("DEL", K_HOURLY_LOCK);
                    return json(r, 200, { status: "success", arena: existing });
                }
            } catch (e) {}
        }
    }
    const id = typeof body.id === "string" && body.id.length > 0
        ? body.id
        : "ar-" + Math.random().toString(36).slice(2, 6);
    const arena = {
        id,
        creatorId: body.creatorId ? String(body.creatorId) : "",
        creatorName: body.creatorName ? String(body.creatorName) : "Anonymous",
        ruleType: body.ruleType,
        options: body.options,
        durationMinutes: durationMinutes,
        startTime: start,
        endTime: endTime,
        status: "active",
        players: SEEDED_PLAYERS.map((player) => ({
            playerId: player.playerId,
            name: player.name,
            active: true,
        })),
        createdAt: start,
    };
    await writeArena(id, arena, true);
    invalidateArenaListCache();
    if (isHourlySeed) await kvArena.redis("DEL", K_HOURLY_LOCK);
    return json(r, 201, { status: "success", arena });
}

async function arenaJoin(r, arenaId) {
    const body = await readBody(r);
    if (!body) return json(r, 400, { error: "Invalid JSON" });
    if (!body.playerId) return json(r, 400, { error: "playerId is required" });
    const arena = await loadArena(arenaId);
    const err = requireActive(arena);
    if (err) return json(r, 409, { error: err });
    const playerId = String(body.playerId);
    const existing = arena.players.find((p) => p.playerId === playerId);
    if (existing) {
        if (existing.active) return json(r, 409, { error: "Already a participant" });
        // Rejoin after leaving: reactivate the existing record rather than duplicating it
        existing.active = true;
        existing.name = String(body.name || existing.name || playerId);
    } else {
        arena.players.push({
            playerId: playerId,
            name: String(body.name || playerId),
            active: true,
        });
    }
    await writeArena(arenaId, arena);
    invalidateArenaListCache();
    return json(r, 200, { status: "success", arena });
}

async function arenaLeave(r, arenaId) {
    const body = await readBody(r);
    if (!body) return json(r, 400, { error: "Invalid JSON" });
    const arena = await loadArena(arenaId);
    if (!arena) return json(r, 404, { error: "No arena found" });
    const playerId = String(body.playerId);
    const rec = arena.players.find((p) => p.playerId === playerId);
    if (!rec) return json(r, 404, { error: "Not a participant" });
    rec.active = false;
    await writeArena(arenaId, arena);
    invalidateArenaListCache();
    return json(r, 200, { status: "success" });
}

async function arenaResult(r, arenaId) {
    const body = await readBody(r);
    // One concise, greppable line per rejection. The first line of the message is
    // "arena result api error" so the dashboard highlights it, and `reason=` carries
    // the stable token (the human-readable text stays in the response body).
    const reject = (status, reason, error) => {
        logApi("arena result api error arenaId=" + arenaId + " status=" + status + " reason=" + reason);
        return json(r, status, { error });
    };
    if (!body) return reject(400, "invalid-json", "Invalid JSON");
    if (!body.challengeId || !body.winnerId || !body.loserId) {
        const missing = !body.challengeId ? "challengeId" : !body.winnerId ? "winnerId" : "loserId";
        return reject(400, "missing-" + missing, "challengeId, winnerId and loserId are required");
    }
    if (String(body.winnerId) === String(body.loserId)) {
        return reject(400, "same-ids", "winnerId and loserId must differ");
    }
    const arena = await loadArena(arenaId);
    const err = requireActive(arena);
    if (err) return reject(409, arena ? "arena-" + arena.status : "no-arena", err);
    const winnerId = String(body.winnerId);
    const loserId = String(body.loserId);
    if (!arena.players.some((p) => p.playerId === winnerId) || !arena.players.some((p) => p.playerId === loserId)) {
        const who = !arena.players.some((p) => p.playerId === winnerId) ? "winner" : "loser";
        return reject(404, "not-participant-" + who, "Participant is not in the Arena");
    }
    const keys = arenaKeys(arenaId);
    const cutoff = Date.now() - RESULT_DEDUPE_WINDOW_MS;
    // The prune's own result is unused and cannot affect this upload's ZADD (a fresh
    // challengeId scores `now`, outside the pruned range), so both ride in one request.
    // `ZADD NX` still decides duplicates on its own, which is why the branch below can
    // stay a hard gate: the increments must not be issued until it has answered.
    const dedupe = await kvArena.redisPipeline([
        ["ZREMRANGEBYSCORE", keys.scored, "-inf", String(cutoff)],
        ["ZADD", keys.scored, "NX", String(Date.now()), String(body.challengeId)],
    ]);
    const added = dedupe[1];
    if (added === 0) {
        logApi("arena result duplicate arenaId=" + arenaId + " challengeId=" + String(body.challengeId));
        return json(r, 200, { status: "success", duplicate: true });
    }
    const winnerPoints = body.berserk === true ? 2 : 1;
    // The four increments touch disjoint fields (`p:`/`w:` winner, `g:` both players),
    // so their relative order is irrelevant and they can share one request. HGETALL
    // rides after them rather than beside them: a pipeline executes in order, so it is
    // guaranteed to see every increment, where a sibling promise could race and return
    // a leaderboard missing the result just recorded.
    const rawScores = (await kvArena.redisPipeline([
        ["HINCRBY", keys.scores, `p:${winnerId}`, winnerPoints],
        ["HINCRBY", keys.scores, `w:${winnerId}`, 1],
        ["HINCRBY", keys.scores, `g:${winnerId}`, 1],
        ["HINCRBY", keys.scores, `g:${loserId}`, 1],
        ["HGETALL", keys.scores],
    ]))[4];
    const leaderboard = buildLeaderboard(arena, scoresFromHgetall(rawScores));
    return json(r, 200, { status: "success", duplicate: false, leaderboard: leaderboard });
}

async function router(r) {
    try {
        if (r.uri === '/api/hello' && r.method === 'GET') return await hello(r);
        if (r.uri === '/api/summary' && r.method === 'GET') return await summary(r);
        if (r.uri === '/api/hiscores/sagu' && r.method === 'GET') return await saguHiscores(r);
        if (r.uri === '/api/usage' && r.method === 'GET') return await usageStats(r);
        if (r.uri.startsWith('/api/usage/')) {
            if (r.method === 'PUT') return await usage(r);
            if (r.method === 'GET') return await usageSeries(r);
            if (r.method === 'OPTIONS') {
                netBucket(Math.floor(Date.now() / 60000), 'api.hdr_out', estimateResponseHeaderBytes(r, 204));
                return r.return(204);
            }
            return json(r, 405, { error: "Method Not Allowed" });
        }
            if (r.uri === '/api/arena' && r.method === 'GET') return await arenaList(r);
        if (r.uri === '/api/arena' && r.method === 'POST') return await arenaCreate(r);
        if (r.uri === '/api/arena/results' && r.method === 'GET') return await arenaResultsGet(r);
        if (r.uri === '/api/arena/winners' && r.method === 'GET') return await arenaWinnersGet(r);
        if (r.uri.startsWith('/api/arena/') && r.method === 'GET') {
            const id = r.uri.substring('/api/arena/'.length);
            if (id && validArenaId(id)) return await arenaGet(r, decodeURIComponent(id));
        }
        const joinId = arenaIdFromUri(r, 'join');
        if (joinId && validArenaId(joinId) && r.method === 'POST') return await arenaJoin(r, joinId);
        const leaveId = arenaIdFromUri(r, 'leave');
        if (leaveId && validArenaId(leaveId) && r.method === 'POST') return await arenaLeave(r, leaveId);
        const resultId = arenaIdFromUri(r, 'result');
        if (resultId && validArenaId(resultId) && r.method === 'POST') return await arenaResult(r, resultId);
        if (r.uri === '/api/match-results' && r.method === 'POST') return await matchresult.matchResult(r);
        if (r.uri === '/api/clubs/points' && r.method === 'GET') return await clubpoints.listPoints(r);
        if (r.uri === '/api/clubs/points' && r.method === 'POST') return await clubpoints.addClubPoints(r);
        if (r.uri === '/api/clubs/pending' && r.method === 'GET') return await clubpending.listPending(r);
        if (r.uri === '/api/clubs/pending' && r.method === 'POST') return await clubpending.addPending(r);
        return json(r, 404, { error: "Not Found", uri: r.uri, method: r.method });
    } catch (e) {
        logApi("request failed: " + (e && e.stack ? e.stack : e));
        return json(r, 500, { error: "Internal Server Error", message: e && e.message ? e.message : String(e) });
    }
}

export default { router };
