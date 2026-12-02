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
