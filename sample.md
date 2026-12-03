# Live traffic sample — 2026-12-03

Raw record of the counters served by `https://billiards-network.onrender.com` at capture time,
covering the current process uptime only. Everything below is copied from the API responses as
returned: no aggregation, conversion, rounding or unit changes. Historical series were left out
(see *Not included* at the end).

## Capture

| item | value |
| --- | --- |
| server | `https://billiards-network.onrender.com` |
| captured at | `2026-12-03T06:41:08.009Z` (`/api/net/history` `.ts` = 1796280068009) |
| `/api/stats` `.ts` | `2026-12-03T06:41:08.716Z` |
| fetch method | `curl --compressed` (gzip) |
| `/api/net/history` window | 634 minutes, resolution 60 min |

### Endpoint payload sizes at capture

| endpoint | HTTP | decompressed bytes | gzip bytes on the wire |
| --- | --- | --- | --- |
| `/api/usage` | 200 | 94479 | 11583 |
| `/api/net/history` | 200 | 72086 | 23713 |
| `/api/summary` | 200 | 6243 | 1494 |
| `/api/online/presence` | 200 | 3449 | 1002 |
| `/api/presence/history` | 200 | 10140 | 1815 |
| `/api/stats` | 200 | 42572 | 8128 |
| `/nchan_stats` | 200 | 444 | 444 |

## Outbound bandwidth by hour (Render's own metering, `renderstat.png`)

These are Render.com's measured outbound-bandwidth numbers, not our process counters. **This
is the number that counts against the 5 GB/month egress target** — the `net_history`/`api` byte
totals above are internal instrumentation and will not match it.

