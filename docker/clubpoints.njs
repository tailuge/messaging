// Club points totals: one KV key (`clubs:points`) holds every club's points.
// The copy served by GET lives in the shared dict `summary_cache`, so all
// worker processes share it: the first read fills it from KV, and reads use
// that copy until CACHE_TTL_MS expires. A write sends the new value to KV
// first, then replaces the cached copy, so the cache never shows points that
// KV does not have and every worker sees the write at once.
//
// Imports follow the rule that njs enforces: one default export per module,
// members aliased locally. Named imports fail at load time.
import upstash from './upstash.njs';
import crypto from 'crypto';

const kvPoints = upstash.scoped("points");
const netBucketBatch = upstash.netBucketBatch;
const estimateResponseHeaderBytes = upstash.estimateResponseHeaderBytes;

// This route's row in the usage page's bytes-by-route table. The slug matches
// API_SLUGS in nchan_meta.js and apiSlug in api.njs.
const ROUTE_SLUG = "clubs-points";
const KV_KEY = "clubs:points";
// Shared-dict entry in summary_cache (all workers share it) and a generation
// counter in clubs_points_gen that rises on each write, so a read that started
// before a write cannot put its old value into the cache afterwards. The
// counter has its own type=number zone because SharedDict.incr() rejects a
// string dict like summary_cache.
const CACHE_KEY = "clubs:points";
const GEN_KEY = "clubs:points:gen";
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CLUB_NAME = 16;
const MAX_POINTS = 1000;

// Per-worker promise for an in-flight KV read (so parallel cold reads in one
// worker do one read) and the write queue (so two writes in this worker cannot
// overwrite each other). The cached value itself is in the shared dict.
let loading = null;
let writeQueue = Promise.resolve();

function logPoints(message) {
    ngx.log(ngx.ERR, "CLUB-POINTS: " + message);
}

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

function json(r, status, obj) {
    const payload = JSON.stringify(obj);
    r.headersOut['Content-Type'] = 'application/json';
    noteResponseBytes(r, payload, status);
    if (status >= 400) logPoints("answered " + status + " body=" + payload);
    r.return(status, payload);
}

// Same weak ETag scheme as api.njs's etagJsonText: an md5 of the body. A 304
// carries no body, so only an empty payload is counted for it.
function etagJsonText(r, payload) {
    const etag = 'W/"' + crypto.createHash('md5').update(payload).digest('hex').slice(0, 8) + '"';
    r.headersOut['ETag'] = etag;
    if (r.headersIn['if-none-match'] === etag) {
        noteResponseBytes(r, "", 304);
        return r.return(304);
    }
    r.headersOut['Content-Type'] = 'application/json';
    noteResponseBytes(r, payload, 200);
    return r.return(200, payload);
}

function emptyPoints() {
    return { version: 1, clubs: {} };
}

function parsePoints(raw) {
    if (!raw) return emptyPoints();
    let value;
    try {
        value = JSON.parse(raw);
    } catch (e) {
        value = null;
    }
    if (!value || typeof value !== "object" || !value.clubs || typeof value.clubs !== "object" || Array.isArray(value.clubs)) {
        return emptyPoints();
    }
    // Every club in the list carries both fields, even when the stored record
    // is missing one.
    const clubs = {};
    const ids = Object.keys(value.clubs);
    for (let i = 0; i < ids.length; i += 1) {
        const rec = value.clubs[ids[i]];
        clubs[ids[i]] = {
            points: parseInt(rec && rec.points, 10) || 0,
            visits: parseInt(rec && rec.visits, 10) || 0,
        };
    }
    return {
        version: typeof value.version === "number" ? value.version : 1,
        clubs: clubs,
    };
}

async function readPoints() {
    const raw = await kvPoints.redis("GET", KV_KEY);
    return parsePoints(raw);
}

function cacheDict() {
    return ngx.shared && ngx.shared.summary_cache;
}

function genDict() {
    return ngx.shared && ngx.shared.clubs_points_gen;
}

function cacheGeneration() {
    const dict = genDict();
    return dict ? (dict.get(GEN_KEY) || 0) : 0;
}

