// Upstash REST access shared by the API routes: one command (`redis`), many
// commands in one request (`redisPipeline`), and the byte/minute accounting both
// feed (`noteUpstash`, via `netBucket`). Extracted from api.njs so a second
// writer module can use the same connection code instead of copying it, and so
// every caller's traffic lands in the same `up.*` counters.
//
// One default export, not named exports: the njs in the runtime image rejects
// `import { redis } from './upstash.njs'` at load time with "Non-default import
// is not supported". Callers import the default and alias the members they use.
//
// `netBucket` lives here rather than in api.njs because noteUpstash needs it.
// nchan_meta.js keeps its own copy of the same function rather than importing
// it: the duplicate is a few lines and that module is on the publish hot path.
// It does import `redis` from here for its online-peak writes.

// ---- network byte accounting ----------------------------------------------
// Same in-memory minute buckets as nchan_meta.js: one JSON object per minute
// (`n:<minute>`), matching the reader there; the two workers can lose a delta on
// a simultaneous write. Only lengths are ever recorded, never parsed payloads.
const NET_PREFIX = "n:";
const NET_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function netBucketBatch(minute, updates) {
    const dict = ngx.shared.net_stats;
    if (!dict) return;
    const key = NET_PREFIX + minute;
    const raw = dict.get(key);
    let bucket = {};
    if (raw) {
        try { bucket = JSON.parse(raw) || {}; } catch (e) { bucket = {}; }
    }
    let dirty = false;
    for (let i = 0; i < updates.length; i += 1) {
        const metric = updates[i][0];
        const delta = updates[i][1];
        if (!(delta > 0)) continue;
        bucket[metric] = (parseInt(bucket[metric], 10) || 0) + delta;
        dirty = true;
    }
    if (dirty) dict.set(key, JSON.stringify(bucket), NET_TTL_MS);
}

function netBucket(minute, metric, delta) {
    if (!(delta > 0)) return;
    netBucketBatch(minute, [[metric, delta]]);
}

// `scope` names the feature that issued the call. Every call is counted in the
// aggregate `up.*` set and again under `up.<scope>.*`, so a caller can be ranked
// against the whole without a second pass over the buckets. Unscoped callers use
// "other".
function noteUpstash(scope, calls, reqBytes, respBytes, ms, failed) {
    const minute = Math.floor(Date.now() / 60000);
    const updates = [
        ['up.calls', calls],
        ['up.in', reqBytes],
        ['up.out', respBytes],
        ['up.ms', ms],
    ];
    if (failed) updates.push(['up.err', 1]);
    if (scope) {
        const prefix = 'up.' + scope + '.';
        updates.push(
            [prefix + 'calls', calls],
            [prefix + 'in', reqBytes],
            [prefix + 'out', respBytes],
            [prefix + 'ms', ms]
        );
        if (failed) updates.push([prefix + 'err', 1]);
    }
    netBucketBatch(minute, updates);
}

// Approximate HTTP/1.1 response header block size in bytes for net_stats.
// Nginx adds Server, Date, Connection, Content-Length and the wildcard
// Access-Control-Allow-Origin (cors.conf) after NJS calls r.return(), so those
// are accounted for alongside whatever the handler set on r.headersOut.
// The CORS header is fixed now: no per-request Origin echo, no credentials, and
// no Vary: Origin to go with it, so the size no longer depends on the request.
function estimateResponseHeaderBytes(r, status) {
    // Status line (24) + Server (15) + Date (37) + Connection (24)
    let bytes = 100;
    if (status !== 204) bytes += 22; // Content-Length: <n>\r\n
    bytes += 32; // Access-Control-Allow-Origin: *\r\n
    if (r && r.headersOut) {
        for (const k in r.headersOut) {
            const v = r.headersOut[k];
            if (v !== undefined && v !== null) {
                bytes += k.length + String(v).length + 4; // ": " + "\r\n"
            }
        }
    }
    return bytes;
}

// ---- caller attribution ---------------------------------------------------
// `scoped("usage")` returns the two call helpers bound to one feature name.
// Scope is per helper rather than a module-level value on purpose: several
// requests are in flight in one worker at a time, so an ambient "current scope"
// would attribute a call to whichever handler last set it.
function scoped(scope) {
    const name = typeof scope === "string" && scope ? scope : "other";
    return {
        redis: function () {
            return callRedis(name, Array.prototype.slice.call(arguments));
        },
        redisPipeline: function (commands) {
            return callPipeline(name, commands);
        },
    };
}

