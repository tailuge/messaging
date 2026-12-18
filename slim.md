# Presence channel: drop the message id and default origin on the wire

Status: done.

## Goal

Presence downlink frames do not carry:

- `meta.i` (`msgId`): presence has no replay dedup; only table messages use it.
- `meta.o` when it is the default own-site origin (`"/"` or empty).

Absence of `o` means `"/"` on every presence frame and snapshot. Origin,
country, city and every other meta field stay as they are.

The server registry keeps the full frame, including `meta.i` and `meta.o`, for
TTL, sweep and elision. Elision works on the outgoing copy only.

## Server side (`docker/nchan_meta.js`)

- `isDefaultOrigin(origin)` is true for `undefined`, `null`, `""` and `"/"`.
- `elidePresence(previous, next)` does not diff `meta.o`:
  - a non-default origin is included on every frame, even when unchanged;
  - a default origin is omitted;
  - a change between default and non-default counts as a change, so a frame is
    still sent when origin changes back to `"/"`.
- `elideWireMetaFrame(frame)` deletes `meta.i`, `meta.t`, `meta.ts`, and
  `meta.o` when it is the default origin. It deletes `meta` if empty.
- `elidePresenceWireMeta(body)` parses the body and applies
  `elideWireMetaFrame`. It runs before every presence-channel publish:
  - `publish()` for `/publish/presence/lobby`;
  - `presence_heartbeat()`;
  - `publish_auto_leave()` for the presence branch;
  - `heldOffersFor()`.
- `presenceSnapshotFrame()` drops `meta.i`, `meta.t`, `meta.ts`, and a default
  `meta.o`. A non-default origin stays.
- Table frames are unchanged. Table code reads `meta.origin === "internal"`.

## Client side (`src/lobby.ts`)

- `handlePresenceUpdate()` sets `meta.origin = msg.meta?.origin ?? "/"` on every
  presence frame. A frame without `o` therefore resets a previous external
  origin to `"/"`.
- `setUsers()` sets the same default for snapshot users.
- No display change was needed. `user-list.js` passes `u.meta?.origin ?? ""` to
  `getEmoji`; the default now gives `"/"`.

## Tests

- `test/nchan-meta-unit.spec.ts`:
  - presence join, heartbeat, held offers and snapshot omit `i` and default `o`;
  - non-default `o` stays on first frames, later frames and snapshots, even when
    unchanged;
  - origin is not diffed: default stays absent, external is always sent, and
    external → `"/"` sends a frame without `o`;
  - registry keeps `i` and `o`;
  - table elision is unchanged.
- `test/presence-elide.spec.ts`:
  - absent origin resets to `"/"`;
  - present non-default origin is kept;
  - first frame and snapshot default origin to `"/"`.
- `test/nchanclient.spec.ts`: presence frames carry no `msgId`.

## Verification

- Prettier check: passed.
- `npm run lint`: passed.
- Focused Jest suites (`nchan-meta-unit`, `presence-elide`, `wire`): 128/128
  passed.
- `nchanclient.spec.ts` presence subscribe test: passed.
- `npm run build:all`: passed. Image rebuilt, container ready on port 80,
  `CLIENTVERSION` bumped `1796 → 1797`.

## Known limits

- Presence frames from an old server that still sends `o: "/"` are handled by
  the client: the value is `"/"`, so display is unchanged.
- A diff frame from an old server that omits an unchanged external `o` would
  reset origin to `"/"` on the new client. Server and client ship together.