Values in MB, read off the chart image (the chart notes "This graph's resolution is fixed at one
data point per hour"). Lines are named by colour because the screenshot's legend is not legible;
times are the chart's x-axis labels, not converted to UTC.

| time | green | yellow | purple |
| --- | ---: | ---: | ---: |
| 7pm | 0.4 | 0.9 | 0.3 |
| 8pm | 0.1 | 0.4 | 0.1 |
| 9pm | 0.1 | 0.1 | 0.1 |
| 10pm | 0.4 | 0.1 | 0.1 |
| 11pm | 1.2 | 0.9 | 0.4 |
| 12am | 1.8 | 1.5 | 0.5 |
| 1am | 2.7 | 2.6 | 0.7 |
| 2am | 3.6 | 3.0 | 1.0 |
| 3am | 3.9 | 2.8 | 0.7 |
| 4am | 3.4 | 2.0 | 0.5 |
| 5am | 3.2 | 2.2 | 0.7 |
| 6am | 3.2 | 2.2 | 0.8 |

Month to date in the same screenshot: **222 MB of the 5 GB/month allowance (a bit over 4%)**,
split as HTTP responses 83 MB, websocket responses 96 MB, service-initiated 41 MB,
service-initiated private link 0 MB.

## Uptime and counters

| item | value |
| --- | --- |
| `uptime.seconds` | 37950 |
| `uptime.days` / `hours` / `mins` | 0 / 10 / 32 |
| `net_history.uptime_start` | 1796242118467 (`2026-12-02T20:08:38.467Z`) |
| `net_history.start` | 1796242080000 (`2026-12-02T20:08:00.000Z`) |
| `net_history.minutes` | 634 |
| `net_history.tx_bytes` | 82130452 |
| `net_history.accounted_bytes` | 48967799 |
| `net_history.unaccounted_bytes` | 33162653 |
| `nginx.accepts` / `handled` / `requests` | 18440 / 18440 / 47886 |
| `nginx.active` / `reading` / `writing` / `waiting` | 34 / 0 / 33 / 1 |
| `system.network.rx_bytes` | 110441078 |
| `system.network.tx_bytes` | 82164529 |

## Network totals since process start (`/api/net/history` → `totals`)

| field | value |
| --- | --- |
| `geo.calls` | 257 |
| `geo.out` | 13903 |
| `up.calls` | 4590 |
| `up.in` | 563128 |
| `up.out` | 20607481 |
| `up.ms` | 200581 |
| `up.peak.calls` | 18 |
| `up.peak.in` | 1134 |
| `up.peak.out` | 222 |
| `up.peak.ms` | 554 |
| `presence.in` | 779450 |
| `presence.out` | 27403079 |
| `meta` | 313054 |
| `presence.out.change` | 2523464 |
| `presence.msg.change` | 816 |
| `api.hdr_out` | 3139604 |
| `api.in` | 650786 |
| `presence.out.leave` | 3368554 |
| `presence.msg.leave` | 1959 |
| `publish.hdr_out` | 3007888 |
| `up.usage.calls` | 3023 |
| `up.usage.in` | 173749 |
| `up.usage.out` | 546381 |
| `up.usage.ms` | 95845 |
| `presence.subs` | 3029 |
| `up.arena.calls` | 628 |
| `up.arena.in` | 54992 |
| `up.arena.out` | 471687 |
| `up.arena.ms` | 28255 |
| `api.out` | 13227850 |
| `presence.out.join` | 18941944 |
| `presence.msg.join` | 4737 |
| `up.summary.calls` | 715 |
| `up.summary.in` | 27129 |
| `up.summary.out` | 18596848 |
| `up.summary.ms` | 62471 |
| `up.match.calls` | 201 |
| `up.match.in` | 305863 |
| `up.match.out` | 939888 |
| `up.match.ms` | 11871 |
| `presence.msg.unchanged` | 4448 |
| `presence.msg.legacy_hb` | 746 |
| `presence.out.other` | 4480 |
| `presence.msg.other` | 4 |
| `presence.unsubs` | 2953 |
| `presence.out.auto_leave` | 2078379 |
| `presence.msg.auto_leave` | 1062 |
| `presence.out.challenge` | 486258 |
| `presence.msg.challenge` | 93 |
| `presence.msg.dup_leave` | 271 |
| `table.subs` | 39 |
| `table.in` | 745290 |
| `table.out` | 1626250 |
| `table.unsubs` | 39 |
| `table.out.auto_leave` | 6437 |
| `table.msg.auto_leave` | 39 |
| `table.spectator_subs` | 12 |

## Routes since process start (`/api/net/history` → `routes`)

| route | calls | bytes |
| --- | --- | --- |
| `presence` | 3811 | 9175011 |
| `summary` | 206 | 1242789 |
| `stats` | 25 | 603557 |
| `usage` | 3024 | 592497 |
| `net-history` | 16 | 566974 |
| `hiscores` | 205 | 531668 |
| `arena` | 529 | 415707 |
| `presence-history` | 13 | 45891 |
| `match-results` | 117 | 40633 |
| `referrers` | 326 | 12612 |
| `tables` | 1 | 481 |
| `presence-beat` | 4974 | 30 |

## Subscribers at capture (`/api/net/history` → `subscribers`)

| field | value |
| --- | --- |
| `presence` | 48 |
| `tables` | 0 |
| `table_channels` | 0 |

## Nginx / Nchan at capture (`/api/stats`)

| field | value |
| --- | --- |
| `nginx.active` | 34 |
| `nginx.accepts` | 18440 |
| `nginx.handled` | 18440 |
| `nginx.requests` | 47886 |
| `nginx.reading` | 0 |
| `nginx.writing` | 33 |
| `nginx.waiting` | 1 |
| `nchan.total_published_messages` | 13616 |
| `nchan.stored_messages` | 4940 |
| `nchan.shared_memory_used` | 2612 |
| `nchan.shared_memory_limit` | 32768 |
| `nchan.channels` | 14 |
| `nchan.subscribers` | 32 |
| `nchan.redis_pending_commands` | 0 |
| `nchan.redis_connected_servers` | 0 |
| `nchan.redis_unhealthy_upstreams` | 0 |
| `nchan.total_redis_commands_sent` | 0 |
| `nchan.total_interprocess_alerts_received` | 76605 |
| `nchan.interprocess_alerts_in_transit` | 0 |
| `nchan.interprocess_queued_alerts` | 0 |
| `nchan.total_interprocess_send_delay` | 0 |
| `nchan.total_interprocess_receive_delay` | 0 |
| `nchan.nchan_version` | 1 |

## System at capture (`/api/stats` → `system`)

| field | value |
| --- | --- |
| `system.memory.used_bytes` | 23261184 |
| `system.memory.limit_bytes` | 536870912 |
| `system.memory.peak_bytes` | 31580160 |
| `system.cpu.used_usec` | 59199801 |
| `system.cpu.avg_pct` | 0.2 |
| `system.cpu.limit_cores` | 0.15 |
| `system.cpu.quota_us` | 15000 |
| `system.cpu.period_us` | 100000 |
| `system.cpu.nr_periods` | 48019 |
| `system.cpu.nr_throttled` | 322 |
| `system.cpu.throttled_usec` | 20849392 |
| `system.cpu.throttled_pct` | 0.7 |
| `system.cpu.throttled_avg_ms` | 64.7 |
| `system.network.rx_bytes` | 110441078 |
| `system.network.tx_bytes` | 82164529 |

## Process counters at capture (`/api/stats` → `system_stats`)

| field | value |
| --- | --- |
| `publish_requests_total` | 13005 |
| `presence_publish_total` | 7266 |
| `presence_leave_total` | 2232 |
| `presence_unsubscribe_total` | 2993 |
| `presence_unsubscribe_websocket_total` | 2993 |

## Snapshot sizes at capture

| item | value |
| --- | --- |
| `stats.online_users` | 19 ids |
| `/api/online/presence` `.ttl` | 130000 |
| `/api/summary` `recentMatches` | 32 entries |
| `/api/net/history` `series` keys | 37 (arrays of 634) |
| `/api/usage` series keys | 19 date series |
| `/api/stats` `ip_cache` / `referrer_cache` | 255 / 191 entries |

## Not included

- `/api/net/history` → `series`: the 634-point per-minute series behind the totals.
- `/api/usage` → the per-date usage series (`lobbyUsage`, `gameUsage`, …).
- `/api/presence/history` → sampled presence series.
- `/api/online/presence` → the 19 per-user presence records.
- `/api/summary` → `hiscores`, `topPlayers`, `recentMatches`.
- `/api/stats` → `net`: rolling 60-minute window (`window_minutes` 60, its `totals`, `routes`, `subscribers`).
- `/api/stats` → `ip_cache` (255 entries), `referrer_cache` (191 entries), `njs_logs` (19 lines).

## Options to stay within Render 5 GB/month budget (up to 40 concurrent)

Baseline from this 10h 32m capture (`19` online users, `32` Nchan subscribers): `system.network.tx_bytes` = **82.2 MB** (~7.8 MB/h), and Render MTD egress = **222 MB** (`96 MB` WebSocket, `83 MB` HTTP, `41 MB` service-initiated). Because presence fan-out scales roughly **O(N²)** (each join/leave broadcasts to all `N` subscribers) while HTTP reads scale **O(N)**, doubling to 40 concurrent users pushes WebSocket + HTTP egress toward/past the 5 GB/month cap unless churn and repeat payloads are trimmed.

### 1. Minimise join/leave cycles (biggest WebSocket + HTTP win)

In this capture, `presence.out` is **27.4 MB** (`18.9 MB` from `4,737` joins, `5.45 MB` from `3,021` leaves/auto-leaves) and `presence.subs` / `presence.unsubs` hit **3,029 / 2,953** in 10.5 hours — driven by mobile tab backgrounding, brief socket drops, and lobby↔game page navigations.

- **Add a 5-second server-only grace window before broadcasting `leave` / `auto_leave` (`docker/nchan_meta.js`, `docker/nchan.conf`)**:
  Render runs a persistent Nginx/NJS container (not a serverless function that sleeps), so the event loop is always live. When a user navigates between lobby pages and a game, the browser fires `pagehide` (explicit `leave` via `publish`) + closes the WebSocket (`presence_unsub`), then opens a new WebSocket (`presence_sub`) and sends `join` within ~0.5–3s. Today `presence_unsub` immediately deletes `presence_live` and broadcasts `auto_leave`, so the reconnect cannot hit `elidePresence` and broadcasts a full `join` to all `N` subscribers. Two server-only ways to absorb these quick on/off/on pulses:
  - **Option A — 5s `setTimeout` inside `presence_unsub`**: `/internal/presence/unsub` already sets `proxy_ignore_client_abort on;` (`nchan.conf:184`, default `proxy_read_timeout` is `60s`). On disconnect, record `pending_leave:<uid> = Date.now()` in a shared dict and `await new Promise(r => setTimeout(r, 5000))` *before* calling `r.return(204)` (NJS ties timers to the request lifecycle, so it must await before returning). After 5s, if `presence_sub` or a `join`/`heartbeat` cleared `pending_leave:<uid>`, do nothing — `presence_live` still holds `previous`, so the new page's `join` goes through `elidePresence` (0 bytes if unchanged, or a small `change` frame if `tableId`/`arenaId` changed). Otherwise delete `presence_live` and publish `auto_leave`. Holds 1 internal connection slot per disconnecting user for 5s (`worker_connections 1024`, negligible at 40 concurrent).
  - **Option B — Lazy "next event" sweep (recommended, no `setTimeout`, zero held connections)**:
    - **Why it fits better than `setTimeout`**: Zero held Nginx connections, no `proxy_read_timeout` / worker-reload edge cases, and zero per-timer overhead. At 40 concurrent users, `presence_heartbeat` (`120s` per user ≈ 1 every 3s) plus `publish()` and `presence_sub()` drive the sweep every few seconds; during quiet hours, if the last user leaves, no subscribers are left anyway.
    - **Why both `presence_unsub` and explicit `leave` (`pagehide`) must be deferred**: Lobby↔game navigation fires `pagehide` (explicit `leave` via `publish()`) followed by WebSocket close (`presence_unsub`). In this capture, explicit `leave` accounts for more volume than `auto_leave` (`1,959` msgs / `3.37 MB` vs `1,062` msgs / `2.08 MB`). Leaving `pagehide` immediate would delete `presence_live` and fan out `leave` before `presence_unsub` runs, breaking `elidePresence` on the subsequent `join` and leaving most navigation churn unabsorbed. A 5s delay on deliberate tab closes is acceptable for a game lobby.
    - **State (`docker/nginx.conf`)**: Add a `32K` shared dict `js_shared_dict_zone zone=leave_grace:32K type=string timeout=5m;` storing `<uid> -> <leavingAtMs>`. Keeping `leave_grace` separate from `presence_live` avoids altering `presence_live`'s `"<firstSeen>|<body>"` encoding and leaves `previous` intact for `elidePresence` without extra JSON parsing.
    - **Defer leave on `presence_unsub` and explicit `leave` (`docker/nchan_meta.js`)**:
      - In `presence_unsub(r)`: keep subscriber/metric accounting, but instead of deleting `presence_live` and calling `publish_leave()`, write `leave_grace.set(uid, String(Date.now()))` (only if not already set, so the 5s clock starts at the first signal) and return `204` immediately.
      - In `publish(r)` for `isPresenceLeave` (`pagehide` explicit `leave`): do the same — record `leave_grace.set(uid, String(Date.now()))` and return `204` without deleting `presence_live` or publishing to Nchan.
    - **Cancel on reconnect (`presence_sub`, non-leave `publish`, `presence_heartbeat`)**: Clear a fresh pending leave as soon as `uid` re-subscribes or sends a `join`/`heartbeat`. Keep an already-expired marker until the next publish/heartbeat sweep, so an expired leave goes out before a rejoin starts a new presence session. Inside the grace window, `presence_live` is preserved, so `elidePresence` sees `previous` and either suppresses the frame (`unchanged`, 0 bytes) or emits a small `change` frame (`tableId` / `arenaId` diff).
    - **Sweep (`flushExpiredLeaves(r)`) on `publish()` and `presence_heartbeat()`**:
      - Fast path: `leave_grace.keys()` is empty most of the time (O(1) no-op).
      - For any `uid` with `now - leavingAt >= 5000`: delete from `leave_grace` and `presence_live`, guard against a 2-worker race with `leaveAlreadyPublished(uid)` (already in `nchan_meta.js`), and call `publish_auto_leave(...)`.
      - In `online_presence_api(r)` and `challenges_api(r)` (read-only): hide users and held offers whose `leave_grace` timestamp is `>= 5000ms` old during quiet periods.
    - **Accepted tradeoffs & assumptions**:
      - *Quiet-period broadcast delay*: When traffic is idle, connected WebSocket clients will not receive an expired `auto_leave` until the next `publish()` or `presence_heartbeat()` triggers `flushExpiredLeaves(r)`. This is accepted; `/api/online/presence` and `/api/challenges` filtering keep those snapshots accurate after 5s, and `refreshSnapshot()` on join/resume heals stale peer lists.
      - *Single connection per user*: Inherits the existing Phase 1 assumption in `presence_unsub` (`docker/nchan_meta.js`) — no per-user socket counting is performed. If multiple tabs share a `userId`, closing one tab starts the 5s grace window; a heartbeat or `publish()` from another tab cancels it, otherwise the surviving tab re-registers on its next heartbeat.
  - **Impact**: `join` (`18.94 MB`) + `leave` (`3.37 MB`) + `auto_leave` (`2.08 MB`) account for **24.39 MB of 27.40 MB (89%)** of `presence.out` in this capture.
- **Use `heartbeat` instead of `join` on tab resume (`src/messagingclient.ts` / `src/lobby.ts`)**: `resumeSession()` calls `l.syncPresence()` with no args, which defaults to `type: 'join'` on `/publish/presence/lobby` and always calls `l.refreshSnapshot()` (`GET /api/online/presence`, `3,811` calls / `9.18 MB` in sample). Sending `{ type: 'heartbeat' }` (hits `/api/presence/heartbeat`, suppressed when unchanged) and only fetching `/api/online/presence` when the WebSocket actually reconnected cuts both HTTP snapshot calls and join fan-out while keeping presence rates identical.

### 2. `/api/summary` caching & ETags (HTTP + Upstash win)

`summary` had `206` calls (`1.24 MB` uncompressed, ~`1,494 B` gzipped/call) and triggered `715` Upstash calls (`up.summary.out` = **18.6 MB**).

- **Add `ETag` + `If-None-Match` (`304 Not Modified`) in `summary()` (`docker/api.njs`)**: Hash or version the cached summary string in `summary_cache` and return `304` (0-byte body) when `If-None-Match` matches.
- **Increase `summary_cache` and `Cache-Control` TTLs (`docker/nginx.conf`, `docker/api.njs`)**: `summary_cache` defaults to `30s` (`nginx.conf:216`) and `summary()` sets `Cache-Control: public, max-age=60, s-maxage=60`. Raising `summary_cache` TTL to e.g. `300s`–`900s` (invalidated on match-result/hiscore writes, like `match_results_cache`) and `Cache-Control` to `public, max-age=300, s-maxage=300, stale-while-revalidate=600` avoids both repeat Render HTTP responses and Upstash reads.

### 3. `/api/online/presence` ETags & static caching

- **Add `ETag` + `If-None-Match` to `online_presence_api()` (`docker/nchan_meta.js`)**: `/api/online/presence` is the top HTTP route (`3,811` calls, `9.18 MB` uncompressed) and currently sends `Cache-Control: no-store` with no `ETag`. A lightweight monotonic `presence_ver` counter in `ngx.shared` (bumped on `updatePresenceRegistry`, `presence_unsub`, and `updateChallengeRegistry`) allows `304 Not Modified` whenever neither the online list nor held challenges changed.
- **Enable caching & full `gzip_types` for static files (`docker/nchan.conf`, `docker/nginx.conf`)**: `location /` (`nchan.conf:352`) sets `expires -1;` (`no-cache`) on all static files, and `gzip_types` (`nginx.conf:126`) omits `text/css` and `image/svg+xml`. Adding those MIME types and replacing `expires -1` with `expires 5m` (or long cache on hashed assets) eliminates redundant static re-downloads.

### 4. WebSocket & payload micro-optimisations (`docker/`)

- **Raise `nchan_websocket_ping_interval` (`docker/nchan.conf`)**: Currently `20s` on table, presence, and arena subscribers. Increasing to `45s`–`55s` (still under Render's proxy idle timeout) halves WebSocket ping frame overhead at 40+ concurrent connections with no UX impact.
- **Keep diagnostic `meta` fields out of broadcast presence frames (`docker/nchan_meta.js`)**: Every non-elided presence frame fans out to all `N` subscribers. Keeping only the minimal timestamp (`t`) on broadcast frames while storing `ua`/`origin`/`geo` in `presence_live` (served to the dashboard via `/api/online/presence`) shrinks every `join` and `change` broadcast by `N×`.

## Detailed implementation plan (Lazy 5s Grace Sweep)

Server-only change in `docker/nginx.conf` and `docker/nchan_meta.js` (no client or `src/` changes required).

**Scope & design invariants**:
- **Both `presence_unsub` and explicit `leave` (`isPresenceLeave`) are deferred** into `leave_grace`, because `pagehide` navigations emit both signals (`presence.msg.leave` = `1,959` vs `presence.msg.auto_leave` = `1,062` in capture) and `presence_live` must stay intact until reconnect `join` runs `elidePresence`.
- **Single-connection-per-user assumption**: Inherited from existing Phase 1 `presence_unsub` (no socket counting). One tab closing starts the 5s grace timer; any surviving tab's `heartbeat` or `publish` cancels it or re-registers on the next heartbeat.
- **Quiet-period broadcast delay (accepted)**: Connected WebSocket clients receive expired `auto_leave` frames on the next `publish()`, `presence_heartbeat()`, or `presence_sub()`. `getPresenceFrames()` filtering keeps `/api/online/presence` accurate after 5s, and `refreshSnapshot()` on join/resume heals any stale peer list.
- **Separate `leave_grace` dict + existing `leaveAlreadyPublished()`**: Keeping `leave_grace` separate avoids modifying `presence_live`'s `"<firstSeen>|<body>"` encoding used by `decodePresenceEntry`, `updatePresenceRegistry`, `elidePresence`, and `online_presence_api`; `leaveAlreadyPublished()` is already in `docker/nchan_meta.js` and is reused as a zero-new-code 2-worker sweep guard.

### 1. Add `leave_grace` shared dict (`docker/nginx.conf`)
Add alongside `presence_live`:
```nginx
js_shared_dict_zone zone=leave_grace:32K type=string timeout=5m;
```
- Key: `<userId>`, value: `String(Date.now())` (timestamp of the first leave/unsub signal).

### 2. Three small helpers (`docker/nchan_meta.js`)
- **`LEAVE_GRACE_MS = 5000`**.
- **`deferLeave(userId)`**:
  - If `!userId || userId === "unknown"`, return.
  - `if (!ngx.shared.leave_grace.get(userId)) ngx.shared.leave_grace.set(userId, String(Date.now()));` (keeps the first signal's timestamp).
- **`clearDeferredLeave(userId)`**:
  - `if (userId && userId !== "unknown") ngx.shared.leave_grace.delete(userId);`
- **`async function flushExpiredLeaves(r)`**:
  - `const grace = ngx.shared.leave_grace; if (!grace) return;`
  - `const keys = grace.keys() || []; if (keys.length === 0) return;` (O(1) fast-path).
  - `const now = Date.now();`
  - For each `uid` in `keys`:
    - `const leavingAt = parseInt(grace.get(uid), 10) || 0;`
    - If `!leavingAt || now - leavingAt < LEAVE_GRACE_MS`, `continue`.
    - `grace.delete(uid);`
    - Guard against a concurrent rejoin on the other worker: `updatePresenceRegistry()` always writes the new `meta.t` to `presence_live` (even when `elidePresence` suppresses the fanout), so if `presenceBodyTs(ngx.shared.presence_live.get(PRESENCE_KEY_PREFIX + uid)) > leavingAt`, `continue`. *(Note: a cross-worker rejoin occurring in the exact same millisecond as `leavingAt` is intentionally ignored as a negligible edge case; no extra nonce/token state is added.)*
    - `ngx.shared.presence_live.delete(PRESENCE_KEY_PREFIX + uid);`
    - `clearChallengesFrom(uid);`
    - `if (leaveAlreadyPublished(uid)) continue;` (existing 2-worker dedupe helper).
    - `await publish_auto_leave(r, "/internal/publish/presence/lobby", { m: "p", t: "l", u: uid }, { t: now, o: "internal" });`

### 3. Hook the Nchan/presence entry points (`docker/nchan_meta.js`)
1. **`presence_unsub(r)`**: keep metrics/stats, replace `presence_live.delete` + `publish_leave` with `deferLeave(userId)` and `r.return(204)`.
2. **`publish(r)`**:
   - Handle `isPresenceLeave` **before** `updatePresenceRegistry()` (so `presence_live` isn't deleted early): record metrics, call `deferLeave(uid)`, and `r.return(204, "")`.
   - For non-leave presence (`join` / `heartbeat`): `await flushExpiredLeaves(r)` before `clearDeferredLeave(uid)`, then `updatePresenceRegistry` + `elidePresence` as today. This publishes an already-expired departure before treating the reconnect as a new session.
   - For other `publish()` calls (e.g. table): `await flushExpiredLeaves(r)`.
3. **`presence_heartbeat(r)`**: `await flushExpiredLeaves(r)`, then call `clearDeferredLeave(userId)`.
4. **`presence_sub(r)`**: call `clearDeferredLeave(userId)` synchronously. Leave an expired marker in place so the following join publish can sweep it first.
5. **`challenges_api(r)`**: omit offers whose challenger's grace marker has expired, keeping the response accurate during quiet periods without publishing from a read request.

### 4. Filter expired grace entries in `getPresenceFrames()` (`docker/nchan_meta.js`)
- Skip any user whose `leave_grace` timestamp is `>= LEAVE_GRACE_MS` old so `/api/online/presence` stays accurate during quiet hours. (After 5s the registry is authoritative; `refreshSnapshot()` on join/resume heals any stale peer if quiet hours delayed the sweep.)

### 5. Verification & unit tests to update
- **Unit/integration (`npm run test`, `test/nchan-meta-unit.spec.ts`)**:
  - Add `leave_grace = makeDict()` to both `setupNetMeta()` and `setup()` (and `if (!grace) return` in `flushExpiredLeaves()` keeps any other test harnesses safe when the zone is absent).
  - Update `splits presence.out by join, leave, challenge, change, auto_leave, and suppresses legacy heartbeats` (`test/nchan-meta-unit.spec.ts:1042`) and the leave-dedupe block (`test/nchan-meta-unit.spec.ts:1502+`, e.g. *"page leave dropped when the socket closed first"*, *"a leave is published when the registry never held the user"*, *"rejoin clears the marker"*), since `presence_unsub` and explicit `leave` now defer for `LEAVE_GRACE_MS` instead of publishing immediately.
  - Add tests for `online -> offline -> online` within 5s (expect 0 `leave` / 0 `join` fanout) and `>5s` (expect `auto_leave` on next event).
- **Docker check (`./docker/testnchan.sh`)**: verify Nchan config reloads cleanly and `/api/online/presence` + `presence_unsub` behave as expected.
