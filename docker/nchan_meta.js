// The only thing this module writes to Upstash: the daily online peak below.
// Everything else it keeps is in-memory, shared-dict state.
import upstash from './upstash.njs';
// Built-in njs module, OpenSSL-backed and synchronous. Only etagJsonText()
// below uses it, to derive the presence snapshot validator.
import crypto from 'crypto';
const estimateResponseHeaderBytes = upstash.estimateResponseHeaderBytes;

// The daily peak is the only KV traffic this module generates, so its calls are
// scoped: the dashboard prices it separately from the API's reads.
const peakKv = upstash.scoped("peak");

function getClientIp(r) {
  const xff = r.headersIn["x-forwarded-for"];
  if (xff && typeof xff === "string") {
    const first = xff.split(",")[0].trim();
    if (first) return first;
  }
  return r.headersIn["cf-connecting-ip"] || r.headersIn["x-real-ip"] || r.remoteAddress;
}

function obfuscateIp(ip) {
  if (ip.includes(":")) {
    return ip.replace(/[0-9a-f](?=:)/gi, "x");
  }
  // The trailing octet changes between sessions for the same subscriber, so it
  // is dropped with the leading digits: one cache entry per block, not per
  // address, which is what keeps a lookup (and the entry) shared by the many
  // addresses of one connection.
  return ip.replace(/\.\d+$/, ".x").replace(/\d(?=\.)/g, "x");
}

function obfuscateOrigin(origin) {
  var protoEnd = origin.indexOf("://");
  if (protoEnd === -1) return origin;

  var proto = origin.substring(0, protoEnd + 3);
  var rest = origin.substring(protoEnd + 3);
  var queryStart = rest.search(/[?&]/);
  if (queryStart !== -1) rest = rest.substring(0, queryStart);
  var pathStart = rest.indexOf("/");
  var hostPart = pathStart === -1 ? rest : rest.substring(0, pathStart);
  var pathPart = pathStart === -1 ? "" : rest.substring(pathStart);

  return proto + obfuscateIp(hostPart) + pathPart;
}

// OS labels are three characters to keep the dashboard cell short. ChromeOS
// and Linux have fixed abbreviations; any other X11
// platform token (Ubuntu, Fedora, FreeBSD, ...) keeps the first three letters
// of the token as the user agent reports it.
function osLabel(token) {
  if (/^cros$/i.test(token)) return "Chr";
  if (/^linux$/i.test(token)) return "Lnx";
  return token.substring(0, 3).replace(/^[a-z]/, function (c) { return c.toUpperCase(); });
}

// Meta's crawlers (facebookexternalhit for link previews, meta-externalagent
// and meta-externalfetcher for indexing) send no OS token at all: they run on
// Facebook's servers, so there is nothing to parse and the plain OS rules would
// leave both fields as the raw user agent. Their tokens are also not
// crawler-shaped (no bot/crawler/spider suffix), so any user agent mentioning
// Facebook is labelled FB in both fields — meta-externalagent names it only in
// its docs URL (developers.facebook.com). Facebook's in-app browsers are
// unaffected: they identify themselves with FBAN/FBAV tokens, not "facebook".
function isFacebookCrawler(ua) {
  return /facebook/i.test(ua);
}

