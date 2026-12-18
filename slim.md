# Presence channel: drop the message id on the wire

Status: done.

## Goal

Presence-channel frames do not carry `meta.i` (`msgId`). Presence has no replay
dedup: only table messages use `msgId` (`src/table.ts`). Origin, country, city
and every other meta field stay as they are.

The server registry keeps `meta.i` as before. The elision works on the outgoing
copy only, at the send boundary.

Scope note: an earlier draft also elided `meta.o === "/"` and `meta.c === "KR"`
and filled them back in the client. That was rejected. Only the `i` change is
kept. The client (`src/lobby.ts`, `src/client/dashboard.html`) is untouched.

## Server side (done)

In `docker/nchan_meta.js`:

- `elideWireMetaFrame(frame)` deletes `meta.i`, `meta.t` and `meta.ts`, then
  deletes `meta` when it has no keys left. It works on the outgoing copy only.
- `elidePresenceWireMeta(body)` parses the JSON body and returns it unchanged
  on any error or when `meta` has none of `i`, `t`, `ts`. Otherwise it returns
  `JSON.stringify(elideWireMetaFrame(frame))`.

It replaces `stripPresenceMetaTime` on presence paths and is called before every
`internalPublish` for presence-channel frames:

- `publish()` for `/publish/presence/lobby` (join, update, challenge, chat).
- `presence_heartbeat()`.
- `publish_auto_leave()` for the presence branch only.
- `heldOffersFor()` (challenge offers replayed on join).

Table frames are not changed. They keep `meta.i` for replay dedup.

`presenceSnapshotFrame()` already drops `meta.i`, `meta.t` and `meta.ts`, so it
needed no change. Origin, country and city stay there too. The registry keeps
the full frame, including `meta.i`, for TTL and sweep.

## Client side (done — no change)

No client update was needed. No presence client reads `meta.i` or `meta.msgId`.
`elidePresence` already drops `i` from diff frames and the snapshot drops it, so
clients already handle frames without it. `wire.ts` keeps the `i` ↔ `msgId`
mapping; an absent key stays absent.

## Tests (done)

- `test/nchan-meta-unit.spec.ts`:
  - presence join, heartbeat and snapshot wire frames have no `i`;
  - origin and country stay on the wire (join with `"/"` and `"KR"` keeps both);
  - the registry keeps `meta.i`;
  - snapshot stored frame keeps `i`;
  - table elision stays unchanged.
- `test/nchanclient.spec.ts`: presence frames received over the channel carry
  no `msgId`.
- `test/presence-elide.spec.ts`: defaults tests removed; only the existing
  diff-merge tests remain.

## Verification (done)

- `npx prettier --check` on changed files: passed.
- `npm run lint`: passed.
- Focused Jest suites (`nchan-meta-unit`, `presence-elide`, `wire`): 122/122
  passed.
- `nchanclient.spec.ts` presence subscribe test: passed.
- `npm run build:all`: passed. Image rebuilt, container ready on port 80,
  `CLIENTVERSION` bumped `1795 → 1796`.

## Known limits

- Presence meta in the client still has its pre-existing behavior: absent keys
  stay absent. No default fill is added.
- Challenge offers replayed on join also lose `meta.i`; presence has no dedup
  that uses it.
