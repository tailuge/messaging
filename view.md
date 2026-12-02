# Bandwidth view — `usage.html`

Condensed from the live dashboard at
`https://billiards-network.onrender.com/usage.html`, reading the same
`/api/net/history`, `/api/usage` and `/api/presence/history` endpoints the page
plots.

**Snapshot:** 2026-12-02 16:23 UTC, counter window 12:36 → 16:23 UTC (227 min,
one container process). MB = 1,024 KB throughout.

The counters are **since process start**, not since the start of the month: a
Render restart, deploy or spin-down resets every number here. Treat a sample as
a rate (MB/hr) rather than a running monthly total.

---

## Objective

Account for the ~5 GB/month of Render egress and keep the service under it.
Concretely:

1. Every MB of egress should land on a named driver (presence frames, table
   frames, an API route, or KV).
2. Anything that cannot be named is the thing to measure next — not to optimise.
3. Only after (1) is true do cheaper fixes (fan-out size, replay depth, polling
   intervals, caching) get chosen on evidence.

---

## Budget maths

| | Value |
| --- | --- |
| Budget | 5 GB/month = 5,120 MB |
| Allowed average | 7.0 MB/hr · 171 MB/day |
| Observed wire rate | **4.6 MB/hr** (17.5 MB in 3.8 h) |
| Projected at that rate | 111 MB/day → **3.3 GB/30 days (66 % of budget)** |
| Headroom | ~1.9 GB/month = ~2.4 MB/hr |
| Budget is crossed at | sustained ~7.0 MB/hr average |

A 66 % projection is not comfortable: the projection assumes the current mix,
and the busiest hour in this window (1.2 MB accounted) is already ~9× the median
minute (13 KB). Growth below is the bigger risk than the current level.

---

## Where the bytes go

| Direction | Bytes | MB/hr | Share of wire |
| --- | --- | --- | --- |
| API responses (`api.out`) | 2.0 MB | 0.53 | 11 % |
| Presence fan-out (`presence.out`) | 1.4 MB | 0.36 | 8 % |
| Table fan-out (`table.out`) | 1.2 MB | 0.31 | 7 % |
| KV requests (egress to Upstash) | 163 KB | 0.04 | 1 % |
| **Accounted total** | **4.7 MB** | **1.23** | **27 %** |
| **Unattributed** (`tx_bytes − accounted`) | **12.7 MB** | **3.37** | **73 %** |
| Wire total (`tx_bytes`) | 17.5 MB | 4.62 | 100 % |

The headline is the last row but one: **three quarters of what leaves the
container is not attributable by the existing counters.** Per `stats.md` the
known blind spots are table history replay (up to 3,000 messages replayed on
every `/subscribe/table/:id`), arena WebSockets (which bypass `nchan_meta.js`
entirely), HTTP header overhead on ~3,300 small API/KV calls, WebSocket
handshake and protocol frames, and any static files served from this container.

`tx_bytes` comes from `/proc/net/dev`, so it includes TCP/IP headers, TLS
records and retransmits; the counters measure payload only. Some of the 73 % is
therefore genuinely un-instrumentable payload-to-wire inflation — but not 12.7 MB
of it on a 4.7 MB accounted base.

---

## API bytes by route

| Route | Total | Calls | Bytes/call |
| --- | --- | --- | --- |
| `/api/presence` | 805 KB | 582 | 1.4 KB |
| `/api/usage` | 551 KB | 526 | 1.0 KB |
| `/api/summary` | 370 KB | 58 | 6.4 KB |
| `/api/net-history` | 129 KB | 7 | 18.8 KB |
| `/api/arena` | 94 KB | 133 | 724 B |
| `/api/hiscores` | 47 KB | 19 | 2.5 KB |
| `/api/stats` | 39 KB | 4 | 10 KB |
| `/api/presence-history` | 17 KB | 7 | 2.5 KB |
| `/api/match-results` | 11 KB | 32 | 360 B |
| `/api/referrers` | 7.9 KB | 40 | 201 B |
| `/api/presence-beat` | 0 B | 924 | – |
| `/nchan/` (presence + table fan-out) | 2.6 MB | – | – |

Two readings:

- `/api/presence-beat` is the highest-volume route by call count and the
  cheapest per call — 924 calls recorded as 0 B. Its cost is almost entirely
  request/response headers, which is exactly the part the counters cannot see.
- `net-history` at 18.8 KB a call means **loading this dashboard is itself
  measurable egress**, and `usage` + `presence` + `summary` are the polling
  routes to watch as user count grows.

---

## Nchan WebSockets