// Search crawlers send a browser-shaped user agent (Bing's crawler adds a
// Chrome token) and often no OS hint at all, so they are recognised before the
// OS and browser rules. The trailing slash keeps model names such as "CUBOT"
// out, since crawler tokens always carry a version.
function crawlerName(ua) {
  var match = ua.match(/(?:^|[\s;(])([a-z0-9._-]*(?:bot|crawler|spider))\//i);
  if (match) return match[1];
  // Bots in the standard form "(compatible; Name/1.0; +https://...)"
  // have no bot/crawler/spider suffix. The +http contact URL keeps old
  // IE-style "compatible; MSIE 10.0; Windows ..." agents out.
  var compat = ua.match(/\bcompatible;\s*([a-z0-9._-]+)\/[\d.]+\s*;\s*\+https?:\/\//i);
  return compat ? compat[1] : "";
}

// "bingbot" -> "Bing", "Googlebot" -> "Goog"; crawlers whose token is the
// generic word keep "Bot".
function crawlerLabel(name) {
  var base = name.toLowerCase().replace(/(?:bot|crawler|spider)$/, "");
  if (!base) return "Bot";
  return base.substring(0, 4).replace(/^[a-z]/, function (c) { return c.toUpperCase(); });
}

// The X11 platform comment is the only OS hint in many desktop user agents:
// "(X11; CrOS x86_64 14541.0.0)", "(X11; Ubuntu; Linux x86_64; rv:109.0)".
// "U" is an old locale marker rather than an OS, so it is skipped.
function x11Platform(ua) {
  var comment = ua.match(/\(X11;([^)]*)\)/);
  if (!comment) return "";
  var parts = comment[1].split(";");
  for (var i = 0; i < parts.length; i++) {
    var token = parts[i].trim().split(/\s+/)[0];
    if (token && !/^u$/i.test(token)) return token;
  }
  return "";
}

function parseUA(ua) {
  var os = "Unknown";
  var browser = "Unknown";

  if (ua) {
    var platform = x11Platform(ua);
    var crawler = crawlerName(ua);
    if (isFacebookCrawler(ua)) { os = "FB"; browser = "FB"; }
    else if (crawler) { os = "Bot"; browser = crawlerLabel(crawler); }
    else if (/Tauri/i.test(ua)) { os = "Tau"; browser = "Tau"; }
    else if (/Android/i.test(ua)) os = "And";
    else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
    else if (/Windows NT/i.test(ua)) os = "Win";
    else if (/Mac OS X|Macintosh/i.test(ua)) os = "Mac";
    else if (platform) os = osLabel(platform);
    else if (/Linux/i.test(ua)) os = "Lnx";

    // Browser labels are three letters too, and independent of the OS labels
    // (so "Chr Chr" for Chrome on ChromeOS is fine). A fourth letter keeps a
    // browser family apart: Chromium is "Chro", Chrome is "Chr". Chromium must
    // be tested first because its user agent also carries the Chrome token.
    if (browser === "Unknown") {
      if (/Edg\//i.test(ua)) browser = "Edg";
      else if (/OPR\//i.test(ua) || /Opera\//i.test(ua)) browser = "Opr";
      else if (/SamsungBrowser\//i.test(ua)) browser = "Sam";
      else if (/Chromium\//i.test(ua)) browser = "Chro";
      else if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) browser = "Chr";
      else if (/Firefox\//i.test(ua) || /FxiOS\//i.test(ua)) browser = "Fir";
      // App-embedded browsers are tested late so a real browser token always
      // wins, but before Safari: the Pinterest in-app browser on iOS keeps the
      // WebKit/"Mobile/15E148" tokens (and some versions add Safari/), which
      // would otherwise be logged as Safari or left unclassified.
      else if (/Pinterest\//i.test(ua)) browser = "Pin";
      else if (/Safari\//i.test(ua)) browser = "Saf";
      // An app's embedded WKWebView sends the iOS WebKit tokens with no
      // browser token at all, so it is a WebView rather than Safari.
      else if (/AppleWebKit\//.test(ua) && /iPhone|iPad|iPod/.test(ua)) browser = "Web";
    }
  }

  return { os: os, browser: browser };
}

function reduceOrigin(origin) {
  if (!origin) return "";
  if (/^https?:\/\/(?:billiards\.tailuge\.workers\.dev|tailuge\.github\.io)(?=[/:]|$)/.test(origin)) return origin.replace(/^https?:\/\/(?:billiards\.tailuge\.workers\.dev|tailuge\.github\.io)/, "") || "/";
  return origin;
}

// Presence omits the own-site origin on the wire: absence means "/".
function isDefaultOrigin(origin) {
  return origin === undefined || origin === null || origin === "" || origin === "/";
}

// A user agent that has to be stored in the ip_cache value: "|" delimits the
// cache fields and the dashboard splits the value on it, so it can never
// survive here; newlines would break the value's readability; the length cap
// keeps a single entry from eating a large chunk of the ip_cache dict.
function cacheSafeUA(ua) {
  if (!ua) return "";
  return ua.replace(/[|\r\n]+/g, " ").replace(/\s+/g, " ").trim().substring(0, 200);
}

// Cache format: country|city|hits|origins|os|browser. A field that parseUA()
// could not classify keeps the raw user agent instead of the "Unknown" keyword,
// so unclassified traffic stays diagnosable and the regexes in parseUA() can be
// improved from real hits (the dashboard renders these fields verbatim).
function classifyForCache(parsedUA, ua) {
  // With no user agent at all there is nothing to retain, so the "Unknown"
  // keyword stays in that case.
  var fallback = cacheSafeUA(ua);
  return {
    os: parsedUA.os === "Unknown" && fallback ? fallback : parsedUA.os,
    browser: parsedUA.browser === "Unknown" && fallback ? fallback : parsedUA.browser,
  };
}

function formatCacheValue(country, city, count, origins, parsedUA, ua) {
  var classified = classifyForCache(parsedUA, ua);
  return `${country}|${city}|${count}|${origins}|${classified.os}|${classified.browser}`;
}

// Message identity, base36 so it stays short: 6 chars covers 36^6 = 2.2 billion
// messages. This is a shared-dict counter, not a random draw, because
// src/table.ts drops any message whose id it has seen before (that is how
// reconnect replays are suppressed) — a collision there silently swallows a
// real message rather than a duplicate. incr() keeps the count atomic across
// both workers; get/set would let them read the same value and issue the same
// id twice. The zone is in memory, so a container restart resumes from 0, which
// is accepted: the same restart wipes the retained buffer that replayed those
// old ids in the first place.
const MSG_ID_KEY = "m";

function createMessageId() {
  return ngx.shared.msg_ids.incr(MSG_ID_KEY, 1, 0).toString(36);
}

// Table frames are gameplay traffic: consumers read meta.msgId (replay dedup)
// and meta.ts (timing) only, so the geo/UA enrichment that the lobby uses is
// skipped for that channel. Everything else stays on the common path in
// publish().
function isTableChannel(r) {
  return r.uri.startsWith("/publish/table/");
}

// The two fields every message needs, whichever channel it is on. Table frames
// keep only `i` on the wire: the server timestamp `t` is removed late in
// publish() and the client rebuilds meta.ts from the Nchan frame id.
function createIdMeta() {
  return { t: Date.now(), i: createMessageId() };
}

// Meta keys are the compact wire names (payload.md §3.4, phase P1). The client
// decodes them back to canonical names in src/wire.ts.
function createMeta(r, country, city) {
  const meta = createIdMeta();
  meta.o = reduceOrigin(r.headersIn.origin || "");
  meta.c = country;
  meta.y = city || "";
  return meta;
}

// How long the per-IP ip_cache entries live: the geo/UA/origin entry and the
// "rref:" referrer list next to it. Both are passed explicitly to every set(),
// so the zone timeout in docker/nginx.conf is only the fallback. The referrer
// window /api/referrers reports is the same value. Declared above its first use:
// geoForRequest() runs from the publish and heartbeat paths.
const IP_CACHE_TTL_MS = 3 * 24 * 60 * 60 * 1000;

// Country and city for the request's client IP: the ip_cache entry when there is
// one, otherwise one bounded country.is lookup whose result seeds that entry.
// Shared with the match-result upload, which stores the same two fields, so this
// stays the only place that reads or writes the ip_cache geo fields — a cold
// upload seeds the entry presence traffic will read.
//
// `opts.touch === false` makes a cache hit read-only: the caller wants the two
// geo fields and nothing else, so the entry is not re-split, re-formatted and
// re-set. The heartbeat uses it, because a beat can add neither a hit to the
// counter nor an origin to the list (it carries the same origin as the join that
// seeded the entry). The 3-day TTL then counts from that user's last join or
// presence publish, so a tab that only ever heartbeats re-seeds the entry with
// one country.is lookup every three days instead of writing it every 2 minutes.
async function geoForRequest(r, opts) {
  const ip = getClientIp(r);
  const obfuscatedIp = obfuscateIp(ip);
  const cache = ngx.shared.ip_cache;
  const origin = reduceOrigin(r.headersIn.origin || "");
  const cached = cache.get(obfuscatedIp);

  if (cached) {
    const parts = cached.split("|");
    const country = parts[0];
    const city = parts[1] || "";
    if (opts && opts.touch === false) return { country: country, city: city };
    const count = parseInt(parts[2]) || 0;
    let origins = parts[3] || "";
    const originsArr = origins ? origins.split(",") : [];
    const obfuscatedOrigin = origin ? obfuscateOrigin(origin) : "";
    if (obfuscatedOrigin && originsArr.indexOf(obfuscatedOrigin) === -1) {
      originsArr.push(obfuscatedOrigin);
      origins = originsArr.join(",");
    }
    // The os|browser classification is stored per IP, not per request, so a hit
    // reuses it instead of paying parseUA()'s ~15 regexes on every join and
    // heartbeat. Only an entry written before those fields existed reclassifies.
    let osField = parts[4];
    let browserField = parts[5];
    if (osField === undefined || browserField === undefined) {
      const ua = r.headersIn["user-agent"] || "";
      const classified = classifyForCache(parseUA(ua), ua);
      osField = classified.os;
      browserField = classified.browser;
    }
    cache.set(
      obfuscatedIp,
      `${country}|${city}|${count + 1}|${origins}|${osField}|${browserField}`,
      IP_CACHE_TTL_MS,
    );
    return { country: country, city: city };
  }

  const ua = r.headersIn["user-agent"] || "";
  const parsedUA = parseUA(ua);

  let country = "XX";
  let city = "";
  try {
    const reply = await ngx.fetch(`https://api.country.is/${ip}?fields=city`, {
      timeout: 2000,
      headers: { "User-Agent": "Nginx-NJS-Messaging" },
    });
    const text = await reply.text();
    noteGeoFetch(text.length);
    const data = JSON.parse(text);
    country = data.country || "XX";
    city = data.city || "";
  } catch (e) {
    ngx.log(ngx.WARN, `api error: ${e.message} for ip: ${ip.substring(0, 8)}`);
  }

  const obfuscatedOrigin = origin ? obfuscateOrigin(origin) : "";
  cache.set(obfuscatedIp, formatCacheValue(country, city, 1, obfuscatedOrigin, parsedUA, ua), IP_CACHE_TTL_MS);
  return { country: country, city: city };
}

async function buildMeta(r, opts) {
  const geo = await geoForRequest(r, opts);
  return createMeta(r, geo.country, geo.city);
}

function injectMetaString(rawText, meta) {
  const metaStr = JSON.stringify(meta);
  const trimmed = rawText.trim();
  if (/"meta"\s*:\s*\{/.test(trimmed)) {
    // Replace existing top-level "meta": { ... }
    const metaIdx = trimmed.indexOf('"meta"');
    if (metaIdx !== -1) {
      const startBrace = trimmed.indexOf('{', metaIdx);
      if (startBrace !== -1) {
        let depth = 0;
        let endIdx = -1;
        for (let i = startBrace; i < trimmed.length; i++) {
          if (trimmed[i] === '{') depth++;
          else if (trimmed[i] === '}') {
            depth--;
            if (depth === 0) { endIdx = i; break; }
          }
        }
        if (endIdx !== -1) {
          return trimmed.substring(0, metaIdx) + `"meta":${metaStr}` + trimmed.substring(endIdx + 1);
        }
      }
    }
  }
  // Inject into JSON object
  const lastBrace = trimmed.lastIndexOf('}');
  if (lastBrace === -1) return rawText;
  const content = trimmed.substring(1, lastBrace).trim();
  if (content.length === 0) {
    return `{"meta":${metaStr}}`;
  }
  return trimmed.substring(0, lastBrace) + `,"meta":${metaStr}}`;
}

// Presence registry (Phase 1). The last published presence frame per user is
// kept in a shared dict so the dashboard can read the online list in one request
// instead of replaying the channel buffer. The channel itself is untouched: its
// retention, replay and fan-out stay exactly as they are.
// Must stay above the client's heartbeat interval (120 s) with margin for
// delivery latency: a frame older than this is dropped from snapshots.
const PRESENCE_TTL_MS = 130 * 1000;
const PRESENCE_KEY_PREFIX = "u:";
const LEAVE_GRACE_MS = 5 * 1000;
const INTERNAL_PUBLISH_TIMEOUT_MS = 2000;

// Players remembered per table for /api/tables/recent, written by table_sub().
const TABLE_UIDS_LIMIT = 8;
// A departure reaches the server twice: the page's own leave through publish()
// and the auto-leave when its socket closes (presence_unsub). The second one is
// dropped by remembering the leave rather than inferring it from the registry —
// a hidden tab's entry expires 130 s after its last heartbeat, and that leave
// must still go out. Joining again clears the marker, so a later departure is
// published. Same dict as the registry; the 5 s TTL bounds the extra keys.
const LEAVE_SEEN_PREFIX = "l:";
const LEAVE_DEDUPE_MS = 5 * 1000;

// Presence fanout elision (tune.md). 1 sends only the fields that differ from
// the frame stored for this user; 0 sends the full enriched frame. Flip this one
// line to roll back — there is no build arg and no environment variable.
const PRESENCE_ELIDE = 1;

// Required fields, per key spelling: always forwarded, never diffed. `n` is here
// because the lobby sorts on userName, so a record can never go without one.
const PRESENCE_REQUIRED = {
  compact: ["m", "t", "u", "n"],
  canonical: ["messageType", "type", "userId", "userName"],
};

// Required keys that are envelope, not data: `m`/`u` never change within a
// session and `t` flips between join and heartbeat, so they are forwarded on
// every frame without counting as a change.
const PRESENCE_ENVELOPE = {
  compact: ["m", "t", "u"],
  canonical: ["messageType", "type", "userId"],
};

// Empty fields dropped from both the first fanout frame and the served snapshot:
// the `""` table/arena clear and `{}` options every publish carries read
// identically when absent. Both key spellings are listed because the registry
// stores whatever the publisher sent. Declared here, above its first use in
// trimFirstPresenceFrame() — a later top-level const is not initialized yet when
// the publish path runs.
const PRESENCE_EMPTY_TRIM_KEYS = ["T", "tableId", "A", "arenaId", "o", "options"];
const HISTORY_KEY_PREFIX = "s:";
const HISTORY_LAST_KEY = "last";
// 10 minutes. The chart plots a step per bucket and keeps the bucket's peak,
// so a shorter window adds no visible detail, and one entry per 10 minutes is
// a tenth of the previous per-minute count in the shared zone.
const HISTORY_BUCKET_MS = 10 * 60 * 1000;

function isPresenceLobbyChannel(r) {
  return r.uri === "/publish/presence/lobby";
}

function presenceUserId(payload) {
  const id = payload && (payload.userId || payload.u);
  return typeof id === "string" && id.length > 0 && id.length <= 128 ? id : null;
}

function isPresenceHeartbeat(payload) {
  const type = payload && (payload.type || payload.t);
  return type === "heartbeat" || type === "h";
}

// True when a leave for this user was already published inside the window;
// otherwise records this one and returns false. Every leave path calls it, so
// the pair collapses whichever of the two arrives first.
function leaveAlreadyPublished(userId) {
  if (!userId) return false;
  const dict = ngx.shared.presence_live;
  const key = LEAVE_SEEN_PREFIX + userId;
  const last = parseInt(dict.get(key), 10) || 0;
  if (last && Date.now() - last < LEAVE_DEDUPE_MS) return true;
  dict.set(key, String(Date.now()), LEAVE_DEDUPE_MS);
  return false;
}

function deferLeave(userId) {
  const grace = ngx.shared.leave_grace;
  if (!grace || !userId || userId === "unknown") return;
  if (!grace.get(userId)) grace.set(userId, String(Date.now()));
}

function clearDeferredLeave(userId) {
  const grace = ngx.shared.leave_grace;
  if (!grace || !userId || userId === "unknown") return;
  // Any fresh presence frame proves the user has reconnected, even when it
  // arrives just after the grace deadline. Keep this ahead of the sweeper so
  // it cannot publish a stale leave immediately before processing that frame.
  grace.delete(userId);
}

async function flushExpiredLeaves(r) {
  const grace = ngx.shared.leave_grace;
  if (!grace) return;
  const keys = grace.keys() || [];
  if (keys.length === 0) return;

  const now = Date.now();
  for (let i = 0; i < keys.length; i++) {
    const userId = keys[i];
    const leavingAt = parseInt(grace.get(userId), 10) || 0;
    if (!leavingAt || now - leavingAt < LEAVE_GRACE_MS) continue;

    // A join or heartbeat on another worker may have refreshed presence after
    // this worker read the pending leave.
    grace.delete(userId);
    const entry = decodePresenceEntry(ngx.shared.presence_live.get(PRESENCE_KEY_PREFIX + userId));
    const lastSeen = entry ? presenceFrameTs(entry.parsed) : null;
    if (lastSeen !== null && lastSeen > leavingAt) continue;

    ngx.shared.presence_live.delete(PRESENCE_KEY_PREFIX + userId);
    clearChallengesFrom(userId);
    if (leaveAlreadyPublished(userId)) continue;
    await publish_auto_leave(r, "/internal/publish/presence/lobby", { m: "p", t: "l", u: userId }, { t: now });
    return;
  }
}

// The dict value is the enriched presence body exactly as published, so a
// heartbeat refreshes both the frame and its 130 s TTL by replacing the entry.
// Anything else in the zone (a body from before this format, a half-written
// value) is not a frame and is skipped rather than guessed at.
function decodePresenceEntry(raw) {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? { body: raw, parsed: parsed } : null;
  } catch (e) { return null; }
}

function presenceFrameTs(frame) {
  const meta = (frame && frame.meta) || {};
  const ts = typeof meta.t === "number" ? meta.t : meta.ts;
  return typeof ts === "number" ? ts : null;
}

function presenceBodyTs(body) {
  try {
    return presenceFrameTs(JSON.parse(body));
  } catch (e) { return null; }
}

// The full frame stored for a user, or null. Read before updatePresenceRegistry
// overwrites the entry: it is the base for the elided fanout.
function parsePresenceEntryFrame(entry) {
  return entry && entry.parsed && typeof entry.parsed === "object" ? entry.parsed : null;
}

function presencePreviousBody(userId) {
  if (!userId) return null;
  const raw = ngx.shared.presence_live.get(PRESENCE_KEY_PREFIX + userId);
  return parsePresenceEntryFrame(decodePresenceEntry(raw));
}

// Compact (P1) and canonical publishers both exist, and a frame elided against
// one spelling while using the other would null every key it "dropped". A
// mismatch is sent whole instead, which is always correct and only costs bytes.
function presenceSpelling(frame) {
  if (!frame) return null;
  if (frame.m !== undefined) return "compact";
  if (frame.messageType !== undefined) return "canonical";
  return null;
}

// Presence has no meaningful empty state: absent, null, {}, false and "" all
// mean "nothing set". The empty string matters because the lobby always carries
// tableId/arenaId, using "" for "available", while the game publisher omits
// them; without this the two spellings look like a change on every handoff. A
// real id still differs from "", so an explicit clear is still published.
function presenceEmpty(value) {
  if (value === undefined || value === null || value === false || value === "") return true;
  if (typeof value !== "object") return false;
  for (const key in value) return false;
  return true;
}

function sameFrameValue(a, b) {
  if (a === b) return true;
  if (presenceEmpty(a) && presenceEmpty(b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

// Diff a full presence frame against the one stored for that user. Absent means
// "unchanged"; a stored key missing from the new frame becomes null, which the
// client applies as a delete. meta.i is dropped outright: it is new on every
// publish so it never matches, and nothing on the presence path reads it.
// Returns null when nothing but the timestamp changed, i.e. no frame is due.
function elidePresence(previous, next) {
  const spelling = presenceSpelling(next);
  if (!spelling || presenceSpelling(previous) !== spelling) return next;
  const required = PRESENCE_REQUIRED[spelling];
  const envelope = PRESENCE_ENVELOPE[spelling];
  const out = {};
  // A required key is forwarded even when unchanged, but a difference in one is
  // still a real change. `n` (userName) is the case that matters: it rides on
  // every frame so a merge can never lose it, so without this test a rename on
  // its own leaves nothing due and the new name is never published.
  let changed = false;
  for (let i = 0; i < required.length; i++) {
    const key = required[i];
    if (next[key] === undefined) continue;
    out[key] = next[key];
    if (envelope.indexOf(key) === -1 && !sameFrameValue(previous[key], next[key])) changed = true;
  }
  for (const key in next) {
    if (key === "meta" || required.indexOf(key) !== -1) continue;
    if (!sameFrameValue(previous[key], next[key])) out[key] = next[key];
  }
  const previousMeta = previous.meta || {};
  const nextMeta = next.meta || {};
  // Neither the timestamp nor the identity fields are presence state. The
  // server keeps the timestamp in the registry for TTL, sweep and diffing, but
  // never forwards it: clients stamp receipt time with Date.now().
  const tsKey = spelling === "compact" ? "t" : "ts";
  const meta = {};
  for (const metaKey in nextMeta) {
    // `i` is a fresh message id on every publish, and `v` is the front-end
    // build version: the lobby and game clients report different schemes, so
    // diffing it would keep two pages of the same user publishing on every
    // handoff. Neither is presence state; full frames and snapshots still
    // carry them. `o` is handled below: it is not diffed.
    if (metaKey === "i" || metaKey === "v" || metaKey === "version" || metaKey === "o" || metaKey === tsKey) continue;
    if (!sameFrameValue(previousMeta[metaKey], nextMeta[metaKey])) {
      meta[metaKey] = nextMeta[metaKey];
      changed = true;
    }
  }
  // Origin is not diffed: absence always means the own-site "/". A non-default
  // origin rides every frame so a diff can never drop it, and a change to "/"
  // still counts as a change so the frame is sent without `o`.
  const nextOrigin = nextMeta.o;
  const previousOrigin = previousMeta.o;
  if (!isDefaultOrigin(nextOrigin)) meta.o = nextOrigin;
  if (
    isDefaultOrigin(previousOrigin) !== isDefaultOrigin(nextOrigin) ||
    (!isDefaultOrigin(nextOrigin) && previousOrigin !== nextOrigin)
  ) {
    changed = true;
  }
  if (Object.keys(meta).length > 0) out.meta = meta;
  for (const key in previous) {
    if (key === "meta" || required.indexOf(key) !== -1) continue;
    if (next[key] === undefined && !presenceEmpty(previous[key])) out[key] = null;
  }
  if (changed) return out;
  for (const key in out) {
    if (required.indexOf(key) === -1 && key !== "meta") return out;
  }
  return null;
}

// First frame of a session: the registry holds nothing for this user, so an
// empty T/A/o has no previous value to clear and every reader already treats it
// as "nothing set" (same list and emptiness rule as the snapshot projection). A
// real id still rides: presenceEmpty() is false for it. meta is left alone on
// purpose — meta.i and meta.v only ever ride this frame, and elidePresence()
// drops both, so this is deliberately not a trip through it (slim.md).
function trimFirstPresenceFrame(frame) {
  if (!frame || typeof frame !== "object") return frame;
  let copy = null;
  for (let i = 0; i < PRESENCE_EMPTY_TRIM_KEYS.length; i++) {
    const key = PRESENCE_EMPTY_TRIM_KEYS[i];
    if (key in frame && presenceEmpty(frame[key])) {
      if (copy === null) copy = Object.assign({}, frame);
      delete copy[key];
    }
  }
  return copy === null ? frame : copy;
}

// Called after the enriched body is built and before it is forwarded. Must never
// affect the publish: the caller wraps it in try/catch and the request continues
// unchanged whichever way this goes.
function updatePresenceRegistry(r, reqText, body, parsedPayload) {
  if (!isPresenceLobbyChannel(r)) return;
  const payload = parsedPayload || JSON.parse(reqText);
  const userId = presenceUserId(payload);
  if (!userId) return;
  const type = payload.type || payload.t;
  const key = PRESENCE_KEY_PREFIX + userId;
  const dict = ngx.shared.presence_live;
  if (type === "leave" || type === "l") {
    dict.delete(key);
    clearChallengesFrom(userId);
  } else if (type === "join" || type === "heartbeat" || type === "j" || type === "h") {
    dict.set(key, body, PRESENCE_TTL_MS);
    // Present again: a later departure is a new one, not the repeat of the
    // leave that preceded this join.
    dict.delete(LEAVE_SEEN_PREFIX + userId);
  }
  return recordPresenceCount();
}

// Open challenges: one entry per pair, "c:<challengerId>|<challengeeId>" -> the
// enriched offer body. The body is kept rather than just a time so a target who
// (re)joins can be sent the original offer, options included. Matched from the
// already-parsed compact frame (m/t/u/e), so no extra JSON parse or regex scan.
// Entries expire on the zone timeout (1 min), the held-offer limit from
// lostchallenge.md section 6, so a missed resolution cannot linger.
const CHALLENGE_KEY_PREFIX = "c:";

// A challenger who leaves no longer has open offers. Only offers they sent are
// removed; the target's own leave does nothing.
function clearChallengesFrom(userId) {
  const dict = ngx.shared.challenges_live;
  const prefix = CHALLENGE_KEY_PREFIX + userId + "|";
  const keys = dict.keys() || [];
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].indexOf(prefix) === 0) dict.delete(keys[i]);
  }
}

function updateChallengeRegistry(r, payload, body) {
  if (!isPresenceLobbyChannel(r) || !payload || payload.m !== "c") return;
  const type = payload.t;
  const challenger = payload.u;
  const challengee = payload.e;
  if (type !== "o" && type !== "a" && type !== "d" && type !== "x") return;
  if (typeof challenger !== "string" || typeof challengee !== "string") return;
  // accept, decline and cancel all carry the same challenger/challengee pair
  // as the offer, so one key covers the whole lifecycle.
  const key = CHALLENGE_KEY_PREFIX + challenger + "|" + challengee;
  const dict = ngx.shared.challenges_live;
  if (type === "o") {
    // The enriched body is exactly what was published, so a replay is the original
    // offer rather than a reconstruction of it.
    dict.set(key, body);
  } else {
    dict.delete(key);
  }
}

// The stored value is a published offer, so its time is the meta timestamp:
// compact "t" or canonical "ts". Meta is a flat object, so the first match is it.
function challengeSince(body) {
  if (typeof body !== "string") return NaN;
  const meta = /"meta"\s*:\s*\{([^{}]*)\}/.exec(body);
  if (!meta) return NaN;
  const ts = /"(?:t|ts)"\s*:\s*(\d+)/.exec(meta[1]);
  return ts ? parseInt(ts[1], 10) : NaN;
}

// The busiest count of the current UTC day, written to Upstash as it rises, in
// the same shape as the usage counters: sorted set `onlinePeakUsage`, member
// {"date":"YYYY-MM-DD"}, score = the peak. It is listed in USAGE_KEYS
// (api.njs), so GET /api/usage serves it with the rest of the dashboard.
//
// The maximum lives in memory, in `presence_history` as "<day>|<max>".
// A module variable would be per worker, so both workers would write their own
// way up the same rising count and the sentinel would cost two round trips per
// new maximum; the shared dict makes it one, and the two agree on the value.
// The first presence frame of a day (startup, or the UTC midnight roll) reads
// the stored value, so a restart continues from the persisted peak instead of
// writing its way back up to it. The write is ZADD ... GT, so a stale, lower
// peak cannot replace the stored one.
const DAILY_PEAK_METRIC = "onlinePeakUsage";
// Sits in the sampler's zone but outside its "s:" namespace, so
// presence_history_api() never reads it as a sample.
const PEAK_KEY = "peak";

let peakSeedDay = ""; // day whose ZSCORE this worker has in flight
let peakSeed = null;

// null means "nothing known for this day": absent, a previous day's record, or
// an unreadable one. The caller resets the record and seeds from Upstash.
function readPeakMax(day) {
  const raw = ngx.shared.presence_history.get(PEAK_KEY);
  if (!raw || typeof raw !== "string") return null;
  const sep = raw.indexOf("|");
  if (sep === -1 || raw.substring(0, sep) !== day) return null;
  const max = parseInt(raw.substring(sep + 1), 10);
  return max >= 0 ? max : null;
}

function writePeakMax(day, max) {
  ngx.shared.presence_history.set(PEAK_KEY, day + "|" + max);
}

function savePeak(day, count) {
  return peakKv.redis("ZADD", DAILY_PEAK_METRIC, "GT", String(count), JSON.stringify({ date: day }))
    .catch(function (e) {
      ngx.log(ngx.WARN, "online peak write failed: " + (e && e.message ? e.message : e));
    });
}

// A failed read is not fatal: the write still goes out and GT keeps a higher
// stored peak intact.
function seedPeak(day) {
  return peakKv.redis("ZSCORE", DAILY_PEAK_METRIC, JSON.stringify({ date: day }))
    .catch(function (e) {
      ngx.log(ngx.WARN, "online peak read failed: " + (e && e.message ? e.message : e));
    })
    .then(function (stored) {
      if (peakSeedDay !== day) return;
      peakSeed = null;
      const saved = parseInt(stored, 10) || 0;
      const max = readPeakMax(day);
      // The record went away while the read was in flight (a later day roll, or
      // an evicted zone): there is no in-memory maximum left to raise.
      if (max === null) return;
      // Live traffic since the seed went out may already have passed the stored
      // peak; those writes were held back for this read, so flush the highest.
      if (max > saved) return savePeak(day, max);
      writePeakMax(day, saved);
    });
}

function trackDailyPeak(count) {
  const day = new Date().toISOString().slice(0, 10);
  const max = readPeakMax(day);
  if (max === null) {
    // First frame of the day anywhere in this process: the worker that sees it
    // seeds from Upstash while the shared maximum starts at the live count. A
    // worker that already seeded this day just raises its own count.
    writePeakMax(day, count);
    if (peakSeedDay === day) return peakSeed;
    peakSeedDay = day;
    peakSeed = seedPeak(day);
    return peakSeed;
  }
  if (count <= max) return peakSeed;
  writePeakMax(day, count);
  // While the seed is in flight it owns the write: it re-reads the shared
  // maximum when it resolves, so a count that arrives during it costs no extra
  // request.
  return peakSeed || savePeak(day, count);
}

// The online count is the number of registered users, so the leave markers
// sharing this zone are skipped.
function presenceCount() {
  const keys = ngx.shared.presence_live.keys() || [];
  let count = 0;
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].indexOf(PRESENCE_KEY_PREFIX) === 0) count++;
  }
  return count;
}

// Users-online history for usage.html. The count is derived from the registry
// on every presence publish (a running counter cannot stay accurate: a frame's
// 130 s TTL expires without a hook), but a sample is stored only when the count
// differs from the last one, so heartbeats write nothing at all.
//
// Samples are bucketed by 10 minutes ("s:<bucket start>") so a churning count
// costs at most one entry per bucket, not one per change: the earlier
// per-change series filled the 64K zone in ~4 hours, after which every set()
// failed and the chart froze while the endpoint kept reporting the live count.
// Within a bucket the highest count wins, so a brief peak is not hidden by
// whatever value the bucket happens to end on.
function recordPresenceCount() {
  const count = String(presenceCount());
  // Before the unchanged-count return: a new peak is worth persisting even when
  // this bucket's sample is already up to date.
  const peakWrite = trackDailyPeak(parseInt(count, 10));
  const history = ngx.shared.presence_history;
  if (history.get(HISTORY_LAST_KEY) === count) return peakWrite;
  const bucket = Math.floor(Date.now() / HISTORY_BUCKET_MS) * HISTORY_BUCKET_MS;
  const key = HISTORY_KEY_PREFIX + bucket;
  const peak = parseInt(history.get(key), 10);
  if (!(peak >= parseInt(count, 10))) history.set(key, count);
  history.set(HISTORY_LAST_KEY, count);
  return peakWrite;
}

function incrementStat(key, delta) {
  if (typeof delta === "undefined") delta = 1;
  const stats = ngx.shared.system_stats;
  const current = parseInt(stats.get(key) || "0", 10) || 0;
  stats.set(key, String(current + delta));
}

function getStatsSnapshot(keys) {
  const stats = ngx.shared.system_stats;
  const snapshot = {};
  keys.forEach((key) => { snapshot[key] = parseInt(stats.get(key) || "0", 10) || 0; });
  return snapshot;
}

// ---- network byte accounting ----------------------------------------------
// In-memory minute buckets, lost on redeploy like the counters above. Every
// value written here is a length the caller already holds (a Content-Length
// header, or a string it was about to send), so nothing on the publish path
// parses a payload to measure it.
//
// One JSON object per minute, metric -> byte count:
//   n:<minute>   presence.in|presence.out|table.in|table.out|other.*|meta|
//                api.in|api.out, e:<route>/c:<route> (API egress and calls),
//                up.* (Upstash, api.njs), geo.* (country.is lookups)
//   subs:<channelId>                     live subscriber count (no minute)
//
// Packing a whole minute into one entry keeps the entry count bounded by time
// (1440/day) rather than by traffic. One key per metric per minute filled the
// zone in hours, which is why the window used to be a rolling 90 minutes.
// Nothing here is sampled: a bucket is written by the request that carried the
// bytes, so the series needs no timer and no repeating job.
const NET_PREFIX = "n:";
// Safety cap only. The buckets are in shared memory, so a restart ends the
// window anyway; the dashboard reads from process start (getStartTimeMs).
const NET_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Window for the /api/stats summary only; /api/net/history reads since uptime.
const NET_READ_MINUTES = 60;
const SUBS_KEY_PREFIX = "subs:";
// nchan_subscriber_timeout is 7200s; a stale entry is garbage after that.
const SUBS_TTL_MS = 7500000;

// Read-modify-write like incrementStat(): SharedDict.incr() cannot give a key
// it creates a TTL, and these buckets must expire. The two workers can lose a
// delta when they write the same minute at once, which a diagnostic counter
// can tolerate.
function netBucketBatch(dict, minute, updates) {
  const key = NET_PREFIX + minute;
  const raw = dict.get(key);
  let bucket = {};
  if (raw) {
    try { bucket = JSON.parse(raw) || {}; } catch (e) { bucket = {}; }
  }
  let dirty = false;
  for (let i = 0; i < updates.length; i++) {
    const metric = updates[i][0];
    const delta = updates[i][1];
    if (!(delta > 0)) continue;
    bucket[metric] = (parseInt(bucket[metric], 10) || 0) + delta;
    dirty = true;
  }
  if (dirty) dict.set(key, JSON.stringify(bucket), NET_TTL_MS);
}

function netBucket(dict, minute, metric, delta) {
  if (!(delta > 0)) return;
  netBucketBatch(dict, minute, [[metric, delta]]);
}

function noteNetMetric(metric, delta) {
  const dict = ngx.shared.net_stats;
  if (!dict) return;
  const minute = Math.floor(Date.now() / 60000);
  netBucket(dict, minute, metric, delta);
}

function noteNetMetrics(updates) {
  const dict = ngx.shared.net_stats;
  if (!dict) return;
  netBucketBatch(dict, Math.floor(Date.now() / 60000), updates);
}

// `outBytes` is one copy of the message; fanout multiplies it because Nchan
// writes a separate frame to every subscriber.
function notePublishBytes(family, inBytes, outBytes, fanout, metaBytes, subtype) {
  const dict = ngx.shared.net_stats;
  if (!dict) return;
  const minute = Math.floor(Date.now() / 60000);
  const fanoutBytes = outBytes * (fanout > 0 ? fanout : 1);
  const updates = [
    [family + ".in", inBytes],
    [family + ".out", fanoutBytes],
    ["meta", metaBytes],
  ];
  if (subtype) {
    updates.push([family + ".out." + subtype, fanoutBytes]);
    updates.push([family + ".msg." + subtype, 1]);
  }
  netBucketBatch(dict, minute, updates);
}

function presenceSubtype(incoming, isPresence) {
  if (isPresence) {
    if (incoming && (incoming.t === "j" || incoming.type === "join")) return "join";
    if (incoming && (incoming.t === "l" || incoming.type === "leave")) return "leave";
    if (incoming && (incoming.t === "h" || incoming.type === "heartbeat")) return "heartbeat";
    return "other";
  }
  if (incoming && (incoming.m === "c" || incoming.messageType === "challenge")) return "challenge";
  return "other";
}

// Fanout source. Nchan exposes $nchan_channel_subscriber_count only on publisher
// locations, and these publishes reach the publisher through a subrequest, so
// the count is tracked here by the subscribe/unsubscribe hooks instead.
function noteSubscriber(channel, delta) {
  if (!channel) return;
  const dict = ngx.shared.net_stats;
  if (!dict) return;
  const key = SUBS_KEY_PREFIX + channel;
  const current = (parseInt(dict.get(key) || "0", 10) || 0) + delta;
  if (current <= 0) dict.delete(key);
  else dict.set(key, String(current), SUBS_TTL_MS);
}

function channelSubscribers(channel) {
  if (!channel) return 1;
  const dict = ngx.shared.net_stats;
  if (!dict) return 1;
  // 1 rather than 0: a publish before the first subscribe hook has fired still
  // reaches whoever is listening, and zero would hide the traffic entirely.
  return parseInt(dict.get(SUBS_KEY_PREFIX + channel) || "0", 10) || 1;
}

function publishFamily(r) {
  if (isPresenceLobbyChannel(r)) return "presence";
  if (isTableChannel(r)) return "table";
  return "other";
}

function publishChannel(r) {
  if (isTableChannel(r)) return r.uri.substring("/publish/table/".length);
  if (isPresenceLobbyChannel(r)) return "presence/lobby";
  return null;
}

// Exact body size: Content-Length when the client sent one, otherwise the
// decoded string as read (only the JSON ASCII payloads are close to exact here).
function requestBodyBytes(r, text) {
  const len = parseInt(r.headersIn["content-length"], 10);
  return len > 0 ? len : (text ? text.length : 0);
}

// Routes are collapsed to a fixed set of slugs so the zone stays bounded no
// matter how many paths exist. Prefix matching keeps /api/usage/<metric> on the
// "usage" row.
const API_SLUGS = [
  ["/api/summary", "summary"],
  ["/api/usage", "usage"],
  ["/api/arena", "arena"],
  ["/api/hiscores", "hiscores"],
  ["/api/match-results", "match-results"],
  ["/api/clubs/points", "clubs-points"],
  ["/api/clubs/pending", "clubs-pending"],
  ["/api/stats", "stats"],
  ["/api/online/presence", "presence"],
  ["/api/online/users", "online"],
  ["/api/presence/history", "presence-history"],
  ["/api/presence/heartbeat", "presence-beat"],
  ["/api/challenges", "challenges"],
  ["/api/tables/recent", "tables"],
  ["/api/net/history", "net-history"],
  ["/api/referrers", "referrers"],
  ["/api/referrer", "referrers"],
];

function apiSlug(uri) {
  for (let i = 0; i < API_SLUGS.length; i++) {
    if (uri.indexOf(API_SLUGS[i][0]) === 0) return API_SLUGS[i][1];
  }
  return "other";
}

// `payload` is the JSON string the handler is about to return; counting it is
// one length read. These are pre-gzip bytes.
function noteApiOut(r, payload, status) {
  const dict = ngx.shared.net_stats;
  if (!dict) return;
  const minute = Math.floor(Date.now() / 60000);
  const slug = apiSlug(r.uri);
  const updates = [
    ["e:" + slug, payload.length],
    ["c:" + slug, 1],
    ["api.hdr_out", estimateResponseHeaderBytes(r, status || 200)],
  ];
  const inBytes = parseInt(r.headersIn["content-length"], 10);
  if (inBytes > 0) updates.push(["api.in", inBytes]);
  netBucketBatch(dict, minute, updates);
}

// Cold-cache country lookup: the only external fetch on the publish path.
function noteGeoFetch(outBytes) {
  const dict = ngx.shared.net_stats;
  if (!dict) return;
  const minute = Math.floor(Date.now() / 60000);
  netBucketBatch(dict, minute, [
    ["geo.calls", 1],
    ["geo.out", outBytes],
  ]);
}

function zeros(count) {
  const out = [];
  for (let i = 0; i < count; i++) out.push(0);
  return out;
}

function addPoint(series, name, slot, value, minutes) {
  let arr = series[name];
  if (!arr) arr = series[name] = zeros(minutes);
  arr[slot] += value;
}

// One pass over the window's minute buckets: dense arrays for the chart, totals
// and per-route sums accumulated in the same loop. Reading by minute key rather
// than scanning dict.keys() keeps the cost proportional to the window and skips
// the zone's subscriber keys.
function readNet(firstMinute, nowMinute) {
  const dict = ngx.shared.net_stats;
  const minutes = nowMinute - firstMinute + 1;
  const totals = {};
  const routes = {};
  const series = {};

  for (let slot = 0; slot < minutes; slot++) {
    const raw = dict ? dict.get(NET_PREFIX + (firstMinute + slot)) : null;
    if (!raw) continue;
    let bucket;
    try { bucket = JSON.parse(raw); } catch (e) { continue; }
    if (!bucket) continue;
    for (const metric in bucket) {
      const value = parseInt(bucket[metric], 10);
      if (!value) continue;
      // Per-caller KV counters are totals only: the panel ranks callers over the
      // window and nothing draws a line per caller, so a dense series for each
      // would add (scopes x minutes) numbers to this response for nothing.
      if (metric.indexOf("up.") === 0 && metric.split(".").length === 3) {
        totals[metric] = (totals[metric] || 0) + value;
        continue;
      }
      if (metric.indexOf("e:") === 0 || metric.indexOf("c:") === 0) {
        const slug = metric.substring(2);
        let route = routes[slug];
        if (!route) route = routes[slug] = { bytes: 0, calls: 0 };
        if (metric.charAt(0) === "e") {
          route.bytes += value;
          totals["api.out"] = (totals["api.out"] || 0) + value;
          addPoint(series, "api.out", slot, value, minutes);
        } else route.calls += value;
        continue;
      }
      totals[metric] = (totals[metric] || 0) + value;
      addPoint(series, metric, slot, value, minutes);
    }
  }

  return { nowMinute: nowMinute, totals: totals, routes: routes, series: series };
}

// Oldest minute bucket still in the zone, or null when nothing was recorded.
// The bucket keys are bounded by time (one per minute, 7d TTL), so scanning
// them is cheaper than the readNet() loop the caller then runs.
function firstNetBucketMinute() {
  const dict = ngx.shared.net_stats;
  if (!dict) return null;
  const keys = dict.keys() || [];
  let first = null;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key.indexOf(NET_PREFIX) !== 0) continue;
    const minute = parseInt(key.substring(NET_PREFIX.length), 10);
    if (!isNaN(minute) && (first === null || minute < first)) first = minute;
  }
  return first;
}

function routeSummary(routes) {
  const out = [];
  for (const slug in routes) {
    out.push({ route: slug, bytes: routes[slug].bytes, calls: routes[slug].calls });
  }
  out.sort((a, b) => b.bytes - a.bytes);
  return out;
}

function subscriberTotals() {
  const dict = ngx.shared.net_stats;
  const out = { presence: 0, tables: 0, table_channels: 0 };
  if (!dict) return out;
  const keys = dict.keys() || [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key.indexOf(SUBS_KEY_PREFIX) !== 0) continue;
    const count = parseInt(dict.get(key), 10) || 0;
    if (key === SUBS_KEY_PREFIX + "presence/lobby") out.presence = count;
    else { out.tables += count; out.table_channels += 1; }
  }
  return out;
}

function netSummary(minutes) {
  const nowMinute = Math.floor(Date.now() / 60000);
  const net = readNet(nowMinute - minutes + 1, nowMinute);
  return {
    window_minutes: minutes,
    totals: net.totals,
    routes: routeSummary(net.routes),
    subscribers: subscriberTotals(),
  };
}

// Every presence fanout route ends here, so this is the one place to trim the
// coded message type: on the lobby channel an absent `m` means presence
// (challenges carry "m":"c", chat "m":"m") and the client restores it from
// the subscription. Table frames, which share this function, are untouched.
// The stored frame and the snapshot keep `m`; elision diffs against those, not
// against the body below.
async function internalPublish(path, method, body) {
  if (typeof body === "string" && path.indexOf("/publish/presence/") !== -1) {
    body = body.replace('"m":"p",', "");
  }
  // NJS fetch adds "Content-Type: text/plain;charset=UTF-8" to a string body.
  // For table channels Nchan stores that on the message and sends a
  // `content-type:` line to ws+meta.nchan subscribers. A Buffer body gets no
  // Content-Type header, so those frames carry only the `id:` line.
  return ngx.fetch(`http://127.0.0.1:8080${path}`, {
    method: method,
    body: path.indexOf("/publish/table/") !== -1 ? Buffer.from(body) : body,
    timeout: INTERNAL_PUBLISH_TIMEOUT_MS,
  });
}

// Presence- and table-channel messages carry no server time on the wire. The
// registry keeps meta.t for TTL, sweep and elision; this strips it (and meta.ts)
// from the copy that leaves, and drops an empty meta so first frames and
// auto-leaves send no "meta":{}.
function stripMetaTime(frame) {
  if (!frame || typeof frame !== "object" || !frame.meta || typeof frame.meta !== "object") return frame;
  if (!("t" in frame.meta) && !("ts" in frame.meta)) return frame;
  delete frame.meta.t;
  delete frame.meta.ts;
  if (Object.keys(frame.meta).length === 0) delete frame.meta;
  return frame;
}

function stripPresenceMetaTime(body) {
  if (typeof body !== "string") return body;
  try {
    const frame = JSON.parse(body);
    if (!frame || typeof frame !== "object" || !frame.meta || typeof frame.meta !== "object") return body;
    if (!("t" in frame.meta) && !("ts" in frame.meta)) return body;
    return JSON.stringify(stripMetaTime(frame));
  } catch (e) {
    return body;
  }
}

// Presence-channel frames leave without meta.i (the table replay-dedup id,
// unused on presence) and without meta.o when it is the default own-site origin
// (absence means "/"). meta.t/ts stay server-only as before. Works on the
// outgoing copy only: the registry keeps the full frame for TTL, sweep and
// elision. (slim.md)
function elideWireMetaFrame(frame) {
  if (!frame || typeof frame !== "object" || !frame.meta || typeof frame.meta !== "object") return frame;
  const meta = frame.meta;
  delete meta.i;
  delete meta.t;
  delete meta.ts;
  if (isDefaultOrigin(meta.o)) delete meta.o;
  if (Object.keys(meta).length === 0) delete frame.meta;
  return frame;
}

function elidePresenceWireMeta(body) {
  if (typeof body !== "string") return body;
  try {
    const frame = JSON.parse(body);
    if (!frame || typeof frame !== "object" || !frame.meta || typeof frame.meta !== "object") return body;
    const meta = frame.meta;
    if (!("i" in meta) && !("t" in meta) && !("ts" in meta) && !("o" in meta)) return body;
    return JSON.stringify(elideWireMetaFrame(frame));
  } catch (e) {
    return body;
  }
}

async function publish(r) {
  const reqText = r.requestText || "";
  const inBytes = requestBodyBytes(r, reqText);
  const family = publishFamily(r);
  const channel = publishChannel(r);
  // Pending departures are written only by the presence paths (a presence
  // leave, or presence_unsub when the socket closes), so a table publish can
  // never add one. Sweeping here would put keys() on the hot path of every
  // move and let a mass disconnect stall the next frame behind N auto-leaves.
  const isTable = isTableChannel(r);
  const isJson = reqText.length > 0 && reqText.trim().startsWith("{");
  if (!isJson) {
    if (!isTable) await flushExpiredLeaves(r);
    // Nothing is injected on this path, so the copy leaving is the inbound body.
    notePublishBytes(family, inBytes, inBytes, channelSubscribers(channel), 0);
    try {
      const res = await internalPublish( "/internal" + r.uri, r.method, reqText );
      const resText = await res.text();
      noteNetMetric("publish.hdr_out", estimateResponseHeaderBytes(r, res.status));
      r.return(res.status, resText);
    } catch (e) {
      ngx.log(ngx.WARN, `internal publish error: ${e && e.message ? e.message : e}`);
      noteNetMetric("publish.hdr_out", estimateResponseHeaderBytes(r, 504));
      r.return(504, "");
    }
    return;
  }
  // Legacy (canonical) and compact (P1) key forms are both accepted.
  const isPresence = !isTable && (reqText.includes('"m":"p"') || reqText.includes('"messageType":"presence"'));
  let incoming = null;
  if (!isTable) {
    try { incoming = JSON.parse(reqText); } catch (e) { incoming = null; }
  }
  // A leave means only "forget this user", so it needs nothing but a timestamp:
  // no geo lookup, UA/origin reduction, client version or message id (leave.md).
  const isPresenceLeave = isPresence && incoming && (incoming.t === "l" || incoming.type === "leave");
  incrementStat("publish_requests_total");
  if (isPresence) {
    incrementStat("presence_publish_total");
    if (isPresenceLeave) incrementStat("presence_leave_total");
  }
  if (isPresenceLeave) {
    const uid = presenceUserId(incoming);
    deferLeave(uid);
    noteNetMetrics([
      ["presence.in", inBytes],
      ["presence.msg.leave", 1],
      ["publish.hdr_out", estimateResponseHeaderBytes(r, 204)],
    ]);
    r.return(204, "");
    return;
  }
  const meta = isTable ? createIdMeta() : await buildMeta(r);
  if (!isTable) {
    // Read from the parsed top-level meta so options/custom payloads cannot
    // spoof it (payload.md §7.2), and no raw-body regex scan is needed.
    const clientMeta = incoming && incoming.meta;
    const clientVersion = clientMeta
      ? clientMeta.v || clientMeta.version
      : null;
    if (typeof clientVersion === "string" && clientVersion.length > 0) {
      meta.v = clientVersion;
    }
  }
  let body;
  if (isPresence && incoming && typeof incoming === "object") {
    incoming.meta = meta;
    body = JSON.stringify(incoming);
  } else {
    body = injectMetaString(reqText, meta);
  }
  // Legacy (canonical) and compact (P1) key forms are both counted.
  // Compact P2a values ("m":"p", "t":"l") and canonical words are both counted.
  const isLegacyHeartbeat = isPresence && incoming && (incoming.t === "h" || incoming.type === "heartbeat");
  const uid = isPresence && incoming ? presenceUserId(incoming) : null;
  const existingRaw =
    ngx.shared.presence_live && isPresence && !isLegacyHeartbeat && uid
      ? ngx.shared.presence_live.get(PRESENCE_KEY_PREFIX + uid)
      : undefined;
  // Base for the elided fanout: read the frame stored for this user before the
  // registry below overwrites it (tune.md). Null on the first frame of a session,
  // and never read when the switch is off.
  const previous =
    PRESENCE_ELIDE && existingRaw
      ? parsePresenceEntryFrame(decodePresenceEntry(existingRaw))
      : null;
  // A reconnecting user cancels their own deferred leave before the sweep.
  // Otherwise a presence frame arriving after the grace deadline can flush
  // that user's leave immediately before clearing it.
  if (isPresence) clearDeferredLeave(uid);
  if (!isTable) await flushExpiredLeaves(r);
  try {
    await updatePresenceRegistry(r, reqText, body, incoming);
    updateChallengeRegistry(r, incoming, body);
  } catch (e) {
    ngx.log(ngx.WARN, `presence registry error: ${e && e.message ? e.message : e}`);
  }
  if (isLegacyHeartbeat) {
    // Keep old clients' liveness in the registry without fanning every heartbeat
    // out to subscribers. New clients use /api/presence/heartbeat directly.
    noteNetMetrics([
      ["presence.in", inBytes],
      ["presence.msg.legacy_hb", 1],
      ["publish.hdr_out", estimateResponseHeaderBytes(r, 204)],
    ]);
    r.return(204, "");
    return;
  }
  // The frame that actually leaves: the full enriched body, or only the fields
  // that changed for this user. A frame carrying nothing but the timestamp is
  // dropped — the registry write above already refreshed liveness, and peers
  // already hold every field.
  let frameBody = body;
  if (PRESENCE_ELIDE && isPresence) {
    let next = incoming && typeof incoming === "object" ? incoming : null;
    if (!next) {
      try { next = JSON.parse(body); } catch (e) { next = null; }
    }
    // An unparseable body is forwarded whole rather than risked as a patch.
    // A first frame has no stored base to diff or clear against, so it is
    // forwarded whole minus the empty table/arena/options padding.
    const elided =
      next === null
        ? body
        : previous === null
          ? trimFirstPresenceFrame(next)
          : elidePresence(previous, next);
    if (elided === null) {
      noteNetMetrics([
        ["presence.in", inBytes],
        ["presence.msg.unchanged", 1],
        ["publish.hdr_out", estimateResponseHeaderBytes(r, 204)],
      ]);
      r.return(204, "");
      return;
    }
    frameBody = typeof elided === "string" ? elided : elided === incoming ? body : JSON.stringify(elided);
  }
  frameBody = isPresenceLobbyChannel(r) ? elidePresenceWireMeta(frameBody) : stripPresenceMetaTime(frameBody);
  // Counted only where the frame is actually forwarded: a suppressed legacy
  // heartbeat above returns before this, so it adds no channel egress (see
  // simplified.md). Counting before that check inflated presence.out.
  const subtype = family === "presence" ? presenceSubtype(incoming, isPresence) : null;
  notePublishBytes(family, inBytes, frameBody.length, channelSubscribers(channel), frameBody.length - inBytes, subtype);
  try {
    const res = await internalPublish("/internal" + r.uri, r.method, frameBody);
    // Publishers never read the body (NchanClient.publish checks response.ok
    // only), so return the status alone instead of echoing the enriched message
    // back — that echo was ~4-5 MB/day of dead response body (payload.md §7.7).
    noteNetMetric("publish.hdr_out", estimateResponseHeaderBytes(r, res.status));
    r.return(res.status, "");
  } catch (e) {
    ngx.log(ngx.WARN, `internal publish error: ${e && e.message ? e.message : e}`);
    noteNetMetric("publish.hdr_out", estimateResponseHeaderBytes(r, 504));
    r.return(504, "");
  }
}

// nginx forwards the subscriber's uid as the raw query argument
// (proxy_set_header X-User-Id $arg_uid in nchan.conf, which is not
// percent-decoded), while a join frame carries the id straight from JSON.
// Decode once so a disconnect leave addresses the key peers actually stored:
// an id like "제니-hrsd" arrives here as "%EC%A0%9C%EB%8B%88-hrsd" and a
// leave for that string never matches the joined user, leaving a ghost row.
// A value that is already raw (or has a stray %) is returned unchanged.
function subscriberUserId(r) {
  const raw = r.headersIn['X-User-Id'];
  if (!raw) return 'unknown';
  try {
    return decodeURIComponent(raw);
  } catch (e) {
    return raw;
  }
}

function presence_sub(r) {
  try {
    clearDeferredLeave(subscriberUserId(r));
    noteSubscriber("presence/lobby", 1);
    noteNetMetric("presence.subs", 1);
    const referrer = r.headersIn['X-Referrer'];
    if (referrer && referrer.length > 0) {
      const sanitized = referrer.replace(/\|/g, '');
      const decoded = decodeURIComponent(sanitized);
      const stripped = decoded.replace(/[?#].*$/, '').replace(/\|/g, '');
      const value = encodeURIComponent(stripped);
      const ip = getClientIp(r);
      const obfuscatedIp = obfuscateIp(ip);
      const cache = ngx.shared.ip_cache;
      const rrefKey = `rref:${obfuscatedIp}`;
      const existing = cache.get(rrefKey);
      if (existing) {
        const entries = existing.split(",");
        let found = false;
        for (let i = 0; i < entries.length; i++) {
          const pair = entries[i].split("|");
          if (pair[1] === value) {
            pair[0] = String(parseInt(pair[0]) + 1);
            entries[i] = pair.join("|");
            found = true;
            break;
          }
        }
        if (!found) entries.push(`1|${value}`);
        cache.set(rrefKey, entries.join(","), IP_CACHE_TTL_MS);
      } else cache.set(rrefKey, `1|${value}`, IP_CACHE_TTL_MS);
    }
    r.return(200);
  } catch (e) {
    r.error(`presence_sub error: ${e.message}`);
    r.return(500);
  }
}

// The caller supplies the meta. Presence leaves get the compact minimum ({t})
// and table leaves the canonical shape, since the table channel is out of
// scope (leave.md). Nothing reads a presence leave's origin, so it is not set.
async function publish_auto_leave(r, publishPath, payload, meta) {
  const enriched = Object.assign({}, payload, { meta: meta });
  // Internal leaves bypass publish() entirely (they go straight to the nchan
  // publisher), so they are counted here.
  const family = publishPath.indexOf("/publish/presence/") !== -1 ? "presence" : "table";
  const body = family === "presence" ? elidePresenceWireMeta(JSON.stringify(enriched)) : stripPresenceMetaTime(JSON.stringify(enriched));
  const channel = family === "presence" ? "presence/lobby" : publishPath.substring(publishPath.lastIndexOf("/") + 1);
  notePublishBytes(family, 0, body.length, channelSubscribers(channel), 0, "auto_leave");
  try {
    await internalPublish(publishPath, "POST", body);
  } catch (e) {
    ngx.log(ngx.WARN, `auto_leave publish error: ${e && e.message ? e.message : e}`);
  }
}

function table_sub(r) {
  try {
    const userId = subscriberUserId(r);
    const tableId = r.headersIn['X-Nchan-Channel-Id'];
    noteSubscriber(tableId, 1);
    noteNetMetric("table.subs", 1);
    if (r.args && r.args.spectator === '1') noteNetMetric("table.spectator_subs", 1);
    // A resume subscribe carries the id of the last message the client saw
    // (`last_event_id`, appended by src/nchanclient.ts on a replacement
    // connection only). This hook is the one place the server can tell a
    // reconnect from a fresh join, and it runs at connect time.
    if (r.args && r.args.last_event_id) noteNetMetric("table.reconnects", 1);
    // Remember the table for /api/tables/recent. A failed set (zone full) must
    // not fail the subscribe, so it is caught and ignored.
    // Spectators (active.html) are not players, so they are not listed.
    if (tableId && r.args.spectator !== '1') {
      try {
        const entry = readTableEntry(ngx.shared.tables_seen.get(tableId));
        const uids = entry.uids.filter((u) => u !== userId);
        if (userId !== 'unknown') uids.unshift(userId);
        ngx.shared.tables_seen.set(
          tableId,
          JSON.stringify({ ts: Date.now(), uids: uids.slice(0, TABLE_UIDS_LIMIT) })
        );
      } catch (e) {
        ngx.log(ngx.WARN, `tables_seen set failed: ${e.message}`);
      }
    }
    r.return(200);
  } catch (e) {
    r.error(`table_sub error: ${e.message}`);
    r.return(500);
  }
}

async function table_unsub(r) {
  try {
    const userId = subscriberUserId(r);
    const tableId = r.headersIn['X-Nchan-Channel-Id'];
    noteSubscriber(tableId, -1);
    noteNetMetric("table.unsubs", 1);
    if (userId !== 'unknown' && tableId) {
      const isSpectator = r.args.spectator === "1";
      await publish_auto_leave(r, `/internal/publish/table/${tableId}`, { type: "table:leave", senderId: userId, data: isSpectator ? { isSpectator: true } : {} }, { ts: Date.now(), origin: "internal", msgId: createMessageId() });
    }
    r.return(204);
  } catch (e) {
    r.error(`table_unsub error: ${e.message}`);
    r.return(500);
  }
}

async function presence_unsub(r) {
  try {
    const userId = subscriberUserId(r);
    noteSubscriber("presence/lobby", -1);
    noteNetMetric("presence.unsubs", 1);
    incrementStat("presence_unsubscribe_total");
    incrementStat("presence_unsubscribe_websocket_total");
    if (userId !== 'unknown') {
      deferLeave(userId);
    } else {
      r.log("[presence] disconnect leave skipped: no uid in unsubscribe request");
    }
    r.return(204);
  } catch (e) {
    r.error(`presence_unsub error: ${e.message}`);
    r.return(500);
  }
}

function parseNginxStatus(text) {
  const lines = text.split("\n");
  const active = parseInt(lines[0].split(":")[1].trim());
  const serverMetrics = lines[2].trim().split(/\s+/);
  const accepts = parseInt(serverMetrics[0]);
  const handled = parseInt(serverMetrics[1]);
  const requests = parseInt(serverMetrics[2]);
  const readingMetrics = lines[3].trim().split(/\s+/);
  return { active: active, accepts: accepts, handled: handled, requests: requests, reading: parseInt(readingMetrics[1]), writing: parseInt(readingMetrics[3]), waiting: parseInt(readingMetrics[5]) };
}

function parseNchanStatus(text) {
  const stats = {};
  text.split("\n").forEach((line) => {
    const parts = line.split(":");
    if (parts.length === 2) {
      const key = parts[0].trim().toLowerCase().replace(/\s+/g, "_");
      const value = parseInt(parts[1].trim());
      if (!isNaN(value)) stats[key] = value;
    }
  });
  return stats;
}

function getIpCache() {
  const cache = ngx.shared.ip_cache;
  const entries = {};
  (cache.keys() || []).forEach((k) => {
    if (k.startsWith("ref:") || k.startsWith("rref:")) return;
    const value = cache.get(k);
    if (typeof value !== "undefined") entries[k] = value;
  });
  return entries;
}

function getReferrerCache() {
  const cache = ngx.shared.ip_cache;
  const entries = {};
  (cache.keys() || []).forEach((k) => {
    if (!k.startsWith("rref:")) return;
    const value = cache.get(k);
    if (typeof value !== "undefined") entries[k] = value;
  });
  return entries;
}

// Referrer sites for /api/referrers. presence_sub stores `count|encodedUrl`
// pairs, comma-separated per obfuscated client IP, so one site's pages arrive
// as separate entries: the known high-volume sources roll up onto their site
// root, the rest are added up per URL.
//
// Our own deployments are self-navigation (a lobby -> game -> lobby hop never
// leaves them), so they are labelled with their path only - "/lobby.html",
// and "/" for the bare origin - and sorted ahead of the inbound sites, which
// is how dashboard.html also shows them. The per-page table still drops these
// hosts: there the question is where a visit came from, and a hop between our
// own pages is not an inbound source.
const REFERRER_ROLLUPS = [
  { prefix: "https://tailuge.github.io/", label: "https://tailuge.github.io/" },
  { prefix: "https://github.com/tailuge/billiards", label: "https://github.com/tailuge/billiards" },
  { prefix: "http://localhost/", label: "http://localhost/" },
];
const REFERRER_SELF_HOSTS = [
  "billiards.tailuge.workers.dev",
  "billiards-network.onrender.com",
];
// The table is a reading aid, not a full dump: the tail is one-off links.
const REFERRER_LIMIT = 50;

function decodeReferrer(value) {
  try {
    return decodeURIComponent(value);
  } catch (e) {
    return value;
  }
}

function referrerHost(ref) {
  const scheme = ref.indexOf("://");
  const rest = scheme === -1 ? ref : ref.substring(scheme + 3);
  const slash = rest.search(/[/?#]/);
  return (slash === -1 ? rest : rest.substring(0, slash)).toLowerCase();
}

// Path-only label for one of our own pages, "" for any other host. The bare
// origin (no path, or a path-less query) collapses to "/".
function selfReferrerPath(ref) {
  if (REFERRER_SELF_HOSTS.indexOf(referrerHost(ref)) === -1) return "";
  const scheme = ref.indexOf("://");
  const start = scheme === -1 ? 0 : scheme + 3;
  const slash = ref.indexOf("/", start);
  return slash === -1 ? "/" : ref.substring(slash);
}

function rollupReferrer(ref) {
  const selfPath = selfReferrerPath(ref);
  if (selfPath) return selfPath;
  const lower = ref.toLowerCase();
  // 127.* and localhost:* are the same machine, with or without a port or path.
  if (/^(https?:\/\/)?(127\.|localhost[:/])/.test(lower)) {
    return REFERRER_ROLLUPS[REFERRER_ROLLUPS.length - 1].label;
  }
  for (let i = 0; i < REFERRER_ROLLUPS.length; i++) {
    const rollup = REFERRER_ROLLUPS[i];
    // The bare origin (no trailing slash) is the same source as its root.
    if (lower.startsWith(rollup.prefix) || lower === rollup.prefix.replace(/\/$/, "")) {
      return rollup.label;
    }
  }
  return ref;
}

function aggregateReferrers(entries) {
  const counts = {};
  const keys = Object.keys(entries);
  for (let k = 0; k < keys.length; k++) {
    const parts = String(entries[keys[k]]).split(",");
    for (let i = 0; i < parts.length; i++) {
      const sep = parts[i].indexOf("|");
      if (sep < 0) continue;
      const count = parseInt(parts[i].substring(0, sep), 10);
      if (!(count > 0)) continue;
      const ref = rollupReferrer(decodeReferrer(parts[i].substring(sep + 1)));
      if (!ref) continue;
      counts[ref] = (counts[ref] || 0) + count;
    }
  }
  const list = [];
  const refs = Object.keys(counts);
  for (let i = 0; i < refs.length; i++) list.push({ ref: refs[i], count: counts[refs[i]] });
  // Our own pages carry a leading "/" (see rollupReferrer) and lead the table,
  // busiest first; then the inbound sites by count. Ties fall back to the URL
  // so an unchanged cache renders the same table.
  list.sort((a, b) => {
    const selfA = a.ref.charAt(0) === "/";
    const selfB = b.ref.charAt(0) === "/";
    if (selfA !== selfB) return selfA ? -1 : 1;
    if (b.count !== a.count) return b.count - a.count;
    if (a.ref === b.ref) return 0;
    return a.ref < b.ref ? -1 : 1;
  });
  return list.slice(0, REFERRER_LIMIT);
}

// Page-keyed referrer counts for usage.html. The page reports its own
// document.referrer (reportPageReferrer in src/client/utils.js), so this knows
// which page got the visit - something the site-level rollup above cannot,
// because the presence cache never records which page the visitor landed on.
// One JSON object per page keeps the entry count bounded by page count rather
// than traffic; the zone's 3d timeout is refreshed by each hit, like net_stats.
const PAGE_REFERRER_PREFIX = "p:";
// A spammy page must not grow its entry without limit: past this many distinct
// sources the extras are dropped, and the tail is one-off links anyway.
const PAGE_REFERRER_MAX_REFS = 100;
// The same 200-char cut presence_sub applies to a referrer URL.
const PAGE_REFERRER_MAX_REF_LEN = 200;
// Path only, no query or hash: /challenge/ is the key, not /challenge/?utm=...
const PAGE_REFERRER_PAGE_RE = /^\/[A-Za-z0-9._~\/-]{0,120}$/;

function pageReferrerStore() {
  return ngx.shared.referrer_pages;
}

function normalizePageReferrer(raw) {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return "";
  if (!/^https?:\/\//i.test(raw)) return "";
  // The referrer's query and fragment carry page-specific detail (search terms,
  // section anchors) that would split one source into thousands of rows, so
  // they are dropped the way nchanclient.ts already does for its `ref`.
  let ref = raw.replace(/[?#].*$/, "");
  if (ref.length > PAGE_REFERRER_MAX_REF_LEN) return "";
  // A bare origin counts as its root: https://x.com and https://x.com/ are the
  // same source.
  if (ref.indexOf("/", 8) === -1) ref += "/";
  const host = referrerHost(ref);
  if (host === "") return "";
  if (REFERRER_SELF_HOSTS.indexOf(host) !== -1) return "";
  return ref;
}

function readPageReferrers(dict, key) {
  const raw = dict.get(key);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    return {};
  }
}

// POST /api/referrer with {page, ref}. Best-effort: a stat must never affect the
// page that reported it, so bad input and a full zone still answer 204.
function referrer_hit(r) {
  if (r.method !== "POST") {
    const payload = JSON.stringify({ error: "Method Not Allowed" });
    r.headersOut["Content-Type"] = "application/json";
    noteApiOut(r, payload, 405);
    r.return(405, payload);
    return;
  }
  let body = null;
  try { body = JSON.parse(r.requestText || ""); } catch (e) { body = null; }
  const page = body && typeof body.page === "string" ? body.page : "";
  const ref = normalizePageReferrer(body && body.ref);
  if (PAGE_REFERRER_PAGE_RE.test(page) && ref) {
    try {
      const dict = pageReferrerStore();
      const key = PAGE_REFERRER_PREFIX + page;
      const counts = readPageReferrers(dict, key);
      if (typeof counts[ref] === "number") {
        counts[ref] += 1;
        dict.set(key, JSON.stringify(counts));
      } else if (Object.keys(counts).length < PAGE_REFERRER_MAX_REFS) {
        counts[ref] = 1;
        dict.set(key, JSON.stringify(counts));
      }
    } catch (e) {
      ngx.log(ngx.WARN, `referrer hit failed: ${e && e.message ? e.message : e}`);
    }
  }
  noteApiOut(r, "", 204);
  r.return(204, "");
}

// GET /api/referrers/pages: every page's sources, busiest page first. Totals are
// since process start (in-memory), so they are not a time series.
function page_referrers_api(r) {
  const pages = [];
  try {
    const dict = pageReferrerStore();
    const keys = dict ? dict.keys() || [] : [];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (key.indexOf(PAGE_REFERRER_PREFIX) !== 0) continue;
      const counts = readPageReferrers(dict, key);
      const refs = [];
      let total = 0;
      const names = Object.keys(counts);
      for (let j = 0; j < names.length; j++) {
        const count = counts[names[j]];
        if (!(count > 0)) continue;
        // Re-checked at read time so entries stored before a host was excluded
        // drop out of the table (and out of the total) without a restart.
        if (REFERRER_SELF_HOSTS.indexOf(referrerHost(names[j])) !== -1) continue;
        total += count;
        refs.push({ ref: names[j], count: count });
      }
      refs.sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        if (a.ref === b.ref) return 0;
        return a.ref < b.ref ? -1 : 1;
      });
      pages.push({
        page: key.substring(PAGE_REFERRER_PREFIX.length),
        total: total,
        refs: refs.slice(0, REFERRER_LIMIT),
      });
    }
  } catch (e) {
    ngx.log(ngx.WARN, `referrer pages read failed: ${e && e.message ? e.message : e}`);
  }
  pages.sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    if (a.page === b.page) return 0;
    return a.page < b.page ? -1 : 1;
  });
  const payload = JSON.stringify({ ts: Date.now(), pages: pages });
  noteApiOut(r, payload);
  r.headersOut["Content-Type"] = "application/json";
  r.headersOut["Cache-Control"] = "no-store";
  r.return(200, payload);
}

// Every live presence frame, sorted by display name. Entries carry their own
// 130 s TTL; the meta timestamp check here is the backstop for entries whose
// per-entry TTL could not be applied (the zone timeout is 10 minutes).
function getPresenceFrames() {
  const dict = ngx.shared.presence_live;
  const now = Date.now();
  const frames = [];
  const keys = dict.keys() || [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key.indexOf(PRESENCE_KEY_PREFIX) !== 0) continue;
    const userId = key.substring(PRESENCE_KEY_PREFIX.length);
    const grace = ngx.shared.leave_grace;
    const leavingAt = grace ? parseInt(grace.get(userId), 10) || 0 : 0;
    if (leavingAt && now - leavingAt >= LEAVE_GRACE_MS) continue;
    const raw = dict.get(key);
    if (!raw) continue;
    try {
      const entry = decodePresenceEntry(raw);
      if (!entry) continue;
      const frame = entry.parsed;
      const meta = frame && frame.meta ? frame.meta : {};
      const ts = typeof meta.t === "number" ? meta.t : (typeof meta.ts === "number" ? meta.ts : null);
      if (ts !== null && now - ts > PRESENCE_TTL_MS) continue;
      frames.push(frame);
    } catch (e) {
      ngx.log(ngx.WARN, `presence snapshot skipped ${key}: ${e.message}`);
    }
  }
  frames.sort((a, b) => {
    const an = String(a.n || a.userName || "");
    const bn = String(b.n || b.userName || "");
    return an < bn ? -1 : an > bn ? 1 : 0;
  });
  return frames;
}

// Ids currently present, derived from the presence registry instead of the
// retired online_users zone. A presence subscription on its own no longer
// registers a user: they appear once their join or heartbeat frame is published,
// and disappear when they leave or their frame expires.
function getOnlineUsers() {
  const users = [];
  const frames = getPresenceFrames();
  for (let i = 0; i < frames.length; i++) {
    const id = presenceUserId(frames[i]);
    if (id && users.indexOf(id) === -1) users.push(id);
  }
  return users;
}

// Process start, cached in the stats dict. /proc/1 is the nginx master, so its
// mtime is the container's start; Date.now() is a fallback that starts the
// window at the first request instead of failing.
//
// This entry must outlive the process: it is the only record of when the
// window starts. The system_stats zone sets no timeout (see nginx.conf) so it
// is never expired out from under an uptime of more than a day. If it is lost
// anyway, the fallbacks can report a later start than the real one, which is
// why net_history_api() also trusts the recorded minute buckets.
function getStartTimeMs() {
  const stats = ngx.shared.system_stats;
  let startTime = parseInt(stats.get("start_time"), 10);
  if (!(startTime > 0)) {
    let source = "proc1";
    try {
      const fs = require("fs");
      startTime = fs.statSync("/proc/1").mtime.getTime();
    } catch (e) {}
    if (!(startTime > 0)) {
      source = "now";
      startTime = Date.now();
    }
    stats.set("start_time", String(startTime));
    ngx.log(ngx.INFO, "start_time set source=" + source + " start=" + new Date(startTime).toISOString());
  }
  return startTime;
}

function getUptime() {
  try {
    const seconds = Math.max(0, Math.floor((Date.now() - getStartTimeMs()) / 1000));
    return { seconds: seconds, days: Math.floor(seconds / 86400), hours: Math.floor((seconds % 86400) / 3600), mins: Math.floor((seconds % 3600) / 60) };
  } catch (e) { return null; }
}

// Container stats for the dashboard, read straight from the kernel: cgroup
// files (v2, falling back to v1) and /proc/net/dev. Nothing is stored, so
// these counters reset with the container, like uptime and the nchan stats.
function readText(path) {
  try { return require("fs").readFileSync(path, "utf8"); } catch (e) { return null; }
}

function readFirst(paths) {
  for (let i = 0; i < paths.length; i++) {
    const text = readText(paths[i]);
    if (text !== null) return text;
  }
  return null;
}

function parseNumber(text) {
  if (text === null || text === undefined) return null;
  const value = parseInt(String(text).trim(), 10);
  return isNaN(value) ? null : value;
}

function parseKeyedNumbers(text) {
  const values = {};
  if (!text) return values;
  text.trim().split("\n").forEach((line) => {
    const parts = line.trim().split(/\s+/);
    if (parts.length > 1) values[parts[0]] = parseNumber(parts[1]);
  });
  return values;
}

// Eth0 and friends only: loopback would double every byte the server handles.
function getNetworkTotals() {
  const text = readText("/proc/net/dev");
  if (!text) return null;
  const totals = { rx_bytes: 0, tx_bytes: 0 };
  text.split("\n").forEach((line) => {
    const colon = line.indexOf(":");
    if (colon === -1) return;
    const name = line.substring(0, colon).trim();
    if (name === "" || name === "lo") return;
    const fields = line.substring(colon + 1).trim().split(/\s+/);
    totals.rx_bytes += parseNumber(fields[0]) || 0;
    totals.tx_bytes += parseNumber(fields[8]) || 0;
  });
  return totals;
}

// CFS bandwidth counters from cpu.stat. cgroup v2 names the wait total
// `throttled_usec`; cgroup v1 names it `throttled_time` in nanoseconds.
// `nr_throttled` counts periods where the quota ran out, not tasks, so
// `throttled_avg_ms` is the mean delay per throttled period.
function summariseCpuThrottling(cpuStat) {
  const periods = typeof cpuStat.nr_periods === "number" ? cpuStat.nr_periods : null;
  const throttled = typeof cpuStat.nr_throttled === "number" ? cpuStat.nr_throttled : null;
  let throttledUsec = typeof cpuStat.throttled_usec === "number" ? cpuStat.throttled_usec : null;
  if (throttledUsec === null && typeof cpuStat.throttled_time === "number") {
    throttledUsec = Math.round(cpuStat.throttled_time / 1000);
  }
  const throttledPct =
    periods !== null && periods > 0 && throttled !== null
      ? Math.round((throttled / periods) * 1000) / 10
      : null;
  const throttledAvgMs =
    throttled !== null && throttled > 0 && throttledUsec !== null
      ? Math.round((throttledUsec / 1000 / throttled) * 10) / 10
      : null;
  return {
    nr_periods: periods,
    nr_throttled: throttled,
    throttled_usec: throttledUsec,
    throttled_pct: throttledPct,
    throttled_avg_ms: throttledAvgMs,
  };
}

function getSystemStats(uptime) {
  const cpuStat = parseKeyedNumbers(
    readFirst(["/sys/fs/cgroup/cpu.stat", "/sys/fs/cgroup/cpu/cpu.stat"]),
  );

  let cpuUsageUsec = typeof cpuStat.usage_usec === "number" ? cpuStat.usage_usec : null;
  if (cpuUsageUsec === null) {
    // cgroup v1 reports nanoseconds.
    const v1Usage = parseNumber(readFirst(["/sys/fs/cgroup/cpuacct/cpuacct.usage"]));
    if (v1Usage !== null) cpuUsageUsec = Math.round(v1Usage / 1000);
  }

  let cpuLimitCores = null;
  let quotaUsec = null;
  let periodUsec = null;
  const cpuMax = readFirst(["/sys/fs/cgroup/cpu.max"]);
  if (cpuMax) {
    const parts = cpuMax.trim().split(/\s+/);
    const quota = parseNumber(parts[0]);
    const period = parseNumber(parts[1]) || 100000;
    if (quota !== null && period > 0) {
      cpuLimitCores = Math.round((quota / period) * 100) / 100;
      quotaUsec = quota;
      periodUsec = period;
    }
  } else {
    const quota = parseNumber(readFirst(["/sys/fs/cgroup/cpu/cpu.cfs_quota_us"]));
    const period = parseNumber(readFirst(["/sys/fs/cgroup/cpu/cpu.cfs_period_us"]));
    if (quota !== null && quota > 0 && period !== null && period > 0) {
      cpuLimitCores = Math.round((quota / period) * 100) / 100;
      quotaUsec = quota;
      periodUsec = period;
    }
  }

  let memoryLimit = parseNumber(readFirst(["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"]));
  // cgroup v1 reports "no limit" as a huge number rather than "max".
  if (memoryLimit !== null && memoryLimit > 1e12) memoryLimit = null;

  const uptimeSeconds = uptime && uptime.seconds ? uptime.seconds : 0;
  const cpuAvgPct = cpuUsageUsec !== null && uptimeSeconds > 0
    ? Math.round((cpuUsageUsec / (uptimeSeconds * 10000)) * 10) / 10
    : null;

  const throttling = summariseCpuThrottling(cpuStat);

  return {
    memory: {
      used_bytes: parseNumber(readFirst(["/sys/fs/cgroup/memory.current", "/sys/fs/cgroup/memory/memory.usage_in_bytes"])),
      limit_bytes: memoryLimit,
      peak_bytes: parseNumber(readFirst(["/sys/fs/cgroup/memory.peak", "/sys/fs/cgroup/memory/memory.max_usage_in_bytes"])),
    },
    cpu: {
      used_usec: cpuUsageUsec,
      avg_pct: cpuAvgPct,
      limit_cores: cpuLimitCores,
      quota_us: quotaUsec,
      period_us: periodUsec,
      nr_periods: throttling.nr_periods,
      nr_throttled: throttling.nr_throttled,
      throttled_usec: throttling.throttled_usec,
      throttled_pct: throttling.throttled_pct,
      throttled_avg_ms: throttling.throttled_avg_ms,
    },
    network: getNetworkTotals(),
  };
}

// The dashboard shows the tail of the error log, and this runs on the njs
// worker thread: reading the whole file would block it. Bounded windows are read
// from the end instead, starting at the last 16 KB and doubling backwards until
// the requested number of useful records is in hand. One fixed window is not
// enough: at info level most lines are keepalive and socket noise, so 16 KB of a
// busy log can filter down to a handful of real lines. LOG_TAIL_MAX_BYTES caps
// the work one /api/stats call may do on a log made almost entirely of noise.
const LOG_TAIL_BYTES = 16 * 1024;
const LOG_TAIL_MAX_BYTES = 512 * 1024;
const LOG_TAIL_LINES = 100;
// Logged routinely at info level by keepalive and socket churn; never useful.
const LOG_TAIL_NOISE = /closed keepalive connection|107: Socket not connected|\(32: Broken pipe\)/;

// Returns the last `maxLines` useful records of `path`, or [] when the file is
// missing or empty. A window that starts mid-file also starts mid-line, so the
// leading fragment (and any UTF-8 character split by the window edge) is
// discarded.
function readLogTail(path, maxLines) {
  const fs = require("fs");
  let fd;
  try {
    fd = fs.openSync(path, "r");
  } catch (e) {
    // A missing log (fresh container) is an empty tail, not a dashboard error.
    if (e && e.code === "ENOENT") return [];
    return ["Error reading " + path + ": " + e.message];
  }

  try {
    const size = fs.fstatSync(fd).size;
    if (size === 0) return [];

    let window = Math.min(size, LOG_TAIL_BYTES);
    for (;;) {
      const start = size - window;
      const buf = Buffer.alloc(window);
      const read = fs.readSync(fd, buf, 0, window, start);

      const lines = buf.toString("utf8", 0, read).split("\n");
      if (start > 0) lines.shift();
      if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();

      const useful = lines.filter((line) => !LOG_TAIL_NOISE.test(line));
      // Stop when there is enough to show, when the file start is reached, or
      // when the cap forbids reading further back.
      if (useful.length >= maxLines || start === 0 || window >= LOG_TAIL_MAX_BYTES) {
        return useful.slice(-maxLines);
      }
      window = Math.min(window * 2, LOG_TAIL_MAX_BYTES, size);
    }
  } catch (e) {
    return ["Error reading " + path + ": " + e.message];
  } finally {
    try { fs.closeSync(fd); } catch (e) {}
  }
}

function getNjsLogs() {
  return readLogTail("/var/log/nginx/njs_error.log", LOG_TAIL_LINES);
}

async function stats(r) {
  r.warn("Stats data");
  const nginxRes = await r.subrequest("/basic_status", { method: "GET" });
  const nginx = nginxRes.status === 200 ? parseNginxStatus(nginxRes.responseText) : null;
  const nchanRes = await r.subrequest("/nchan_stats", { method: "GET" });
  const nchan = nchanRes.status === 200 ? parseNchanStatus(nchanRes.responseText) : null;
  const uptime = getUptime();
  const data = {
    nginx: nginx,
    nchan: nchan,
    system: getSystemStats(uptime),
    system_stats: getStatsSnapshot(["publish_requests_total", "presence_publish_total", "presence_leave_total", "presence_unsubscribe_total", "presence_unsubscribe_websocket_total"]),
    ip_cache: getIpCache(),
    referrer_cache: getReferrerCache(),
    online_users: getOnlineUsers(),
    uptime: uptime,
    njs_logs: getNjsLogs(),
    net: netSummary(NET_READ_MINUTES),
    ts: new Date().toISOString(),
  };
  const payload = JSON.stringify(data);
  noteApiOut(r, payload);
  r.headersOut["Content-Type"] = "application/json";
  r.return(200, payload);
}

// Users-online history: [ts, count] samples oldest first, plus the live count so
// the chart can extend the last step to "now". Samples are sparse (one per
// minute in which the count changed, holding that minute's peak), so clients
// must plot them on a time axis rather than by index.
function presence_history_api(r) {
  const dict = ngx.shared.presence_history;
  const keys = dict.keys() || [];
  const samples = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key.indexOf(HISTORY_KEY_PREFIX) !== 0) continue;
    const count = parseInt(dict.get(key), 10);
    const ts = parseInt(key.substring(HISTORY_KEY_PREFIX.length), 10);
    if (!isNaN(count) && !isNaN(ts)) samples.push([ts, count]);
  }
  samples.sort((a, b) => a[0] - b[0]);
  const payload = JSON.stringify({ ts: Date.now(), current: presenceCount(), samples: samples });
  noteApiOut(r, payload);
  r.headersOut["Content-Type"] = "application/json";
  r.headersOut["Cache-Control"] = "no-store";
  r.return(200, payload);
}

// Referrer sites for usage.html. The dashboard reads the raw per-IP cache from
// /api/stats and aggregates in the browser; this does the same work once, on
// the server, so the page gets a short list instead of the whole cache. The
// entries live for the cache's 3d TTL and are overwritten in place, so there
// is no history behind them: totals, not another time series.
function referrer_api(r) {
  const payload = JSON.stringify({
    ts: Date.now(),
    window: IP_CACHE_TTL_MS,
    referrers: aggregateReferrers(getReferrerCache()),
  });
  noteApiOut(r, payload);
  r.headersOut["Content-Type"] = "application/json";
  r.headersOut["Cache-Control"] = "no-store";
  r.return(200, payload);
}

// Per-minute byte series for usage.html plus the per-route API breakdown. The
// window is everything this process has recorded: it starts at process start
// (`start`, epoch ms) rather than a rolling hour, and there is no sampler behind
// it. Dense arrays (one slot per minute, oldest first) start at `start`.
function net_history_api(r) {
  const nowMinute = Math.floor(Date.now() / 60000);
  const startTime = getStartTimeMs();
  let firstMinute = Math.floor(startTime / 60000);
  // The buckets outlive a lost `start_time` and are the proof of what was
  // measured, so a start time that was rewritten to "now" (see
  // getStartTimeMs) must not cut the window short: read from the oldest bucket
  // when that is earlier.
  const oldestBucket = firstNetBucketMinute();
  if (oldestBucket !== null && oldestBucket < firstMinute) firstMinute = oldestBucket;
  // A clock step backwards (or a start_time from a restarted master) must not
  // produce a negative window.
  if (!(firstMinute <= nowMinute)) firstMinute = nowMinute;
  const net = readNet(firstMinute, nowMinute);
  const netTotals = getNetworkTotals();
  const txBytes = netTotals && typeof netTotals.tx_bytes === "number" ? netTotals.tx_bytes : null;
  // Everything this process sent that it can attribute. `up.in` is the request
  // side of the Upstash calls, which leaves the container like any other egress;
  // `up.out` is Upstash's response, which arrives inbound, so it is deliberately
  // not here and could never explain a tx_bytes residual.
  const accountedBytes =
    (net.totals["api.out"] || 0) +
    (net.totals["api.hdr_out"] || 0) +
    (net.totals["publish.hdr_out"] || 0) +
    (net.totals["presence.out"] || 0) +
    (net.totals["table.out"] || 0) +
    (net.totals["other.out"] || 0) +
    (net.totals["up.in"] || 0);
  const payload = JSON.stringify({
    ts: Date.now(),
    resolution: 60,
    minutes: nowMinute - firstMinute + 1,
    start: firstMinute * 60000,
    uptime_start: startTime,
    tx_bytes: txBytes,
    accounted_bytes: accountedBytes,
    unaccounted_bytes: txBytes !== null ? txBytes - accountedBytes : null,
    series: net.series,
    totals: net.totals,
    routes: routeSummary(net.routes),
    subscribers: subscriberTotals(),
  });
  noteApiOut(r, payload);
  r.headersOut["Content-Type"] = "application/json";
  r.headersOut["Cache-Control"] = "no-store";
  r.return(200, payload);
}

// Recently subscribed tables for active.html: newest first, capped so the
// response stays small. Filled by table_sub. Each entry is a JSON string
// {ts, uids}; uids are the players who subscribed, most recent first.
const RECENT_TABLES_LIMIT = 50;
function readTableEntry(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.ts === 'number' && Array.isArray(parsed.uids)) return { ts: parsed.ts, uids: parsed.uids };
  } catch (e) {}
  return { ts: NaN, uids: [] };
}
function challenges_api(r) {
  const dict = ngx.shared.challenges_live;
  const grace = ngx.shared.leave_grace;
  const now = Date.now();
  const keys = dict.keys() || [];
  const challenges = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key.indexOf(CHALLENGE_KEY_PREFIX) !== 0) continue;
    const sep = key.indexOf("|");
    if (sep < 0) continue;
    const challenger = key.slice(CHALLENGE_KEY_PREFIX.length, sep);
    const leavingAt = grace ? parseInt(grace.get(challenger), 10) || 0 : 0;
    if (leavingAt && now - leavingAt >= LEAVE_GRACE_MS) continue;
    const since = challengeSince(dict.get(key));
    if (isNaN(since)) continue;
    challenges.push({ challenger: challenger, challengee: key.slice(sep + 1), since: since });
  }
  challenges.sort((a, b) => b.since - a.since);
  const payload = JSON.stringify({ ts: Date.now(), challenges: challenges });
  noteApiOut(r, payload);
  r.headersOut["Content-Type"] = "application/json";
  r.headersOut["Cache-Control"] = "no-store";
  r.return(200, payload);
}

