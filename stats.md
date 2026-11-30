# Bandwidth attribution plan (/api & WebSockets)

Goal: attribute Render egress across `/api` and Nchan WebSockets with minimal server-side instrumentation, so we can target the largest byte drivers before optimizing.

## What is already measured

`docker/nchan_meta.js` already writes per-minute counters to `ngx.shared.net_stats` (exposed via `/api/net/history` and `/api/stats`):

- **`/api/*`**: `noteApiOut(r, payload)` records call counts (`c:<slug>`) and pre-gzip JSON response bytes (`e:<slug>`) per route slug (`API_SLUGS`), plus `api.in` (`Content-Length`).
- **WebSockets (`presence`, `table`, `other`)**: `notePublishBytes()` records inbound bytes (`*.in`) and estimated fan-out egress (`*.out = body.length × channelSubscribers(channel)`). `publish_auto_leave()` also calls this for auto-leaves.
- **Container total**: `/api/stats` already exposes `system.network.tx_bytes` from `/proc/net/dev`.

## What is missing

1. **No reconciliation against actual wire egress (`tx_bytes`)**: `net_stats` sums are never compared to `system.network.tx_bytes`, so we don't know how much traffic sits outside `api.out + presence.out + table.out` (e.g. gzip/header differences, Nchan table replay, arena WS, or static files).
2. **`/api` counts pre-gzip JSON length, not wire bytes**: `payload.length` overcounts large gzipped responses (e.g. `/api/summary`, `/api/stats`) and undercounts small responses where HTTP headers dominate (e.g. `/api/presence/heartbeat`). Also, `API_SLUGS` collapses all `/api/arena/*` endpoints into one `arena` bucket.
3. **Presence egress is one lump**: `presence.out` mixes `join`, `change`, `leave`, and `auto_leave` frames, and `presence_sub`/`presence_unsub` don't record per-minute subscribe/unsubscribe counts.
4. **Table replay on subscribe is uncounted**: `table.out` only counts live publishes. When a player or spectator subscribes to `/subscribe/table/:tableId` (`nchan_subscriber_first_message oldest`), Nchan replays up to 3,000 retained messages (24h window) without going through `publish()`.
5. **Arena WebSockets are uncounted**: `/publish/arena/*` and `/subscribe/arena/*` in `docker/nchan.conf` bypass `nchan_meta.js` completely.

---

## Simple instrumentation plan (server-only, no client changes)

### 1. Reconcile `net_stats` against `tx_bytes` (`docker/nchan_meta.js`)
- In `stats()` (or `net_history_api()`), add one derived field:
  `unaccounted = system.network.tx_bytes - (api.out + presence.out + table.out + other.out)`.
- **Question answered**: Do `/api` and live WebSocket publishes already explain the Render bill, or is significant traffic hiding in replay / headers / static / arena?

### 2. `/api` attribution (`docker/nchan_meta.js` + optional `docker/nginx.conf`)
- **Split `arena` in `API_SLUGS`**: separate `/api/arena/results`, `/api/arena/winners`, and `/api/arena` so `/api/net/history` shows which arena endpoint is heavy.
- **Wire bytes (only if needed)**: if `unaccounted` is large or gzip makes `payload.length` misleading, add a minimal `log_format api_bw '$uri $status $bytes_sent $request_length';` on `/api/` locations in `docker/nginx.conf` to measure exact post-gzip + header wire bytes per route.

### 3. WebSocket attribution (`docker/nchan_meta.js`, existing `netBucket`)
- **Split `presence.out` by frame type** in `publish()` and `publish_leave()`:
  - `presence.out.join`
  - `presence.out.change`
  - `presence.out.leave` (explicit client leave)
  - `presence.out.auto_leave` (`presence_unsub` → `publish_leave`)
- **Count WS subscribe/unsubscribe churn per minute**:
  - `presence.subs` / `presence.unsubs` in `presence_sub` / `presence_unsub`.
  - `table.subs` / `table.unsubs` (and `table.spectator_subs` when `r.args.spectator === "1"`) in `table_sub` / `table_unsub`.
- **Question answered**: Which presence frame type dominates egress, how much is `auto_leave` vs explicit `leave`, and how often do table subscribes/spectates trigger Nchan `oldest` history replay?

---

## Recommended order

1. **Do #1 and #3 + `API_SLUGS` split in one small `docker/nchan_meta.js` change**: uses the existing `net_stats` minute buckets, adds no new shared dicts, and requires zero client changes.
2. **Check `/api/stats` and `/api/net/history` after 24h**:
   - Rank `/api` routes by `bytes` and `calls` to pick the top 1–2 API targets (caching, polling interval, or payload trim).
   - Compare `presence.out.*` vs `table.out` vs `api.out` to see whether WebSockets or `/api` is the bigger lever.
   - Only add the `/api/` `bytes_sent` access log (#2) or arena/table-replay counters if `unaccounted` is large enough to matter.

## Intentionally out of scope (kept out for simplicity)

- Client-side WebSocket close-code tracking (`src/nchanclient.ts`).
- Per-user socket ledgers (`sock:<uid>`, `churn:<uid>`) and lifetime histograms.
- Static asset access logging (`$loggable_static`).
