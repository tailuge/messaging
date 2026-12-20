# Club points API and cache design

This document describes how clubs store and fetch their points totals. It
covers one KV key, the HTTP endpoints, and an in-memory server cache that keeps
KV reads to one at startup and turns later requests into cache reads. It is a
design only; no code is changed yet.

## Goals

- One KV key holds every club's points.
- One GET returns the whole list.
- One POST adds points to one club.
- The worker reads KV once, caches the list in memory, and updates the cache
  and KV together on each write.
- When the list has not changed, the client gets a `304` and reads no body.

## KV key

One key in the site's KV store:

`clubs:points`

Value: one JSON object.

```json
{
  "version": 1,
  "updatedAt": "2026-12-19T10:00:00.000Z",
  "clubs": {
    "까치당구클럽": { "points": 320, "visits": 12 },
    "라이온당구장": { "points": 140, "visits": 5 }
  }
}
```

- `clubs` maps the club name (the `clubName` value in the map launch URL) to
  its record. Any non-empty string of up to 16 characters is accepted.
- `points` is the running total for that club.
- `visits` counts how many times points were added to that club. It goes up
  by one on each POST.
- Only the top level carries `updatedAt`.
- `version` lets a later shape change migrate cleanly.
- A missing key means "no points yet": use an empty `clubs` map, not an error.

## API endpoints

### `GET /api/clubs/points`

Returns the whole list.

```json
{
  "updatedAt": "2026-12-19T10:00:00.000Z",
  "clubs": {
    "까치당구클럽": { "points": 320, "visits": 12 }
  }
}
```

- `200` on success. Empty `clubs` map if the KV key is missing.
- `ETag` response header, and `304 Not Modified` when the client sends a
  matching `If-None-Match`. See the ETag section below.
- `Cache-Control: private, no-cache` so the browser stores the body and checks
  the tag on each request, but never shows the list without that check.
- The list is small (about 5 to 15 clubs), so the client picks one club from
  the full list. No per-club GET is needed.

### `POST /api/clubs/points`

Adds points to one club.

Request:

```json
{ "clubName": "까치당구클럽", "points": 25 }
```

Response `200` with no body. The client calls GET to read the new totals.
The list response always carries both `points` and `visits` for every club.

Validation:

- `clubName`: required, a non-empty string of at most 16 characters. An
  unknown name creates a new record.
- `points`: required, whole number, `1` to `1000`. Negative values are
  rejected so a client cannot subtract.
- Wrong body: `400` with `{ "error": "..." }`.

## Server-side cache

Each worker instance keeps the list in memory. The cache is a single module
level entry with three parts:

```text
{
  data:     parsed value from KV (same shape as the KV JSON),
  loadedAt: time of the last load from KV,
  loading:  the shared Promise for an in-flight load, or null
}
```

### Read path

`GET /api/clubs/points` (and the read step of `POST`) calls `getPoints()`:

1. If `data` exists and is younger than the TTL (for example 60 seconds),
   return it. No KV read.
2. If a load is already running (`loading` is set), wait on that same Promise.
   This stops parallel first requests from each reading KV.
3. Otherwise read `clubs:points` once, parse it, fill `data` and `loadedAt`,
   clear `loading`, and return it.
4. After the TTL, the next request reads KV again and refreshes the cache. This
   keeps this instance close to changes written by other instances.

So a normal instance reads KV once on its first request, then serves reads
from memory until the TTL runs out.

### ETag

ETag makes the client skip the body when the list has not changed.

- The GET handler computes the tag from the cached list. Use a weak tag made
  from `version` and the top-level `updatedAt`:
  `ETag: W/"<version>-<updatedAt>"`. A content hash of the body is also safe.
- Every successful POST sets a new top-level `updatedAt`, so the tag changes
  on each write. Two different lists cannot share a tag.
- On a GET, if the request has `If-None-Match` equal to the current tag, return
  `304 Not Modified` with the same `ETag` and no body. The client keeps its
  stored copy.
- The check runs after the cache TTL refresh, so a `304` never needs a KV
  read of its own.
- This saves bytes, not requests. The request still happens, and the client
  must keep and reuse the stored body on a `304`.
- The client must allow normal HTTP caching, or send `If-None-Match` itself. A
  fetch with `cache: "no-store"` skips the tag.
- On the page side, store the last list and its tag. On reload, GET again with
  the stored tag, so an unchanged list costs one small `304`.

### Write path

`POST /api/clubs/points` uses write-through:

1. Load the cache with `getPoints()`.
2. Make a new copy of the object with the club's points added and its
   `visits` raised by one, and the top-level `updatedAt` set. Do not change
   the cached object before the KV write.
3. `await env.KV.put("clubs:points", JSON.stringify(next))`.
4. If the write succeeds, replace `data` with `next` and return the response.
5. If the write fails, leave the cache as it was and return `500` with
   `{ "error": "..." }`. No points are shown that KV does not have.

The cache and KV stay in step on the instance that took the write. Other
instances learn about it on their next TTL refresh.

### Concurrency

KV has no atomic read-modify-write. Two guards help:

- In the worker, send all `POST` handling through one promise chain per
  instance. This stops two writes in the same instance from overwriting each
  other.
- A retry from a client can count twice. If that becomes a problem, accept an
  `eventId` in the body and remember the last few ids to skip repeats.

With a small list and low write rate, lost updates are rare. If strict counts
are needed later, move this key to a Durable Object. The endpoints stay the
same.

## Page integration

- On load, the map page calls `GET /api/clubs/points` once. No polling.
- The page renders only the clubs in its HTML. A name in the response that
  matches the `clubName` the page sends for that club (`name` on `kmap.html`,
  `japaneseName` on `index.html`) shows that record's `points` and `visits`.
  Any other entry is discarded.
- Clubs with no matching entry show `0` for points and visits.
- The list is built after the points request settles, so the HTML holds no
  temporary point values.
- After a game win, the game calls `POST /api/clubs/points` with the club
  name (the `clubName` URL value) and the points scored.

## Pending club requests

The add-club dialog on the map page keeps its rows in a second KV key,
`clubs:pending`. There is no cache and no ETag.

KV value:

```json
{
  "version": 1,
  "pending": [
    {
      "name": "까치당구클럽",
      "url": "https://example.com",
      "createdAt": "2026-12-19T10:00:00.000Z"
    }
  ]
}
```

### `GET /api/clubs/pending`

Returns `{ "pending": [...] }` with `Cache-Control: no-store`.

### `POST /api/clubs/pending`

Adds one row to the list.

Request:

```json
{ "name": "까치당구클럽", "url": "https://example.com" }
```

Response `200` with no body.

Validation:

- `name`: required, 1 to 12 characters.
- `url`: required, starts with `http://` or `https://`, up to 500 characters.

`src/client/dashboard.html` has a Pending clubs panel that reads the list with
GET on load and on its refresh button.

## Open questions

- Is a 60 second cache TTL right, or should it be longer to cut KV reads
  further?
- Should an unknown `clubName` on `POST` be accepted or rejected?
- Are negative points ever needed (for example to correct a mistake)? The
  design rejects them by default.