function tables_api(r) {
  const dict = ngx.shared.tables_seen;
  const keys = dict.keys() || [];
  const tables = [];
  for (let i = 0; i < keys.length; i++) {
    const entry = readTableEntry(dict.get(keys[i]));
    if (!isNaN(entry.ts)) tables.push({ tableId: keys[i], lastSeen: entry.ts, uids: entry.uids });
  }
  tables.sort((a, b) => b.lastSeen - a.lastSeen);
  const payload = JSON.stringify({ ts: Date.now(), tables: tables.slice(0, RECENT_TABLES_LIMIT) });
  noteApiOut(r, payload);
  r.headersOut["Content-Type"] = "application/json";
  r.headersOut["Cache-Control"] = "no-store";
  r.return(200, payload);
}

// Legacy list endpoint: kept for external callers, but served from the presence
// registry now, so its contents match /api/online/presence.
async function online_users_api(r) {
  const users = getOnlineUsers();
  const payload = JSON.stringify(users);
  noteApiOut(r, payload);
  r.headersOut["Content-Type"] = "application/json";
  r.return(200, payload);
}

// Open offers addressed to `userId`, as published. The key ends with "|<challengee>".
function heldOffersFor(userId) {
  const dict = ngx.shared.challenges_live;
  const suffix = "|" + userId;
  const keys = dict.keys() || [];
  const offers = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key.indexOf(CHALLENGE_KEY_PREFIX) !== 0) continue;
    if (key.length <= suffix.length || key.slice(-suffix.length) !== suffix) continue;
    try {
      offers.push(elideWireMetaFrame(JSON.parse(dict.get(key))));
    } catch (e) {}
  }
  return offers;
}

