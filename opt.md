1. Reduce KV Reads/Writes & Round-Trips

  • Throttle tidyFinishedArenas() (docker/api.njs:465, docker/api.njs:641, docker/api.njs:666):
  It runs on every GET /api/arena (polled every 30s) and GET /api/arena/results with no cooldown. Caching the earliest active
  endTime (or a short timestamp guard) in ngx.shared avoids hitting Upstash when no arena can have ended yet.
  • Pipeline readHiscores() and summaryTopPlayers() (docker/api.njs:241-248, docker/api.njs:316-328):
  readHiscores fires 4 separate kvSummary.redis calls and summaryTopPlayers fires 5 via Promise.all (10 HTTP round-trips total
  on a cold /api/summary). Use kvSummary.redisPipeline to collapse them into 1 round-trip.
  • Pipeline sequential KV writes in arena handlers:
      • tidyFinishedArenas() issues sequential DEL, ZADD, LPUSH, LTRIM, HDEL calls (docker/api.njs:531-559). Batch into
      redisPipeline.
      • arenaCreate, arenaJoin, and arenaLeave issue SET arena:<id> followed sequentially by HSET arena:active
      (docker/api.njs:735-736, docker/api.njs:762-763, docker/api.njs:776-777). Batch into redisPipeline.
  • Avoid redundant SET in loadArena() before overwrites (docker/api.njs:390-400):
  When transition(arena) changes status, loadArena writes SET keys.arena, and arenaJoin / arenaLeave immediately SET keys.arena
  again. Skip the intermediate write when called from mutating handlers.
  • Stop scanning full elo:<rule> hashes in summaryTopPlayers() (docker/api.njs:321):
  HGETALL elo:<rule> reads every player's full JSON blob just to pick the top 4 (limitElo). Maintaining a sorted set (or
  reading a pre-trimmed leaderboard) avoids O(players) KV egress and parsing as the player base grows.
  ──────
  2. Reduce CPU & Shared-Dict Overhead

  • Batch netBucket shared-dict writes (docker/upstash.njs:23-55, docker/api.njs:45-52, docker/matchresult.njs:56-62):
  noteUpstash calls netBucket 8–10 times per Upstash request, and noteApiOut / noteResponseBytes call it 3 times per API
  response. Each call does dict.get → JSON.parse → JSON.stringify → dict.set. Updating all metrics for a minute in a single
  get/parse/stringify/set cuts that CPU and dict contention by ~3–10x.
  All of the presence and Nchan-enrichment hot path lives in nchan_meta.js (imported by nginx.conf:217 and
  wired to /publish/*, /subscribe/*, and /api/presence/heartbeat in nchan.conf).
  Here are the highest-impact CPU bottlenecks on that hot path, ordered from biggest win to smallest:
  ──────
  ### 1. notePublishBytes / netBucket: 5× JSON parse/stringify per message

  Every forwarded publish calls notePublishBytes, which calls netBucket up to 5 times sequentially for the same
  n:<minute> key (family.in, family.out, family.out.<subtype>, family.msg.<subtype>, meta).
  Each netBucket call executes:
  dict.get(key) → JSON.parse(raw) → update 1 key → JSON.stringify(bucket) → dict.set(key, ...).
  • Streamline: Batch all metric increments for a given request into a single dict.get → single JSON.parse →
  update all 3–5 fields → single JSON.stringify → single dict.set. That removes ~80% of the JSON serialization
  work in byte accounting.
  ──────
  ### 2. Redundant JSON.parse / JSON.stringify and double-encoded storage on presence frames

  In both publish and presence_heartbeat, a single presence frame is parsed and stringified repeatedly:
  1. publish parses reqText (L985), then presencePreviousBody reads presence_live and calls JSON.parse twice
  (outer {f, b} wrapper + inner b string).
  2. updatePresenceRegistry calls JSON.parse(reqText) again (L494), reads presence_live again (L506), runs
  JSON.parse in presenceStoredFirstSeen and presenceBodyTs, and then calls JSON.stringify({ f: firstSeen, b:
  body }) (L511)—which escapes every quote in body.
  3. publish then runs JSON.parse(body) (L1045) right after injectMetaString(reqText, meta), runs elidePresence,
  and calls JSON.stringify(elided) (L1054).
  4. presence_heartbeat repeats the same pattern: it reads and double-parses presence_live, calls
  updatePresenceRegistry (which re-reads and re-parses reqText and presence_live), and re-parses body.
  • Streamline:
      • Store presence_live entries as ${firstSeen}|${body} instead of JSON.stringify({ f: firstSeen, b: body
      }). A timestamp integer never contains |, so presenceStoredFirstSeen becomes parseInt(raw, 10) (no JSON.
      parse), and b is sliced from raw.indexOf("|") + 1 with zero quote-escaping overhead.
      • Read presence_live once per request and pass incoming + firstSeen into updatePresenceRegistry instead
      of re-reading the dict and re-parsing reqText.
      • When incoming is already parsed for presence, assign incoming.meta = meta and JSON.stringify(incoming)
      directly rather than running injectMetaString followed by JSON.parse(body).
  ──────
  ### 3. sameFrameValue calls JSON.stringify for every primitive field
  During elidePresence, every field and every meta property is compared via sameFrameValue(a, b), which
  unconditionally runs JSON.stringify(a) === JSON.stringify(b).

  • Streamline: Fast-path primitives before JSON.stringify:
  if (a === b) return true; and if (typeof a !== "object" || typeof b !== "object" || a === null || b === null)
  return false;. Only nested objects/arrays (like options/o) need JSON.stringify.
  ──────
  ### 4. Table channel traffic in publish still runs JSON.parse(reqText)

  incoming = JSON.parse(reqText) (L985) executes before checking isTableChannel(r) (L989). For table gameplay
  frames, incoming is never used (meta only needs createIdMeta(), presenceSubtype is only called when family
  === "presence", and updatePresenceRegistry / updateChallengeRegistry return immediately).

  • Streamline: Only parse reqText when isPresence is true (or !isTable). Table frames then avoid JSON.parse
  completely.
  ──────
  ### 5. geoForRequest parses UA and rewrites ip_cache on every cache hit

  On every join, heartbeat, and challenge publish, geoForRequest(r):

  • Runs parseUA(ua) (~15 regexes) and obfuscateIp(ip) even when ip_cache already has an entry.
  • On every cache hit, splits the pipe-delimited string, splits origins, runs classifyForCache, formats a new
  string, and calls cache.set(...) just to bump count + 1 and refresh the 3-day TTL.
  • Note that buildMeta only uses { country, city }.
  • Streamline: On a cache hit, extract country and city (first two | fields) and skip parseUA + cache.set on
  heartbeats (or whenever obfuscatedOrigin is already recorded), only updating count/TTL on join or cold hits.
  ──────
  ### 6. presenceCount / recordPresenceCount scans all presence_live keys on every heartbeat

  updatePresenceRegistry calls recordPresenceCount() on every join, leave, and heartbeat. That allocates
  ngx.shared.presence_live.keys(), iterates all u:* and l:* keys, and runs new
  Date().toISOString().split("T")[0] inside trackDailyPeak.

  • Streamline: Since presence_history is bucketed by minute, skip recordPresenceCount() on unchanged
  heartbeats (or throttle it to once every few seconds per worker), and cache the YYYY-MM-DD day string in
  worker memory until UTC midnight instead of formatting an ISO date string on every publish.
  ──────
  ### 7. Minor wins

  • incrementStat: Uses parseInt(stats.get(key)) + stats.set(key, String(...)). Using ngx.shared.system_stats.
  incr(key, 1, 0) (like createMessageId does) avoids JS string/int conversions and makes the counter atomic
  across workers.
  • Repeated URI checks in publish: isPresenceLobbyChannel(r) and isTableChannel(r) are re-evaluated across
  publishFamily, publishChannel, publish, updatePresenceRegistry, and updateChallengeRegistry. Computing them
  once in publish avoids redundant prefix checks.


