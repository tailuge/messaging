# Plan: minimal leave frames on the presence channel

## Why

Measured on the production instance over 17.6 h (`/api/net/history`, `/api/stats`):

| channel        | in     | out (after fanout) | fanout |
| -------------- | ------ | ------------------ | ------ |
| presence/lobby | 826 KB | 31.6 MB            | 38×    |
| table/*        | 3.7 MB | 7.8 MB             | 2.1×   |

Presence is 80% of all channel egress and the only channel where fanout multiplies
traffic: 826 KB in becomes 31.6 MB out. Table egress is smaller and almost entirely
input-driven — 3.7 MB in becomes 7.8 MB out — so shaving table frames cannot move more
than that secondary doubling. This plan therefore touches the presence channel only
and leaves table frames exactly as they are.

Within presence, 11,188 frames were fanned out over the window (7,855 presence
publishes + 3,333 server auto-leaves), of which **5,899 are leaves** (2,566 client
leaves + 3,333 auto-leaves, 53%). Injected meta averages ~55 B per presence frame
(804 KB total pre-fanout across 33 k publishes), so leaves are the largest message
class on the busiest channel and roughly half of each leave frame is metadata no
consumer reads.

Leaves are also the lowest-risk thing on that channel: a leave frame's only meaning
is "delete this user", and the one field a client consults is the auto-leave grace
timestamp.

## Scope

In:

- presence **real leave** — `Lobby.leave()`, currently the user's whole presence record
- presence **auto-leave** — `presence_unsub`, currently carries a dead UA string

Out:

- table frames of any kind, including table auto-leave (`table_unsub`) — unchanged
- join and status-update meta, the `presence_live` registry merge, and client-side
  meta merging. Those belonged to the previous plan; dropping them removes the
  snapshot/merge machinery and the deploy-ordering constraint.

## Target frames

Real leave (`Lobby.leave()`), compact wire form:

```json
{ "u": "user-1", "t": "l", "m": "p", "meta": { "t": 1733000000000 } }
```

was `{...currentUser, type:"leave"}` — userName, tableId, arenaId, ruleType, seek,
options and custom included, plus full `u/o/c/y/v` meta. `options`/`custom` alone are
hundreds of bytes on a game page.

Presence auto-leave:

```json
{
  "m": "p",
  "t": "l",
  "u": "user-1",
  "meta": { "t": 1733000000000, "o": "internal" }
}
```

was `meta:{t,i,u:"nchan-auto-leave",o:"internal"}` — the UA label is read by nothing
and `i` is not consumed on the presence channel (retention is 0, so there is no replay
to dedup).

Table frames stay as they are, in both their normal and auto-leave form.

## Changes

### Client

1. `src/lobby.ts` `leave()` — publish `{ type: "leave", userId: this.currentUser.userId }`
   instead of `{ ...this.currentUser, type: "leave" }`.
2. `src/nchanclient.ts` `publishPresence()` — widen the parameter to accept the narrow
   leave form (`{ type: "leave"; userId: string }`) alongside
   `Omit<PresenceMessage, "messageType">`, so the call typechecks without inventing a
   second publish method. Keeping one method matters: `test/lifecycle-unit.spec.ts`
   and other mocks index `publishPresence.mock.calls` (e.g. `[2]` is the resumed join),
   so a new `publishLeave` would shift every mock conversation.
3. No wire change: `encodeWire` already maps `type:"leave"` → `t:"l"` and `userId` → `u`.

### Server (`docker/nchan_meta.js`)

4. `publish()` — classify the frame once (a single `JSON.parse` at the top, reused by
   the legacy-heartbeat check) and pick the meta:
   - presence leave (`m:"p"`/`messageType:"presence"` with `t:"l"`/`type:"leave"`) →
     `{ t: Date.now() }`. This skips `buildMeta()` entirely, which also skips the
     `ip_cache` read-modify-write and any cold `country.is` fetch, and skips
     `createMessageId()`, `reduceUA`/`reduceOrigin` and `extractClientVersion`.
   - table channel → `createIdMeta()` (unchanged)
   - everything else → full `buildMeta()` (unchanged)
5. `publish_auto_leave()` — replace the `compact` boolean with an explicit `meta`
   argument so each caller states its own shape:
   - `presence_unsub` → `{ t: Date.now(), o: "internal" }`
   - `table_unsub` → `createIdMeta()` — the canonical form it already sends today, so
     table output is byte-for-byte unchanged.

   Drop `createMessageId()` from the presence auto-leave path (saves a shared-dict
   `incr` per disconnect); the table path keeps it.

## Invariants

- **`o:"internal"` stays on presence auto-leaves.** `Lobby.shouldIgnoreAutoLeave()`
  suppresses an auto-leave that arrives within the grace window of a fresh join by
  checking `meta.origin === "internal"`. Without it, a reconnect race starts deleting
  live users.
- **Real leaves must not claim `origin:"internal"`.** Absent `origin` already takes
  the delete branch (`undefined !== "internal"`), which is the intended behaviour.
- **`presence_leave_total` still increments.** It keys off `t:"l"`/`type:"leave"` in
  the request text, which the slimmed client frame still carries.
- **Key order in server-built frames is unchanged**, so
  `docker/autoleave-check.mjs`'s `{"m":"p","t":"l","u":"autoprobe"` substring still
  matches.

## Risk

This is **not** a server-only change: it is two independent halves.

- **Server half alone** (`docker/nchan_meta.js`) trims meta on every presence leave,
  including all 3,333 server-built auto-leaves, and skips the `ip_cache`/UA/version
  work. It cannot shrink the real-leave body, because that body is the client's
  request payload and is forwarded as-is.
- **Client half alone** (`src/lobby.ts`) stops sending the user record, which is where
  the variable cost lives — a few bytes in the lobby, hundreds on a game page that
  has `options`/`custom` set — but an old server re-adds the full meta.

Both are backward compatible with each other (an old server re-adds full meta; old
clients never read the dropped fields), so either order ships safely — do the server
half first for the immediate meta saving. Note the client half reaches users through
the `docker/html/lobby.js` bundle and the published package (`npm run build`), so it
rides a client deploy rather than the image's nginx config.
No table code path is touched, so table replay dedup and `onOpponentLeft` are unaffected
by construction.

Consumers audited:

- `Lobby.applyPresence()` leave branch reads `userId`, `type`, `meta.origin` (grace
  check only) and `meta.ts`.
- `updatePresenceRegistry()` needs `userId` and the type only; a leave deletes the
  `presence_live` key, so the `/api/online/presence` snapshot is unaffected.
- `clearChallengesFrom(userId)` — needs `userId`, kept.
- `updateChallengeRegistry()` exits early unless the body contains `"m":"c"`.
- No client renders anything from a leave frame's `userName`/`tableId`/`options`.

## Expected saving

Leaves are 53% of presence frames and currently ~92–170 B each; the targets above are
~45–62 B. That should cut `presence.out` by roughly a quarter — about 10 MB/day off
the measured ~42 MB/day — with `meta` injected bytes falling by ~350 KB per 17.6 h
pre-fanout. Table egress is expected to stay flat, as it is deliberately untouched.
Estimate to be confirmed, not a promise.

## Verification

- Unit (`test/nchan-meta-unit.spec.ts`): a presence leave publish yields `meta` with
  only `t`; a join still yields the full set; presence auto-leave is `{t,o}`; a table
  publish and a table auto-leave still yield the canonical `{t,i}`.
- Jest: `test/messagingclient.spec.ts` leave/opponent-left flows,
  `test/presence-dedupe.spec.ts` ("notify on join and leave"), `test/lostchallenge.spec.ts`
  (held offers cleared when the challenger leaves), `test/nchanclient.spec.ts` auto table
  leave (should pass untouched — it guards the table path staying as it is).
  `test/wire.spec.ts` is unaffected (leave mapping already covered).
- Shell: `docker/testnchan.sh` — "online presence snapshot drops a user on leave",
  "Counters: compact presence leave increments presence_leave_total", and
  "Auto-leave on disconnect is compact" must stay green; tighten
  `autoleave-check.mjs` to also assert the presence frame contains no
  `"u":"nchan-auto-leave"`.
- Live: publish a leave by hand and check the subscriber frame is
  `{"u":"…","t":"l","m":"p","meta":{"t":…}}`; confirm the user disappears from
  `/api/online/presence` and the lobby list.
- Bandwidth: compare `totals["presence.out"]` and `totals.meta` from
  `/api/net/history` over an hour before and after.