// Snapshot projection (slim.md): `meta.i` is the table replay-dedup key, the
// top-level type (`t` compact, `type` canonical) only says whether the last frame
// was a join or a heartbeat, `meta.t` is server-side only (`presenceBodyTs()`
// feeds the leave sweep and elision diffs against the stored body), and a
// default `meta.o` is omitted because absence means "/". Nothing on the
// presence snapshot path reads any of them, so the served copy drops them. The
// empty table/arena clear (`""`) and empty options (`{}`) every publish carries
// are dropped too: every snapshot reader tests them for truthiness, so an absent
// key reads identically. Both key spellings are trimmed because the registry
// stores whatever the publisher sent. The copy is shallow-cloned rather than
// mutated: the registry parse is already a throwaway object, but the projection
// stays at the response boundary so the stored body (elision base, TTL timestamp,
// required keys, the `""` explicit-clear spelling) is untouched by construction.
// The trim key list is declared with the presence constants near the top of this
// file, above trimFirstPresenceFrame(), which shares it.
function presenceSnapshotFrame(frame) {
  if (!frame || typeof frame !== "object") return frame;
  const meta = frame.meta;
  const hasMeta = meta && typeof meta === "object";
  const dropType = "t" in frame || "type" in frame;
  let dropEmpty = false;
  for (let i = 0; i < PRESENCE_EMPTY_TRIM_KEYS.length; i++) {
    const key = PRESENCE_EMPTY_TRIM_KEYS[i];
    if (key in frame && presenceEmpty(frame[key])) {
      dropEmpty = true;
      break;
    }
  }
  if (!hasMeta && !dropType && !dropEmpty) return frame;
  const copy = Object.assign({}, frame);
  delete copy.t;
  delete copy.type;
  for (let i = 0; i < PRESENCE_EMPTY_TRIM_KEYS.length; i++) {
    const key = PRESENCE_EMPTY_TRIM_KEYS[i];
    if (key in copy && presenceEmpty(copy[key])) delete copy[key];
  }
  if (hasMeta) {
    const trimmed = Object.assign({}, meta);
    delete trimmed.i;
    delete trimmed.t;
    delete trimmed.ts;
    if (isDefaultOrigin(trimmed.o)) delete trimmed.o;
    if (Object.keys(trimmed).length > 0) {
      copy.meta = trimmed;
    } else {
      delete copy.meta;
    }
  }
  return copy;
}

