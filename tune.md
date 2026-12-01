# Trimming presence fanout

Status: analysis only, no code changed. Numbers below come from a 58 second snapshot of the
lobby log (7 joins, 6 leave lines) plus the accounting code in `docker/nchan_meta.js`; the
absolute daily totals still need `/api/net/history`.

## Goal

Presence frames are small but they are the only channel where the cost is multiplied by every
subscriber. Trim what each frame carries, and skip the frames that carry nothing a peer can act
on, without breaking clients that are already deployed.

## Where the bytes are

Measured with `Buffer.byteLength` on the pasted frames:

|                                                 | bytes  |
| ----------------------------------------------- | ------ |
| average join frame                              | 164    |
| average `meta` object (with comma)              | 91     |
| payload half of a join                          | ~73    |
| `meta` reduced to `{"t":...}`                   | 20     |
| join frame with minimal meta                    | **97** |
| identity part of meta (`i`,`u`,`o`,`c`,`y`,`v`) | 79     |

Per-field: `t` 20, `v` 15–16, `i` 12, `u` 16, `o` 10, `c` 11, `y` 9–24. The `sagu-eat` frame
from the snapshot is 174 bytes and would become 97.

Every byte saved in a publish is saved once per subscriber. Moving a field from the frame to the
snapshot moves it from `frames × N` to `1 × joiners`.

## Why meta is the safe half

Nothing in the live path reads the identity fields:

- `meta.u`, `meta.o`, `meta.v` — no reader in this repo at all.
- `meta.c`, `meta.y`, `firstSeen` — only `src/client/dashboard.html`, and only from
  `/api/online/presence`, which is served from the `presence_live` registry, not from frames.
- `meta.i` — only `src/table.ts` replay dedup. Presence has `nchan_message_buffer_length 0`, so
  nothing is ever replayed there.
- `meta.t` — keep it. `Lobby.shouldIgnoreAutoLeave` compares a leave's `ts` against the join
  it would drop, so both joins and leaves need `t` for the rejoin grace window. `firstSeen` is
  not in the frame at all: it lives in the registry wrapper (`{f,b}`) and is attached by
  `/api/online/presence` as `meta.f`.

So the fanout frame can carry `{"t": ...}` and store the full body, with no stitching needed at
snapshot time. This is also the version-safe half: old clients decode meta and only look at
`ts`.

## Why a payload delta is not safe yet

The server can see the record on hand and send only the changed items, but the receivers cannot
merge them:

- `Lobby.applyPresence` does `this.users.set(msg.userId, msg)`. It replaces, it does not merge.
  A missing `n` leaves `userName` undefined and `getUsersList()` throws on
  `a.userName.localeCompare`.
- Absence already means "cleared". `updatePresence({ tableId: undefined })` is how a client
  leaves a table, and `JSON.stringify` drops the key. A delta where absent means "unchanged"
  cannot express "left the table" without a new explicit null marker.
- Missing payload fields are state, not decoration. Omitting `T` renders the user as
  **available** while they are mid-game, and `online-panel.js` then defaults the challenge to
  `u.ruleType`. Only an unknown `r` degrades gracefully, to the `🎮 external` / `👤 vercel`
  fallback in `getEmoji`.
- Presence is a broadcast channel at `/subscribe/presence/lobby`; there is no per-subscriber
  targeting. A sparse frame goes to every client, and one in the snapshot is still reporting
  `v15.72` next to the game's `1130.14`.

A payload delta would need all of: merge semantics in `applyPresence`, a clear/null convention,
`hasMeaningfulChange` treating missing as unchanged, and the old fleet drained. That is a
protocol change, not a tuning change.

## Skipping the frame entirely

The alternative to a smaller frame is no frame. The condition has to be "the registry already
holds a live entry for this user and nothing meaningful changed", never a rule-name special
case:

- If the key is present, peers already know the user, and skipping costs them nothing.
- If the key is absent — first join, or a leave just deleted it — the frame must go out. That
  also makes the gate self-correcting after the handoff ghost described below.

