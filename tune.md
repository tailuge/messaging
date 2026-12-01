# Trimming presence fanout

Status: the server side is implemented behind a build-time switch, `PRESENCE_ELIDE` in
`docker/Dockerfile` (default `0`, current behaviour; `--build-arg PRESENCE_ELIDE=1` or
`PRESENCE_ELIDE=1 npm run docker:start` for the elided fanout). The client merge is **not**
implemented, so mode `1` must not serve a lobby page yet. Numbers come from the 58 second lobby
snapshot (7 joins, 6 leave lines), `Buffer.byteLength` on representative frames, and frames
captured out of a container in both modes.

One change, one deploy: the server keeps sending the same frame shape but **omits the fields whose
values already match the frame it holds**, and the client **updates the record it already has**
instead of replacing it. No new message type, no revision number, no second channel, no protocol
version to negotiate.

## Goal

Presence frames are the only channel where the cost is multiplied by every subscriber. After a peer
has seen a user once, most of each frame is the same bytes again: the whole `meta` block, the name,
the rule, the `options` blob. Send those once and patch the rest.

## Why this works

Three properties of the current system make an elided frame resolvable without any versioning:

1. **The server already holds the base.** `presence_live` stores the last enriched frame per user as
   `{f: firstSeen, b: body}`. Elision is a diff against `b`.
2. **Presence never replays.** `nchan_message_buffer_length 0`, so no subscriber can receive a
   frame without the ones before it. A peer that was not there for the first frame gets the record
   from `/api/online/presence`, which serves the stored full body.
3. **Every client re-seeds from the snapshot.** `join()` fetches it before draining buffered
   frames, and `MessagingClient.resumeSession()` calls `refreshSnapshot()` on reconnect and on tab
   visibility. A continuously-subscribed client applies every frame in order, so after any frame its
   record equals the registry body — which is exactly the base the next diff uses.

That is why a revision or a base field is not needed. It is also why the snapshot must keep storing
and returning the **full** body: elision happens only on the fanout.

## The rule

**Required fields are always sent:** `messageType`, `type`, `userId`, `userName`, and `meta.ts`.

**Every other field is elided when it matches the stored frame**, and sent when it does not. That
covers the payload optionals (`ruleType`, `opponentId`, `seek`, `tableId`, `arenaId`, `isSpectator`,
`isLeaving`, `options`, `custom`) and the `meta` fields.

**A field that was present and is now absent is sent as `null`**, and the receiver deletes it. This
is the one addition to plain match-elision, and it is unavoidable: `updatePresence({ tableId:
undefined })` drops the key, and "absent" in a frame must mean "unchanged", so leaving a table can
only be spelled `{"T":null}`.

**`meta.i`/`msgId` is excluded rather than elided.** It is freshly generated for every publish, so
it would never match, and nothing on the presence path reads it (`src/table.ts` uses it for table
replay dedup only; presence has no replay). 12 bytes per frame for nothing.

**A leave is never diffed.** The registry entry is deleted on leave, and the client's
`shouldIgnoreAutoLeave` needs both `meta.ts` and `meta.origin` on the leave frame. Leaves are
already the smallest frames (75 B, 33 B without `meta`).

**Nothing changed means nothing published.** An empty diff is the existing heartbeat suppression,
so the same routine replaces `presenceMeaningfullyChanged()` — which currently has to enumerate both
the canonical and compact spelling of every field, while a diff over the enriched body does not.

Because only optional fields can be elided, a received frame is still structurally a
`PresenceMessage`: the required fields are present and the stored record stays complete. No patch
type, no sparse public type.

## The one type change

`src/types.ts`, `Meta`:

```diff
 export interface Meta {
   ts: number
-  ua: string
-  ip: string
-  origin: string
-  method: string
-  country: string
+  ua?: string
+  ip?: string
+  origin?: string
+  method?: string
+  country?: string
   version?: string
   msgId?: string
 }
```

The type was already over-promising: `createIdMeta()` returns `{t, i}` only, so table frames never
carried `ua`/`ip`/`origin`/`method`/`country` at all. Nothing in TypeScript reads them off a
received message (the readers are the plain-JS client: `user-list.js` renders `meta?.ua`,
`meta?.version`, `meta?.origin`, `meta?.country`, `online-panel.js` filters on `meta?.country`,
`arena-view.js` and `dashboard.html` read the flag). `user-list.js` keeps working because the merge
keeps the values the record received on its first frame or from the snapshot.

## Bytes

Measured on the same `user-50b8` / `Gemma` / `tbl-9f2a` / `nineball` / 5-field `options` frame.
"Same frame today" is the full frame for that same state, which is what the server would publish
now.