| Type | Total | Msgs | Bytes/msg |
| --- | --- | --- | --- |
| `p:join` | 894 KB | 572 | 1.6 KB |
| `p:change` | 86 KB | 80 | 1.1 KB |
| `p:leave` | 226 KB | 278 | 834 B |
| `p:auto_leave` | 95 KB | 147 | 662 B |
| `p:challenge` | 98 KB | 41 | 2.4 KB |
| `p:other` | 9.2 KB | 5 | 1.9 KB |
| `p:legacy_hb` | 0 B | 300 | – |
| `t:auto_leave` | 16 KB | 92 | 181 B |
| `t:total` | 1.2 MB | – | – |

Subscriptions and wire: presence sub/unsub **425/420**, table sub/unsub **92/92**,
wire **17.5 MB**, accounted **4.7 MB**, unaccounted **12.7 MB**.

`p:join` alone is 63 % of presence egress, at 1.6 KB per message — the cost of
one arrival is the payload × every subscriber watching. 300 heartbeat publishes
are recorded at 0 B, so heartbeat fan-out sits in the unattributed band rather
than in the presence total.

Presence costs roughly **46 KB per subscriber per hour**, i.e. ~34 MB/month per
idle lobby client at 8 subscribers. That is the per-head cost of a lobby that
stays open.

---

## KV store (Upstash)

| | Bytes | Calls | Bytes/call |
| --- | --- | --- | --- |
| Request out | 159 KB | 1,033 | 158 B |
| Response in | 4.2 MB | 1,033 | 4.2 KB |
| `summary` caller | 3.7 MB in | 293 | 13.3 KB |
| `usage` caller | 376 KB in | 526 | 750 B |
| `arena` caller | 104 KB in | 166 | 660 B |
| `match` caller | 4.9 KB in | 46 | 115 B |

Mean round trip ~69 ms, no errors. Only the request side is Render egress; the
4.2 MB of responses is inbound and does not touch the Render bill (it is an
Upstash quota, not a Render one). The `summary` caller pulls 13.3 KB per call
across 293 calls for 58 served HTTP requests, so most of that KV read volume is
paid for and then served from a cache rather than sent to clients.

---

## Reading the graphs

**LOBBY & GAME ACTIVITY** — monthly counts, split into a 30-day window plus all
history. Lobby 5.0 k (Sep) → 10.7 k (Oct) → 13.5 k (Nov); game 12.7 k → 25.7 k →
**48.0 k**. Traffic roughly tripled in one quarter and the two-day December pace
(589 lobby, 2,707 game per day) is above November's. This chart, not the byte
charts, is what predicts whether 5 GB holds: egress follows game volume.

**CHALLENGES, ACCEPTS & PEAK ONLINE** — challenges 902 (Sep) → 2,430 (Oct) →
3,633 (Nov), accepts 324 → 811 → 1,292. Each challenge/accept is a presence frame
fanned out to every lobby subscriber, so the byte cost per event rises with the
online count shown on the right axis. Peak online 47 (Nov).

**GAMES COMPLETED** — 1,730 (Oct), 6,829 (Nov), 444 in the first two days of
December. Every finished game leaves a table channel behind with up to 3,000
retained messages, and each later subscribe replays them. Game growth is the
main driver of that expensive, currently uncounted path.

**USERS ONLINE & NETWORK (MB/hr)** — the only panel that shows cost per hour. The
stack (presence + table + API) tops out around 0.8–1.2 MB/hr while the wire total
runs at 4.6 MB/hr; the vertical gap between stack and wire *is* the unattributed
band. If that gap stays flat while the stack grows, the fix is in fan-out and
replay; if the gap grows with users, it is connection churn and headers. Note the
users line is edge-triggered and 3-point smoothed, so short reconnects are
flattened — 425 presence subscribes in 3.8 h are not all visible in it.

**NCHAN OUT BY TYPE (MB/hr)** — stacked hourly bars by frame kind. `p:join`
dominates the height and `p:challenge` the per-message price (2.4 KB). A spike
that is mostly `p:join` means arrivals; mostly `p:leave`/`p:auto_leave` means
churn or mobile clients reconnecting; mostly `t:other` means table history replay
and live moves, the band to cap if replay turns out to be the unattributed bulk.

**LANGUAGE BLOGS** — Korean is the dominant locale by an order of magnitude
(8.2 k in its window vs 568 next largest, Spanish), so traffic is concentrated:
a single referrer or campaign can move total egress.

**GAME BLOGS** — `/challenge/` (5.0 k in a five-week window) and `/reveal/`
(1.4 k) lead. These pages are the entry points that convert into lobby
subscribers, which is where the recurring per-client cost starts.

---

## Levers, in order

1. **Attribute the 73 %.** Until table replay, arena WS and header overhead are
   separated, every optimisation is guesswork. `stats.md` already lists the
   `$bytes_sent` access-log line as the cheap way to close it.