One interaction to keep in mind: `shouldIgnoreAutoLeave` needs the _peer's copy_ of the join
frame to be fresh, because the grace window is only 250 ms
(`AUTO_LEAVE_REJOIN_GRACE_MS`). Suppressing a reconnect's join leaves peers holding an older
`meta.ts`, so a stale auto-leave arriving just after the reconnect no longer falls inside the
window and the user flickers out. Fixing the stale-leave race at the source (check the registry
entry before publishing a leave) is the better answer than relying on that window.

Two prerequisites before `sagu` and `sagu-eat` count as the same thing:

1. `presenceMeaningfullyChanged` and the client's `hasMeaningfulChange` both `JSON.stringify`
   options, and the two publishers disagree (`"o":{}` versus absent), so a naive gate sees a
   change on every handoff. Treat `{}` and absent as equal.
2. `ruleType` is the default challenge rule at click time (`u.ruleType || 'nineball'`).
   Suppressing `sagu-eat` means a peer challenging that user gets plain `sagu`. That may be the
   better default, but it is a product decision, not just an icon difference.

`challenge.js` already pauses the host page's presence while the sagu iframe is open, so the
handoff is intentional and the iframe's join is the frame worth keeping. That argues for the
generic "suppress unchanged" gate rather than a suppress-the-second-join rule.

The client already makes this same decision locally: `applyPresence` stores every join in the
users map but only calls `notifyListeners()` when `hasMeaningfulChange` says so. Suppressing at
the server therefore does not change what a peer's map holds or when it re-renders — it only
removes the bytes, and the peer keeps the previous badge and `meta.ts` until the next frame that
does change something.

## Two event-level wins in the same minute

- Every departure emits two leaves. `presence_unsub` deletes the registry key and then calls
  `publish_leave` unconditionally. In the snapshot `5fq1130`, `user-50b8` and `2x21130` each
  appear twice at ~60 and ~64–75 bytes; `user-50b8` logs four lines for one departure. The
  client already ignores a leave for an unknown user, so one of each pair is pure egress. A
  short leave tombstone, or skipping the publish when the key is already gone, removes it.
- The handoff deletes the new entry. The sequence is auto-leave, `eat` join, `sagu-eat` join,
  1.6–1.8 seconds apart for the same userId, so peers watch the user vanish and return.
  Suppressing the redundant join only helps if the stale-leave race is fixed first.

## Implementation shape

Keep the current registry as the source of truth and diverge only at fanout:

1. In `publish()`, read the previous body from `presence_live` **before**
   `updatePresenceRegistry` overwrites it (the heartbeat path already reads it; the join path
   does not).
2. Store the enriched full body as today.
3. Forward a rewrite of it: full payload, `meta` reduced to `{"t": ...}`, or nothing at all when
   nothing meaningful changed.
4. Leave `/api/online/presence` untouched, since it reads the registry, not the frame.

Do not move identity out of the frame piecemeal; either the frame keeps full payload with lean
meta (safe today), or the frame becomes sparse and the client learns to merge (later, once the
fleet is known).

## Verifying on the usage page

- `p:join` bytes per message in the NCHAN WEBSOCKETS table should drop from ~164–174 to ~97.
- `p:change` message count against the `/api/presence/heartbeat` call count shows how often a
  heartbeat really fans out; a two-client ping-pong on one userId shows up here.
- `p:leave` versus `p:auto_leave` prices the duplicate-leave fix.
- `presence_sub` / `presence_unsub` are the fanout multiplier. `totals.meta` already exists in
  `/api/net/history` but is not rendered as a row, and it is one copy, not `× N`, so compare it
  against `presence.out / subscribers`.

## Out of scope

- Shortening `meta.t` (base36 or seconds). Saves a few bytes for a spec change.
- Binary or positional presence encoding.
- Payload deltas before the client merge and a null-clear convention exist.