function presenceNames(frames) {
  const names = [];
  for (let i = 0; i < frames.length; i++) {
    const id = presenceUserId(frames[i]);
    if (!id) continue;
    names.push(String(frames[i].n || frames[i].userName || ""));
    names.push(id);
  }
  return names;
}

// Same weak ETag scheme as api.njs and clubpoints.njs: an md5 of the body,
// truncated to eight hex characters. A 304 carries no body, so only an empty
// payload is counted for it. The tag moves whenever any visible user or held
// offer changes; heartbeats alone do not change the body, because the snapshot
// projection drops meta.t and meta.i.
function etagJsonText(r, payload) {
  const etag = 'W/"' + crypto.createHash('md5').update(payload).digest('hex').slice(0, 8) + '"';
  r.headersOut['ETag'] = etag;
  if (r.headersIn['if-none-match'] === etag) {
    noteApiOut(r, "", 304);
    return r.return(304);
  }
  r.headersOut["Content-Type"] = "application/json";
  noteApiOut(r, payload, 200);
  return r.return(200, payload);
}

// Phase 1 snapshot: every online user's full enriched presence frame, in one
// response (or a flat [name, id, ...] projection when ?s=1). With ?uid=<userId>
// it also carries that user's held offers when non-empty, so a target who
// (re)joins the lobby receives offers sent while they were away.
function online_presence_api(r) {
  const uid = r.args.uid;
  const challenges = uid ? heldOffersFor(uid) : [];
  const frames = getPresenceFrames();
  const body =
    r.args.s === "1"
      ? { names: presenceNames(frames) }
      : { users: frames.map(presenceSnapshotFrame) };
  if (challenges.length > 0) body.challenges = challenges;
  const payload = JSON.stringify(body);
  // Store the response, but revalidate it on every use. A max-age would let a
  // browser show a user who has already left; no-cache keeps the list current
  // and lets an unchanged body come back as a 304.
  r.headersOut["Cache-Control"] = "private, no-cache";
  return etagJsonText(r, payload);
}