2. **Fan-out cost.** `p:join` at 1.6 KB/msg × subscribers and 46 KB/subscriber/hr
   are linear in everyone watching. Trimming the presence payload or the
   subscriber set cuts both the largest Nchan line and the per-client floor.
3. **Table replay depth.** A 3,000-message, 24-hour replay on every subscribe is
   the single most plausible source of bulk unattributed bytes.
4. **Polling routes.** `/api/presence` (582 calls), `/api/usage` (526) and
   `/api/summary` (6.4 KB each) are the predictable API floor; their cost grows
   with users, not with games.

## Caveats

- Counters reset with the container; a 3.8-hour sample is one observed mix, not
  a monthly average. Softer hours trade against busy evenings.
- API bytes are counted before gzip, so `api.out` overstates large gzipped
  responses and understates small ones where headers dominate.
- `/nchan/` is derived from `presence.out + table.out`; it counts publishes, not
  replays.
- Loading the dashboard itself (129 KB of `net-history`, plus `usage` and
  `presence-history`) shows up in the numbers it reports.

---

## Options to stay under 5 GB/month (keeping heartbeat & functionality)

Ordered by expected Render egress impact:

1. **Attribute the 73 % uncounted wire egress without access logs**
   - Count estimated HTTP response header bytes (`r.headersOut` + fixed status/CORS
     headers) into `net_stats` (e.g. `api.hdr_out`, `publish.hdr_out`) in
     `api.njs` and `nchan_meta.js` — especially on `/api/presence/heartbeat` (924
     calls currently recorded as `0 B`).
   - Route `/publish/arena/*` (or add sub/unsub hooks) into `net_stats` so Arena
     WS fan-out is no longer blind, and compare against `/nchan_stats`
     (`nchan_stub_status`).

2. **Trim presence fan-out (`p:join` = 63 % of presence egress)**
   - Each `p:join` fans out `payload × subscribers` (~1.6 KB/msg total).
   - Strip `meta` fields peers don't render (`ua`, `origin`, `ip`, `city`, etc.)
     before publishing to Nchan while keeping full metadata server-side.
   - Unsubscribe hidden/background lobby tabs (`visibilitychange` grace timer)
     and ensure table players aren't also subscribed to lobby presence if not
     needed — shrinking the subscriber multiplier cuts `p:join` and the
     46 KB/sub/hr floor linearly.

3. **Reduce `/api/*` repeat reads & header overhead**
   - Add `ETag` / short `Cache-Control: public, max-age=10..60` on read-heavy
     routes (`/api/summary`, `/api/hiscores`, `/api/presence`) so browsers and
     Cloudflare absorb repeat polls (`/api/usage` already has `max-age=3600`).
   - Pause non-critical client polling when `document.hidden` is true.
   - Keep `/api/presence/heartbeat` (120 s, 0 B body) as-is; its only cost is
     HTTP headers unless folded into an existing WebSocket.

4. **Relax WebSocket ping interval (`docker/nchan.conf`)**
   - `nchan_websocket_ping_interval` is `20s` on presence, table, and arena
     sockets. Raising it to `45s–55s` (just under proxy idle timeouts) cuts
     keepalive frames with no effect on app heartbeats.

5. **Leave KV (Upstash) alone for Render egress**
   - KV outbound requests are **163 KB (1 %)**; the 4.2 MB responses are
     inbound and do not count against Render's 5 GB egress cap.

---

## Outline: measuring response headers in `net_stats`

1. **Add a shared helper** (e.g. `estimateResponseHeaderBytes(r, status)` in
   `docker/nchan_meta.js` and reused by `docker/api.njs`):
   - Sum status line (~17 B, e.g. `HTTP/1.1 200 OK\r\n`) + fixed Nginx headers
     (`Server`, `Date`, `Connection`, `Content-Length`/`Transfer-Encoding`, plus
     `cors.conf` / `metadata_headers.conf` if not in `r.headersOut` at NJS
     return time — ~250–350 B baseline).
   - Add `k.length + String(v).length + 4` (`": "` + `"\r\n"`) for every entry
     in `r.headersOut` (and `Vary` / `Content-Encoding` when gzipped).
2. **Record at every `r.return(...)` site**:
   - In `api.njs` and `nchan_meta.js` API/heartbeat/publish handlers, call
     `noteNetMetric("api.hdr_out", hdrBytes)` (or `"publish.hdr_out"` on
     `/publish/*`).
   - Keep `api.out` as body-only so existing route comparisons stay clean, and
     surface `api.hdr_out` + `publish.hdr_out` as a separate series in
     `/api/net/history` and `usage.html`.
3. **Verify calibration once**:
   - Hit `/api/presence/heartbeat` and `/api/presence` once with `curl -i` (or
     DevTools raw response headers) and compare the actual wire header length
     against the helper's baseline constant; adjust the fixed-header constant
     once so the error is < 20 B/call.
