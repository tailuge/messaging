// Pending club submissions: one KV key (`clubs:pending`) holds every row.
// There is no cache: GET reads KV, and POST reads KV, appends one row and
// writes it back.
//
// Imports follow the rule that njs enforces: one default export per module,
// members aliased locally. Named imports fail at load time.
import upstash from './upstash.njs';

const kvPending = upstash.scoped("pending");
const netBucketBatch = upstash.netBucketBatch;
const estimateResponseHeaderBytes = upstash.estimateResponseHeaderBytes;

// This route's row in the usage page's bytes-by-route table. The slug matches
// API_SLUGS in nchan_meta.js and apiSlug in api.njs.
const ROUTE_SLUG = "clubs-pending";
const KV_KEY = "clubs:pending";
const MAX_NAME = 12;
const MAX_NOTES = 256;

function logPending(message) {
    ngx.log(ngx.ERR, "CLUB-PENDING: " + message);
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
    if (status >= 400) logPending("answered " + status + " body=" + payload);
    r.return(status, payload);
}

function emptyPending() {
    return { version: 1, pending: [] };
}

function parsePending(raw) {
    if (!raw) return emptyPending();
    let value;
    try {
        value = JSON.parse(raw);
    } catch (e) {
        value = null;
    }
    if (!value || typeof value !== "object" || !Array.isArray(value.pending)) {
        return emptyPending();
    }
    // Rows are name, notes and createdAt only; any older url field is dropped.
    const pending = value.pending.map(function (row) {
        const obj = row && typeof row === "object" ? row : {};
        return {
            name: typeof obj.name === "string" ? obj.name : "",
            notes: typeof obj.notes === "string" ? obj.notes : "",
            createdAt: typeof obj.createdAt === "string" ? obj.createdAt : "",
        };
    });
    return {
        version: typeof value.version === "number" ? value.version : 1,
        pending: pending,
    };
}

async function readPending() {
    const raw = await kvPending.redis("GET", KV_KEY);
    return parsePending(raw);
}

async function listPending(r) {
    r.headersOut['Cache-Control'] = 'no-store';
    const value = await readPending();
    return json(r, 200, { pending: value.pending });
}

async function addPending(r) {
    let body;
    try {
        body = JSON.parse(r.requestText || "");
    } catch (e) {
        body = null;
    }
    if (!body || typeof body !== "object") {
        return json(r, 400, { error: "Body must be JSON" });
    }
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > MAX_NAME) {
        return json(r, 400, { error: "name must be 1 to " + MAX_NAME + " characters" });
    }
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    if (notes.length > MAX_NOTES) {
        return json(r, 400, { error: "notes must be at most " + MAX_NOTES + " characters" });
    }
    const current = await readPending();
    current.pending.push({ name: name, notes: notes, createdAt: new Date().toISOString() });
    await kvPending.redis("SET", KV_KEY, JSON.stringify(current));
    logPending("added name=" + name);
    // Success has no body; the dashboard reads the list with GET.
    r.headersOut['Content-Type'] = 'text/plain';
    noteResponseBytes(r, "", 200);
    return r.return(200);
}

export default { listPending, addPending, readPending, parsePending, KV_KEY, MAX_NOTES };
