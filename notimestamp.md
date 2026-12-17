# Presence channel: no timestamp on the wire

## Proposal

The server keeps `meta.t` for its own use (presence registry TTL, sweep, diffing
and elision), but does not send it to clients. Every message on the presence
channel (presence, challenge and chat) and the `/api/online/presence` response
carry no server time. A client that needs a stamp uses `Date.now()` when it
receives the message.

The client stamps each presence message with `Date.now()`, including users
expanded from the slim `?s=1` snapshot and snapshot records. There is no clock
comparison between client and server.

## What the server still uses `meta.t` for

- Registry expiry (`presence_live`, 130 s TTL).
- The sweep that drops stale entries.
- Frame diffing and elision (`elidePresence`): a frame is sent only when a field
  changed. The timestamp itself is not a change.
- `/api/presence/heartbeat` updates.

None of these need the timestamp on the wire. Strip `meta.t`/`meta.ts` only
from the outbound frame and the snapshot copy; the stored registry body keeps
it.

## What is not affected in `lobby.html`

- No lobby UI reads presence `meta.ts`. `online-panel.js` and `user-list.js`
  read `meta.country`, `meta.city`, `meta.version` and `meta.origin`.
- `hasMeaningfulChange` in `src/lobby.ts` ignores `meta.ts`, so an arrival stamp
  does not cause extra notifications.
- `mergePresence` copies `meta` forward; the value of `ts` has no effect.
- The snapshot content itself is unaffected.
- Slim snapshot (`?s=1`): `expandSlimNames` no longer reads the snapshot `ts`
  field. Each expanded user gets `meta: { ts: Date.now() }` when the client
  receives the snapshot, the same way live messages get their stamp.
  `fetchPresenceSnapshot` no longer returns a server `ts`.

## New assumption

New messages arrive after the snapshot. No live presence frame is received
before the snapshot has been applied.

## What breaks

The join-buffer gate in `src/lobby.ts:201` compares presence time:

```ts
if (snapshot && (msg.meta?.ts ?? 0) <= snapshot.ts) continue;
```

`join()` subscribes, publishes its own presence, buffers live frames while
joining, fetches the snapshot, applies it, and then drains the buffer. The gate
drops buffered frames that the snapshot already reflects, so an older live frame
cannot overwrite or resurrect state that has since left.

With no server time, both sides of the comparison come from `Date.now()` at
receipt. Every buffered frame arrived before the snapshot was applied, so
`frameStamp <= snapshotStamp` is always true and all buffered frames are
dropped.

Under the new assumption there are no buffered frames to lose. Every new message
arrives after the snapshot and goes through the normal apply path. The gate is
not needed: remove it and apply buffered frames, if any, in arrival order.

The old gate still breaks the slim snapshot: it relied on the server `ts` in the
snapshot and on live frames. With both removed, the comparison has no valid
server time to use.

## Fix direction

Remove wall-clock time from the join path.

- Drop the gate and apply buffered frames in arrival order. The channel is
  ordered and live-only, and merging is idempotent.
- Stamp each received message with `Date.now()` in the client, including slim
  snapshot entries; do not use a snapshot timestamp.
- Remove `ts` from the `/api/online/presence` response and from
  `fetchPresenceSnapshot`'s return shape.

## Tests to update

- `test/slim-presence.spec.ts`: remove the expectation for the snapshot `ts`
  and snapshot-stamped `meta.ts`; assert a local `Date.now()` stamp on expanded
  users.
- `test/nchan-meta-unit.spec.ts`: the snapshot tests currently assert
  `typeof plainBody.ts` and `typeof slimBody.ts` are numbers; assert `ts` is
  absent instead.
- `test/settle.spec.ts`: remove or replace the timestamp-gate test ("drops
  buffered frames the snapshot already reflects, applies newer ones") and drop
  `ts` from the fake snapshot objects.
