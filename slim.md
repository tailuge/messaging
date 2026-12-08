# Slimming the presence snapshot

Candidate field trims for `GET /api/online/presence` (`online_presence_api` in
`docker/nchan_meta.js`, `getPresenceFrames()` for the array). `t`, `meta.i`,
`meta.t` and `ttl` are implemented, dropped by `presenceSnapshotFrame()` (and the
handler's envelope) at the response boundary; the other rows below are not.

## The shape

One response is `{ ts, users[], challenges[] }`; each entry in `users` is the user's last
published presence frame, stored verbatim in the `presence_live` dict. Two small users:

```json
{"m":"p","t":"h","u":"17-4g2x","n":"17","r":"sagu-eat","o":{},"T":"","A":"",
 "meta":{"t":1796629452008,"i":"10","u":"Win Chr","o":"/","c":"KR","y":"Wŏnju"}}
{"m":"p","t":"h","u":"user-o78t","n":"Anon-한","T":"","A":"",
 "meta":{"t":1796629386937,"i":"l","u":"Chr Chr","o":"/","c":"KR","y":"Incheon"}}
```

The examples are the stored form; the served copy drops `meta.t` and `meta.i`. The lobby
(`src/lobby.ts` `setUsers` → `src/client/user-slot-manager.js` → `user-list.js`) is the main
consumer; `docker/html/dashboard.html` is the other.

## Per field

| Field | Verdict | Why |
| --- | --- | --- |
| `m` | Keep | Semantically redundant (the array is all presence), but `src/wire.ts` `decodeWire` picks the role table from `parsed.m`; without it `u`/`n`/`e` stay compact and `setUsers` keys the map on `undefined.userId`. |
| `t` | **Drop** (implemented) | Nothing reads it on a snapshot. `applyPresence` only tests `type === 'leave'`, and a leave never reaches the registry. Join-vs-heartbeat is a transport event, not state. Must stay on the stored body and on live frames (`PRESENCE_REQUIRED`). Dropped with the canonical `type` spelling by `presenceSnapshotFrame()`. |
| `T` / `A` when `""` | **Drop when empty** | Required in the *publish* protocol: `Lobby.presenceFrame()` always carries them, because `presenceEmpty()` treats `null`/`undefined`/`false` as the same nothing and a `null` clear gets swallowed. Every snapshot reader is truthiness-based, so an omitted key reads identically. |
| `o` when `{}` | **Drop when empty** | Same as above: read only when it has content (`getEmoji`, spectate URL, `activeGames` does not touch it). |
| `meta.i` | **Drop** (implemented) | Already excluded from fanout by `elidePresence()` ("nothing on the presence path reads it") and absent from `PRESENCE_REQUIRED`. It was in the snapshot only because the registry stores the full enriched body. Counter values carry no information. Dropped by `presenceSnapshotFrame()`. |
| `meta.t` | **Drop** (implemented) | Server-side only: `presenceBodyTs()` feeds the leave sweep's `lastSeen > leavingAt` check and the stored body is the elision diff base. Live fanout frames still carry it (`PRESENCE_REQUIRED`). The dashboard's per-user age was the last client consumer and no longer renders it. |
| `u`, `n` | Keep | Map key and sort key. |
| `r` | Keep | Rule icon. |
| `meta.c` | Keep | Flag emoji, `BOT` filtering. |
| `meta.y`, `meta.u`, `meta.o`, `meta.v` | Keep | `user-list.js` renders city, UA, version and derives the emoji from origin. `v` rides join frames only. |
| `ts` (top level) | Keep | The join-buffer cutoff (`(msg.meta?.ts ?? 0) <= snapshot.ts`). |
| `ttl` (top level) | **Drop** (implemented) | Nothing consumed it: `fetchPresenceSnapshot()` never copied it, and the dashboard only printed it. The registry uses `PRESENCE_TTL_MS` directly, so the response does not need to carry it. |

## `meta.t`

For the roster it is redundant: `getPresenceFrames()` already drops any entry where
`now - meta.t > PRESENCE_TTL_MS` (130 s), so everything in the array is fresh by construction,
and top-level `ts` describes the whole array. Client-side expiry buys nothing — the client
never ages users out, it replaces the map on join/reconnect and applies live frames after that.

It is now dropped by `presenceSnapshotFrame()`. Both client consumers are gone: the dashboard
no longer renders a per-user age, and `Lobby.shouldIgnoreAutoLeave()` — a 250 ms guard against an
in-flight auto-leave from the previous socket landing just after a fresh join — has been removed.
The accepted consequence is that such a leave can briefly remove a connected user until their
next heartbeat or a fresh snapshot. The registry keeps the stamp for the server sweep and the
elision diff base, and live fanout frames still carry it.

## Constraint: project at build time, never at write time

`getPresenceFrames()` returns the parsed registry entries themselves, and those same entries are
the elision diff base (`presencePreviousBody` → `parsePresenceEntryFrame`) and the source for
`presenceBodyTs()`. Trimming in `updatePresenceRegistry()` would break `presenceSpelling()`
(which keys off `m`), the timestamp lookup, and the required-key base, degrading elision to full
frames for every user. Any trim has to be a projection onto a copy at snapshot build.

## Size reality

Dropping `i`, `t`, `meta.t`, and empty `T`/`A`/`o` saves roughly 65 bytes of ~340 per user —
~0.7 KB on an 11-user sample, ~19% raw. `noteApiOut()` counts pre-gzip bytes and nginx gzips JSON at
`gzip_comp_level 6` over near-identical objects, so the wire saving is much smaller than the raw
figure and `/api/net/history` + `usage.html` would overstate it.

The real wins are `JSON.parse`/allocation per user on the client (it currently round-trips each
entry through `stringify` + `decodeWire` + `parse`), the `JSON.stringify` work in the handler,
and dropping `meta.i`, which the project has already declared noise.