// The cache read used by both handlers. One KV read when the shared entry is
// missing or expired; the shared copy otherwise.
function getPoints() {
    const dict = cacheDict();
    const cached = dict && dict.get(CACHE_KEY);
    if (cached) {
        try {
            return Promise.resolve(JSON.parse(cached));
        } catch (e) {}
    }
    if (!loading) {
        const gen = cacheGeneration();
        loading = readPoints().then(
            function (value) {
                const d = cacheDict();
                // Fill the cache only if no write, in any worker, ran while
                // this read was in flight.
                if (d && cacheGeneration() === gen) {
                    d.set(CACHE_KEY, JSON.stringify(value), CACHE_TTL_MS);
                }
                loading = null;
                return value;
            },
            function (e) {
                loading = null;
                throw e;
            }
        );
    }
    return loading;
}

// Pure copy-and-add: the input value is not changed, so a failed KV write
// leaves the cache as it was.
function withAddedPoints(value, clubName, points, visitsAdded) {
    const clubs = {};
    const ids = Object.keys(value.clubs);
    for (let i = 0; i < ids.length; i += 1) {
        const rec = value.clubs[ids[i]];
        clubs[ids[i]] = {
            points: parseInt(rec && rec.points, 10) || 0,
            visits: parseInt(rec && rec.visits, 10) || 0,
        };
    }
    const existing = clubs[clubName];
    const total = (existing ? existing.points : 0) + points;
    const visits = (existing ? existing.visits : 0) + visitsAdded;
    clubs[clubName] = { points: total, visits: visits };
    return {
        version: typeof value.version === "number" ? value.version : 1,
        clubs: clubs,
    };
}

async function applyAdd(clubName, points, visitsAdded) {
    const current = await getPoints();
    const next = withAddedPoints(current, clubName, points, visitsAdded);
    const packed = JSON.stringify(next);
    await kvPoints.redis("SET", KV_KEY, packed);
    const gen = genDict();
    if (gen) gen.incr(GEN_KEY, 1, 0);
    const dict = cacheDict();
    if (dict) dict.set(CACHE_KEY, packed, CACHE_TTL_MS);
    return {
        clubName: clubName,
        points: next.clubs[clubName].points,
        visits: next.clubs[clubName].visits,
    };
}

function addPoints(clubName, points, visitsAdded) {
    const run = writeQueue.then(function () {
        return applyAdd(clubName, points, visitsAdded);
    });
    // The queue moves on even if this write failed.
    writeQueue = run.catch(function () {});
    return run;
}

async function listPoints(r) {
    r.headersOut['Cache-Control'] = 'private, no-cache';
    const value = await getPoints();
    const payload = JSON.stringify({ clubs: value.clubs });
    return etagJsonText(r, payload);
}

async function addClubPoints(r) {
    let body;
    try {
        body = JSON.parse(r.requestText || "");
    } catch (e) {
        body = null;
    }
    if (!body || typeof body !== "object") {
        return json(r, 400, { error: "Body must be JSON" });
    }
    const clubName = body.clubName;
    if (typeof clubName !== "string" || clubName.length < 1 || clubName.length > MAX_CLUB_NAME) {
        return json(r, 400, { error: "clubName must be a non-empty string of at most " + MAX_CLUB_NAME + " characters" });
    }
    const points = body.points;
    if (typeof points !== "number" || !Number.isInteger(points) || points < 1 || points > MAX_POINTS) {
        return json(r, 400, { error: "points must be a whole number from 1 to " + MAX_POINTS });
    }
    await addPoints(clubName, points, 1);
    // Success has no body; the client refreshes the list with GET if it needs
    // the new totals.
    r.headersOut['Content-Type'] = 'text/plain';
    noteResponseBytes(r, "", 200);
    return r.return(200);
}

// Exported on the default (the only kind of import this njs accepts) so the
// pure parts and the cache can be exercised without the route.
export default { listPoints, addClubPoints, getPoints, addPoints, withAddedPoints, KV_KEY, CACHE_KEY, CACHE_TTL_MS };