| frame | today | elided |
| ------------------------------------------ | ----- | ------ |
| first frame for a user (nothing to elide)  | 260   | 260    |
| later: table joined (`T` only)             | ~260  | **87** |
| later: table cleared (`T:null`)            | ~245  | **81** |
| later: arena change                        | ~273  | **86** |
| later: name changed                        | ~260  | **73** |
| later: `options` replaced                  | 260   | **144** |
| later: nothing changed (never published)   | ~245  | —      |
| leave (never diffed)                       | 75    | 75     |

Two honest consequences:

- **The frame that creates a record is unchanged.** A new user's first frame has no previous frame
  to diff against, and that full frame is what peers need anyway (their record is the base for every
  later diff). Since joins are the bulk of the snapshot's traffic, the win is on the *change* frames,
  not on joins: read `presence.out.join` against `presence.out.change` before quoting a total.
- **The win scales with the constant part.** A table join costs 87 bytes instead of ~260 because it
  stops resending the name, the rule, the `options` blob and the whole `meta` block; a user whose
  state is mostly a long `options`/`custom` blob saves the most, and a change that touches `options`
  itself saves nothing.

`userName` being required costs ~15 bytes on every frame. That is deliberate: it is the field
`getUsersList()` sorts on, so keeping it present means a stored record can never be unrenderable and
there is no sparse type for callers to deal with.

## What the client must change

`src/lobby.ts`:

```ts
private applyPresence(msg: PresenceMessage): void {
  const existing = this.users.get(msg.userId)

  if (msg.type === 'leave') {
    /* unchanged */
  } else if (!existing) {
    // No base: impossible to trust an elided frame. The snapshot already covered
    // this user, so drop it rather than insert a partial record.
    if (!this.isJoining) this.scheduleRepair()
  } else {
    const merged = this.mergePresence(existing, msg)
    if (this.hasMeaningfulChange(existing, merged)) this.notifyListeners()
    this.users.set(msg.userId, merged)
  }
}

/** absent = unchanged, null = cleared; meta merges key by key. */
private mergePresence(prev: PresenceMessage, msg: PresenceMessage): PresenceMessage {
  const merged: any = { ...prev }
  for (const [key, value] of Object.entries(msg)) {
    if (key === 'messageType' || key === 'userId' || key === 'type') continue
    if (key === 'meta') { merged.meta = { ...prev.meta, ...value }; continue }
    if (value === null) delete merged[key]
    else merged[key] = value
  }
  return merged
}
```

Details that matter:

- **Joins merge too.** A second `join` from another page/session is a normal frame and the server
  would have elided its unchanged fields against the same record, so replacing on join is no longer
  safe.
- **`setUsers()` keeps replacing.** The snapshot is full, and it is the re-seed after any gap.
- **A dropped frame needs no revision check**, because the only way to miss one is a disconnect, and
  every disconnect path (`onReconnect` → `resumeSession`) refetches the snapshot. `scheduleRepair()`
  is just a coalesced `refreshSnapshot()` for the case where a frame arrives for an unknown user
  while settled.
- **`hasMeaningfulChange` runs on the merged record**, so an elided frame that changes something
  still notifies and a frame that changes nothing does not.
- **`shouldIgnoreAutoLeave` now measures from the last frame, not the join.** Merging meta keeps
  `meta.ts` fresh, so `existing.meta.ts` advances on every frame instead of staying at the join
  time. The grace window (250 ms) then compares the leave against the most recent frame. Frames are
  rare and every one that is published carries a real change, so this is acceptable — but if it
  ever bites, keep a `joinedTs` on the client and compare against that.
- **`hasMeaningfulChange` must treat `{}` and absent as equal** for `options`/`custom`: the lobby
  publisher sends `"o":{}` and the game publisher omits it, so a naive diff manufactures a change on
  every handoff. Normalise on both sides.

## Server shape

In `docker/nchan_meta.js`, `publish()` and `presence_heartbeat()`:

1. Read `presence_live` for this user **before** `updatePresenceRegistry` overwrites it (the
   heartbeat path already does; the join path does not).
2. Build the enriched full body as today.
3. Diff it against the stored body: drop equal keys, add `null` for now-absent keys, drop `i`.
4. Empty diff → store the new body for the TTL and return without publishing.
5. Otherwise store the full body and forward the elided one.

The registry keeps the full enriched body; only the frame is thinned. `getPresenceFrames()` and the
dashboard APIs need no change.

