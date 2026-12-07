# Usage Tracking API (Docker Port)

Spec for porting the usage endpoint from the scoreboard Vercel app (`scoreboard/src/pages/api/usage/[metric].ts` + `src/services/usageservice.ts`) to this project's Nginx/NJS Docker image, so counts are recorded locally instead of hitting `scoreboard-tailuge.vercel.app`.

## Motivation

- The client (`src/client/logusage.js`) currently fire-and-forgets a `PUT` to the Vercel app.
- Server-side counting via `/api/summary` undercounts lobby visits because of CDN caching (`s-maxage=120`). See discussion in repo history.
- This Docker image already has proven outbound connectivity from NJS (`ngx.fetch` in `docker/nchan_meta.js:132`) and Upstash credentials configured via ENV on render.com.

## Storage Model (unchanged, shared with scoreboard)

Data lives in Upstash Redis (same instance backing Vercel KV), so both apps read/write the same counters and the existing `usage.html` dashboard keeps working:

| Item | Value |
|---|---|
| Structure | Sorted set per metric |
| Key | `<metric>Usage` (e.g. `lobbyUsage`, `createTableUsage`) |
| Member | `{"date":"YYYY-MM-DD"}` (UTC day of the event) |
| Score | Running count for that day |

- Increment: `ZINCRBY <key> 1 <member>` — single roundtrip, creates the member if absent.
- Read all: `ZRANGE <key> 0 -1 WITHSCORES`.

## Environment

Already declared in `docker/nginx.conf:5-7` (NJS requires `env` declarations to see variables):

```
UPSTASH_REDIS_REST_URL    # e.g. https://xxx.upstash.io
UPSTASH_REDIS_REST_TOKEN  # Bearer token
```

Access from NJS via `process.env`.

## Endpoints

Routed through the existing handler at `location /api/` (`docker/nchan.conf:165`, CORS headers already included) by extending `docker/api.njs`.

### `PUT /api/usage/{metric}`

Records one occurrence of `metric` today.

1. Validate metric against `^[a-zA-Z0-9_-]+$` → else `400 {"error":"Invalid metric name"}`.
2. Accumulate in memory: `u:pending` in the `net_stats` shared dict holds a JSON object of `<metric>Usage` -> count. See [batchedkv.md](../batchedkv.md).
3. When the total across all metrics reaches 10, reset the entry and send ONE Upstash pipeline, one command per distinct metric with its accumulated amount (the date member is computed at flush time, so a batch is attributed to the UTC day it flushes on):

```
POST {UPSTASH_REDIS_REST_URL}/pipeline
[["ZINCRBY","<metric>Usage","<count>","{\"date\":\"YYYY-MM-DD\"}"], ...]
Authorization: Bearer {UPSTASH_REDIS_REST_TOKEN}
```

4. Respond `200` with an empty body. The only caller (`src/client/logusage.js`) checks `r.ok` and never reads the body, so there is no payload to send. The call is still counted in the network stats (`noteApiOut(r, "")`).

A failed flush is logged and its batch dropped, and the request that triggered it still answers `200`: the counter is fire-and-forget, and the client would only log an error. The in-memory batch is lost on restart, and the two nginx workers can lose an increment when they race on the shared dict — both accepted.

### `GET /api/usage/{metric}`

Returns all daily counts.

1. Same validation.
2. Call Upstash REST:

```
POST {UPSTASH_REDIS_REST_URL}/zrange/{metric}Usage/0/-1/withscores
Authorization: Bearer {UPSTASH_REDIS_REST_TOKEN}
```

3. Respond `200` with the raw result — an array alternating member/score:
   `[["{\"date\":\"2026-08-21\"}", "42"], ...]`

This mirrors what Vercel KV's `zrange(..., { withScores: true })` returns, so existing readers keep working. Optionally decode members to `{date, count}` pairs as a follow-up — coordinate with consumers first.

Unknown metric (empty sorted set) returns `[]`, not an error — matches scoreboard behavior.

### Unsupported methods

Anything except `GET`/`PUT` on `/api/usage/*` → `405`. Other `/api/*` paths keep the existing `404` router fallback.

## Client Change

`src/client/logusage.js` calls this deployment's `PUT /api/usage/{key}` via the shared absolute `API_BASE` from `src/client/utils.js` (`https://billiards-network.onrender.com`), so counts no longer depend on the Vercel app regardless of which origin serves the client. Still skips localhost/127.0.0.1.

The Render free tier can be slow to wake/respond, so the client `PUT` would ideally use a ~10s timeout — not applied yet, because `AbortSignal.timeout` is unavailable on the older Safari versions in our browserslist and an unguarded call would throw before `fetch` runs:

```js
fetch(url, { method: "PUT", mode: "cors", signal: AbortSignal.timeout(10_000) })
```

Failure handling stays fire-and-forget and **noiseless**: no unhandled rejections, no user-visible toasts; at most a single `console.error` (consider dropping even that in production — analytics must never create console noise for players). Never await the call in any caller path. Until then, both endpoints can run side-by-side; counters are shared so double-counting is only a risk if both server-side summary tracking and client PUTs fire for the same event — audit callers before enabling both.

## Testing

Manual verification once Docker is up:

```bash
./docker/testnchan.sh          # existing assertions must still pass

curl -X PUT https://<host>/api/usage/lobby
curl -X PUT https://<host>/api/usage/lobby
curl https://<host>/api/usage/lobby
# expect two increments for today's date; compare with
curl https://scoreboard-tailuge.vercel.app/api/usage/lobby
curl -X PUT https://<host>/api/usage/bad~name!   # expect 400
```

Also verify cross-compatibility: an increment made here must appear in the scoreboard's usage dashboard and vice versa.