// POST /api/presence/heartbeat refreshes the snapshot registry without sending
// a frame through Nchan. The client can migrate independently after deployment.
async function presence_heartbeat(r) {
  if (r.method !== "POST") {
    const denied = JSON.stringify({ error: "Method Not Allowed" });
    r.headersOut["Content-Type"] = "application/json";
    noteApiOut(r, denied, 405);
    r.return(405, denied);
    return;
  }
  let presence;
  try {
    presence = JSON.parse(r.requestText || "");
  } catch (e) {
    presence = null;
  }
  const userId = presenceUserId(presence);
  if (!userId || !isPresenceHeartbeat(presence)) {
    const payload = JSON.stringify({ error: "Invalid presence heartbeat" });
    r.headersOut["Content-Type"] = "application/json";
    noteApiOut(r, payload, 400);
    r.return(400, payload);
    return;
  }
  try {
    clearDeferredLeave(userId);
    await flushExpiredLeaves(r);
    const key = PRESENCE_KEY_PREFIX + userId;
    const previousRaw = ngx.shared.presence_live.get(key);
    const previous = parsePresenceEntryFrame(decodePresenceEntry(previousRaw));
    // Read the cached geo without rewriting the entry: a heartbeat changes
    // neither the hit counter nor the origin list (see geoForRequest).
    const meta = await buildMeta(r, { touch: false });
    presence.meta = meta;
    const body = JSON.stringify(presence);
    await updatePresenceRegistry({ uri: "/publish/presence/lobby" }, r.requestText, body, presence);
    // With the switch on, the same diff that suppresses unchanged heartbeats
    // also trims the ones that do change. With it off, the full frame goes out
    // whenever a meaningful field moved, exactly as before.
    const outgoing = PRESENCE_ELIDE
      ? previous
        ? elidePresence(previous, presence)
        : trimFirstPresenceFrame(presence)
      : !previous || presenceMeaningfullyChanged(previous, presence)
        ? presence
        : null;
    if (outgoing === null) {
      noteNetMetric("presence.msg.unchanged", 1);
    } else {
      const frame = elidePresenceWireMeta(outgoing === presence ? body : JSON.stringify(outgoing));
      notePublishBytes("presence", r.requestText.length, frame.length, channelSubscribers("presence/lobby"), frame.length - r.requestText.length, "change");
      await internalPublish("/internal/publish/presence/lobby", "POST", frame);
    }
  } catch (e) {
    ngx.log(ngx.WARN, `presence heartbeat registry error: ${e && e.message ? e.message : e}`);
    const payload = JSON.stringify({ error: "Presence refresh failed" });
    r.headersOut["Content-Type"] = "application/json";
    noteApiOut(r, payload, 500);
    r.return(500, payload);
    return;
  }
  r.headersOut["Cache-Control"] = "no-store";
  noteApiOut(r, "", 204);
  r.return(204, "");
}

function presenceMeaningfullyChanged(oldFrame, nextFrame) {
  const fields = [["userName", "n"], ["tableId", "T"], ["arenaId", "A"], ["ruleType", "r"], ["opponentId", "e"], ["seek", "s"], ["options", "o"]];
  for (let i = 0; i < fields.length; i++) {
    const name = fields[i][0];
    const compact = fields[i][1];
    const oldValue = typeof oldFrame[name] !== "undefined" ? oldFrame[name] : oldFrame[compact];
    const nextValue = typeof nextFrame[name] !== "undefined" ? nextFrame[name] : nextFrame[compact];
    if (JSON.stringify(oldValue) !== JSON.stringify(nextValue)) return true;
  }
  return false;
}

export default { publish, geoForRequest, presence_sub, presence_unsub, stats, online_users_api, online_presence_api, presence_history_api, presence_heartbeat, net_history_api, referrer_api, referrer_hit, page_referrers_api, challenges_api, tables_api, table_unsub, table_sub };