// Credentials + URL check shared by the single-command and pipeline callers, so
// the two can't drift. Trailing slash is stripped because the pipeline endpoint is
// reached by appending a path. Cached after the first valid read: the env is
// fixed for the process life, so later calls skip the env lookup and regex.
let cachedEndpoint = null;

function redisEndpoint() {
    if (cachedEndpoint) return cachedEndpoint;
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) throw new Error("UPSTASH_REDIS_REST_URL/TOKEN not configured");
    if (typeof url !== "string" || !/^https?:\/\//.test(url)) {
        throw new Error("UPSTASH_REDIS_REST_URL must start with http:// or https://");
    }
    cachedEndpoint = { url: url.replace(/\/$/, ""), token: token };
    return cachedEndpoint;
}

function redis() {
    return callRedis("other", Array.prototype.slice.call(arguments));
}

function redisPipeline(commands) {
    return callPipeline("other", commands);
}

async function callRedis(scope, args) {
    // Plain property access, not destructuring: the njs bundled in the runtime image
    // rejects destructuring assignment outright (SyntaxError at load time), and this
    // code has never used it elsewhere.
    const endpoint = redisEndpoint();
    const body = JSON.stringify(args);
    const started = Date.now();
    let res;
    try {
        res = await ngx.fetch(endpoint.url, {
            method: "POST",
            headers: { Authorization: `Bearer ${endpoint.token}`, "Content-Type": "application/json" },
            body: body,
        });
    } catch (e) {
        noteUpstash(scope, 1, body.length, 0, Date.now() - started, true);
        throw e;
    }
    // text() rather than json(): the response body length is the outbound byte
    // count for this call, and it is only paid on a cache miss.
    const text = await res.text();
    const ms = Date.now() - started;
    let data;
    try {
        data = JSON.parse(text);
    } catch (e) {
        noteUpstash(scope, 1, body.length, text.length, ms, true);
        throw e;
    }
    noteUpstash(scope, 1, body.length, text.length, ms, Boolean(data && data.error));
    if (data.error) throw new Error(`Redis: ${data.error}`);
    return data.result;
}

// Several commands in ONE HTTP request: POST <url>/pipeline with a two-dimensional
// body of command arrays, answered by one {"result"} or {"error"} object per command,
// in order. Each Upstash REST call is a full round trip to a remote host, so this is
// the difference between N round trips and one — and unlike parallel `ngx.fetch`
// calls it needs a single connection with a single handshake.
//
// Two properties matter when using it:
//  - NOT atomic. Other clients' commands may interleave with the pipeline, so this is
//    only safe for commands that don't need isolation from each other or from writers.
//  - Ordered. Commands execute in the order given, so a read placed after some writes
//    in the same pipeline observes them. That is why a read can safely ride along with
//    the writes that feed it, where a sibling promise would race.
// Commands are still billed individually; the saving is round trips, not commands.
async function callPipeline(scope, commands) {
    const endpoint = redisEndpoint();
    const body = JSON.stringify(commands);
    const started = Date.now();
    let res;
    try {
        res = await ngx.fetch(endpoint.url + "/pipeline", {
            method: "POST",
            headers: { Authorization: `Bearer ${endpoint.token}`, "Content-Type": "application/json" },
            body: body,
        });
    } catch (e) {
        noteUpstash(scope, 1, body.length, 0, Date.now() - started, true);
        throw e;
    }
    const text = await res.text();
    const ms = Date.now() - started;
    let data;
    try {
        data = JSON.parse(text);
    } catch (e) {
        noteUpstash(scope, 1, body.length, text.length, ms, true);
        throw e;
    }
    noteUpstash(scope, 1, body.length, text.length, ms, !Array.isArray(data));
    if (!Array.isArray(data)) {
        throw new Error(`Redis pipeline: ${data && data.error ? data.error : "unexpected response"}`);
    }
    const results = [];
    for (let i = 0; i < data.length; i += 1) {
        const item = data[i];
        if (item && item.error) throw new Error(`Redis: ${item.error}`);
        results.push(item ? item.result : null);
    }
    return results;
}

export default {
    estimateResponseHeaderBytes: estimateResponseHeaderBytes,
    netBucket: netBucket,
    netBucketBatch: netBucketBatch,
    noteUpstash: noteUpstash,
    redis: redis,
    redisPipeline: redisPipeline,
    scoped: scoped,
};
