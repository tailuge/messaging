# Batched usage writes to KV

Design for cutting the KV writes caused by `PUT /api/usage/{metric}`. Implemented in
`docker/api.njs` (`usage()`).

## Goal

Today every `PUT /api/usage/{metric}` does one `ZINCRBY <metric>Usage 1
{"date":"YYYY-MM-DD"}`. Accumulate calls in memory and flush when **10 calls in total**
have arrived — across all metrics, not per metric — then add each metric's exact
accumulated amount. One KV request per 10 `PUT`s instead of 10.

Loss on container restart is accepted.

## Design

One pending entry in the existing `net_stats` shared dict (8M, 7d, `type=string`), which
is already the pool for in-memory, restart-lossy counters. Its reader in `nchan_meta.js`
only walks `n:<minute>` and `sub:` keys, so the `u:` key below is invisible to
`/api/net/history`.

`u:pending` holds a JSON object of `<metric>Usage` -> count. In `usage()`
(`docker/api.njs`), replace the single `ZINCRBY` with:

```js
const dict = ngx.shared.net_stats
const raw = dict.get(PENDING_KEY)                 // "u:pending"
let pending = {}
try { pending = (raw && JSON.parse(raw)) || {} } catch (e) { pending = {} }

pending[key] = (parseInt(pending[key], 10) || 0) + 1

const total = Object.keys(pending).reduce((sum, k) => sum + pending[k], 0)
if (total < FLUSH_AT) {                            // FLUSH_AT = 10
    dict.set(PENDING_KEY, JSON.stringify(pending))
    return r.return(200)                           // no KV call
}

// Reset before awaiting: requests arriving during the KV round trip start a
// fresh batch instead of being wiped out with this one.
dict.set(PENDING_KEY, "{}")
const date = new Date().toISOString().split("T")[0]
await kvUsage.redisPipeline(Object.keys(pending).map(function (k) {
    return ["ZINCRBY", k, String(pending[k]), JSON.stringify({ date: date })]
}))
return r.return(200)
```

That is the whole change:

- **One key, one total.** `pending` is a single object; the flush trigger is the sum of
  its values, so 10 calls to `/usage/chinese` flush whatever the other metrics have
  accumulated (even 1 each) in the same request.
- **No date in the key.** The member date is read at flush time and applied to every
  metric in the batch, so the batch is one day.
- **One pipelined request.** `redisPipeline` sends the batch as a single HTTP call, and each
  `ZINCRBY` carries that metric's exact accumulated amount — never a command per `PUT`. The
  command count is the number of *distinct* metrics in the batch (typically 1-3, at most 10),
  not 10.
- **Reset to zero** is `dict.set(PENDING_KEY, "{}")`, done before the `await`.
- No TTL argument: the entry inherits the `net_stats` zone's 7 day default. Losing it
  loses only the pending batch.

`PUT` keeps returning `200` with an empty body; the client (`src/client/logusage.js`)
only checks `r.ok`. A failed flush is logged and the batch is dropped.

## What it costs

- Up to 9 calls (in total, not per metric) lost on restart.
- Up to 9 not yet in KV at any moment, so `GET /api/usage` trails by less than 10. The
  ten-minute usage cache already hides this.
- A batch that straddles UTC midnight is counted under the day it flushes.
- A traffic window that never reaches 10 calls is never written. Accepted.
- KV write volume drops ~10x. The `/api/usage*` row on `usage.html` is unchanged: its
  `calls` come from `apiSlug`/`noteApiOut`, not from KV.

## Flush shape (decided)

One `ZINCRBY` per category, all in one `redisPipeline` request. No Lua. Each command carries
the exact amount accumulated for that category, and a category with no pending calls gets no
command at all.

## What does not change

- `apiSlug`, `noteApiOut`, the `ZINCRBY` shape (same key, member and score semantics),
  and the scoreboard's shared Redis schema.
- `up.usage.*` stays the KV scope, so the KV panel shows the lower call count directly.