`meta.ts` is never diffed, only the fields after it: it is required on every frame, and the
client's join-buffer filter compares buffered frames against the snapshot with it. Two publishes
can land in the same millisecond, so "the timestamp changed" is not a safe test — that bug was
caught by the unit test for this change.

### The switch

```bash
npm run docker:start                     # ARG default 0: full frames, exactly as today
docker build --build-arg PRESENCE_ELIDE=1 -t tailuge/billiards-network:latest docker/
PRESENCE_ELIDE=1 npm run docker:start     # same, through the script
```

The Dockerfile rewrites the `const PRESENCE_ELIDE = 0;` line and greps the result, so an invalid
ARG fails the build instead of silently shipping the default. Nothing else differs between the two
images, and mode 0 takes no extra work on the request path (`previous` is only read when the switch
is on). Building `0` again is a complete rollback.

The `Meta` fields this depends on (`ua`, `ip`, `origin`, `method`, `country`) are optional in
`src/types.ts`; the type was already wrong for table frames, which carry only `ts` and `msgId`.

Verified in a container, same four publishes, one per state:

| mode | frames | sizes |
| ---- | ------ | ----- |
| `1` | 3 of 4 (repeat suppressed, `204`) | 121 B full, then 81 B with only `A`, then 76 B with `"A":null` |
| `0` | 4 of 4 | 122–136 B, every frame full with `meta.i` and no `null` |

In both modes `/api/online/presence` kept serving the complete record (`T`, `meta.c`, `meta.i`,
`meta.f`), which is the invariant the elision depends on.


```js
function elidePresence(previous, next) {
  const out = {};
  for (const key in next) {
    const value = next[key];
    if (key === "meta") {
      const meta = {};
      for (const mk in value) if (mk !== "i" && !sameValue(previous.meta && previous.meta[mk], value[mk])) meta[mk] = value[mk];
      if (!isEmptyObject(meta)) out.meta = meta;
    } else if (!sameValue(previous[key], value)) out[key] = value;
  }
  for (const key in previous) {
    if (key === "meta" || key === "i") continue;
    if (!(key in next)) out[key] = null;
  }
  return Object.keys(out).length ? out : null;
}
```

`messageType`, `type`, `userId` and `userName` stay in `out` unconditionally (the client overwrites
them with the same values, and `userName` may legitimately change). Keys are whatever the publisher
used, so the diff is spelling-agnostic; guard the one case where the stored body and the new one use
different spellings (`messageType` vs `m`) by sending that frame full.

The same routine is generic over flat JSON and belongs outside the presence handler. It must be
wired up for presence only: table channels retain 3000 messages for 24 h and replay from the oldest,
so a late joiner would receive an elided frame with no base. A table delta needs the table bootstrap
to move off the channel buffer first.

## Deployment

One deploy of the server and the client together: after this, the wire is elided, and a client that
still replaces records renders missing flags, badges and names until the next full frame. An open tab
on a cached bundle shows the same thing until it reloads, so ship the bundle and the container in the
same release.

## Verifying on the usage page

- `presence.out` per subscriber, before and after, is the only honest end-to-end figure.
- `presence.out.change` bytes per message should drop from ~245–275 to ~75–90; `presence.out.join`
  stays full-sized, because a join is the frame that creates a record.
- `p:change` count against `/api/presence/heartbeat` calls shows how many heartbeats still fan out.
- `p:leave` versus `p:auto_leave` again prices the duplicate-leave fix below.

## Duplicate leaves

Independent and still worth fixing: every departure emits two leaves. `presence_unsub` deletes the
registry key and then calls `publish_leave` unconditionally. In the snapshot `user-50b8` and
`2x21130` each appear twice at ~60 and ~64–75 bytes, and `user-50b8` logs four lines for one
departure. The client already ignores a leave for an unknown user, so one of each pair is pure
egress.

Implemented in `docker/nchan_meta.js`: both leave paths (`publish()` for the page's own leave and
`publish_leave()` for the auto-leave) call `leaveAlreadyPublished()`, which remembers the last leave
per user (an `l:` key with a 5 s TTL) instead of inferring it from the registry. The second frame is
dropped whichever side sends it first, and a leave whose registry entry expired is still published.
A join clears the marker, so a real second departure is never mistaken for a duplicate.
`presenceCount()` counts only `u:` keys, so the markers do not inflate the online count.

## Out of scope

- Eliding frames on table channels (blocked on moving the table bootstrap off the channel buffer).
- Deep diffs inside `options`, `custom` and `seek`; they are sent whole when they change.
- Positional or binary encoding.
- A revision number or base field: unnecessary while presence has no replay and every reconnect
  re-seeds from the snapshot.
