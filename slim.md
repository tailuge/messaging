# Slimming the presence snapshot

Candidate field trims for `GET /api/online/presence` (`online_presence_api` in
`docker/nchan_meta.js`, `getPresenceFrames()` for the array). Every **Drop** row
is implemented, dropped by `presenceSnapshotFrame()` at the response boundary:
`t`, `meta.i`, `meta.t`, empty `T`/`A`/`o`, and (in the handler's envelope)
`ttl`. Only the **Keep** rows remain, each with a client reader that needs it.

## The shape

One response is `{ ts, users[], challenges[] }`; each entry in `users` is the user's last
published presence frame, stored verbatim in the `presence_live` dict. Two small users:

```json
{"m":"p","t":"h","u":"17-4g2x","n":"17","r":"sagu-eat","o":{},"T":"","A":"",
 "meta":{"t":1796629452008,"i":"10","u":"Win Chr","o":"/","c":"KR","y":"Wŏnju"}}
{"m":"p","t":"h","u":"user-o78t","n":"Anon-한","T":"","A":"",
 "meta":{"t":1796629386937,"i":"l","u":"Chr Chr","o":"/","c":"KR","y":"Incheon"}}
```

The examples are the stored form; the served copy drops `t`, `meta.i`, `meta.t`
and any empty `T`/`A`/`o` (both wire spellings are trimmed: `T`/`tableId`,
`A`/`arenaId`, `o`/`options`, because the registry stores whatever the publisher
sent). The lobby
(`src/lobby.ts` `setUsers` → `src/client/user-slot-manager.js` → `user-list.js`) is the main
consumer; `docker/html/dashboard.html` is the other.

## Per field

| Field | Verdict | Why |
| --- | --- | --- |
| `m` | Keep | Semantically redundant (the array is all presence), but `src/wire.ts` `decodeWire` picks the role table from `parsed.m`; without it `u`/`n`/`e` stay compact and `setUsers` keys the map on `undefined.userId`. The live fanout frame drops it instead and the client restores it from the subscription (see *Fanout* below). |
| `t` | **Drop** (implemented) | Nothing reads it on a snapshot. `applyPresence` only tests `type === 'leave'`, and a leave never reaches the registry. Join-vs-heartbeat is a transport event, not state. Must stay on the stored body and on live frames (`PRESENCE_REQUIRED`). Dropped with the canonical `type` spelling by `presenceSnapshotFrame()`. |
| `T` / `A` when `""` | **Drop when empty** (implemented) | Required in the *publish* protocol: `Lobby.presenceFrame()` always carries them, because `presenceEmpty()` treats `null`/`undefined`/`false` as the same nothing and a `null` clear gets swallowed. Every snapshot reader is truthiness-based, so an omitted key reads identically. Both spellings are trimmed, and `null` counts as empty too. The live first frame is trimmed as well — see *First frame* below. |
| `o` when `{}` | **Drop when empty** (implemented) | Same as above: read only when it has content (`getEmoji`'s `options = {}` default and `options?.tableSize`, the spectate URL's falsy `appendOptions`; `activeGames` does not touch it). Both spellings are trimmed. |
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

## Empty `T`/`A`/`o` and the client

Both spellings are projected away at snapshot build, and `presenceEmpty()` decides
emptiness, so a `null` clear is trimmed alongside `""`/`{}`. No client reader needs
a change. One nuance: `Lobby.hasMeaningfulChange()` compares exact values
(`tableId !== tableId`, `JSON.stringify(options)`), so the first live frame that
carries `""` or `{}` for a user whose snapshot entry omitted it counts as a change
and re-renders that user once. Fanout elision omits unchanged `T`/`A`/`o` anyway,
so in practice that frame is a real transition (leaving a table) and the merged
record matches again afterwards.

Covered by `test/nchan-meta-unit.spec.ts` ("snapshot drops empty table, arena and
options but the stored frame keeps them"), which also pins the stored body.

## Constraint: project at build time, never at write time

`getPresenceFrames()` returns the parsed registry entries themselves, and those same entries are
the elision diff base (`presencePreviousBody` → `parsePresenceEntryFrame`) and the source for
`presenceBodyTs()`. Trimming in `updatePresenceRegistry()` would break `presenceSpelling()`
(which keys off `m`), the timestamp lookup, and the required-key base, degrading elision to full
frames for every user. Any trim has to be a projection onto a copy at snapshot build.

## Size reality

The implemented drops (`i`, `t`, `meta.t`, and empty `T`/`A`/`o`) save roughly 65 bytes of ~340 per user —
~0.7 KB on an 11-user sample, ~19% raw. `noteApiOut()` counts pre-gzip bytes and nginx gzips JSON at
`gzip_comp_level 6` over near-identical objects, so the wire saving is much smaller than the raw
figure and `/api/net/history` + `usage.html` would overstate it.

The real wins are `JSON.parse`/allocation per user on the client (it currently round-trips each
entry through `stringify` + `decodeWire` + `parse`), the `JSON.stringify` work in the handler,
and dropping `meta.i`, which the project has already declared noise. The first two get a
light-touch fix in the projection section below, once it is built.

## Fanout: drop `m` from presence frames

**Status: implemented.** The sections above are about the snapshot and keep `m`; this
is the other direction, on the live lobby channel.

`"m":"p",` is 8 bytes on every frame fanned out to every lobby subscriber. On
`/subscribe/presence/lobby` the channel already identifies presence: challenges carry `"m":"c"`
and chat `"m":"m"`, so an absent coded type means presence. Dropping `m` at the fanout and
restoring it on receipt is behaviourally identical, provided the strip lands after the frame has
been used server-side and before it reaches Nchan.

### Server: one strip, in `internalPublish()`

All three presence fanout routes end in `internalPublish()` (`docker/nchan_meta.js:1069`):
`publish()` (`:1202`), `publish_auto_leave()` (`:1289`, reached from `flushExpiredLeaves()` at
`:450`; `presence_unsub` only calls `deferLeave`) and `presence_heartbeat()` (`:2228`, changed
heartbeats). That is the latest point before nginx hands the body to the Nchan publisher, and the
only one a future route cannot forget.

```js
async function internalPublish(path, method, body) {
  if (typeof body === "string" && path.indexOf("/publish/presence/") !== -1) {
    body = body.replace('"m":"p",', "");
  }
  ...
}
```

- No `JSON.parse`/`JSON.stringify`: a plain string replace, so nothing is re-encoded and key
  order, escaping and `meta` are untouched.
- The presence-path guard leaves table publishes (and their 3000-frame replay buffers) alone.
- The match includes the coded value, so `"m":"c"` and `"m":"m"` published to the same endpoint
  survive; `publish_auto_leave`'s canonical table leaves are on a different path anyway.
- Accepted miss: an `m` that is the last key (no trailing comma) keeps its 8 bytes. In practice
  the coded form has `m` first — `encodeWire` writes `messageType` first and `elidePresence`
  builds from `PRESENCE_REQUIRED` — so this covers the real traffic.
- Ordering is automatic: `updatePresenceRegistry()` stores the unstripped body and
  `elidePresence()` diffs against that stored frame before `internalPublish()` runs, so
  `presenceSpelling()`, the required-key base and `presenceSnapshotFrame()` are unchanged. A
  heartbeat still refreshes a frame elision can read, and the snapshot still serves `m`.

One consequence: `notePublishBytes()` runs at the three call sites, before the strip, so
`presence.out`/`t:total` keep counting bytes that no longer leave. Accepted — making the number
exact would mean duplicating the strip or returning a length from `internalPublish`, and the
metric is an estimate already.

### Leaves: drop `meta.o` rather than shortening it

`flushExpiredLeaves()` builds the presence auto-leave meta as `{ t: now, o: "internal" }`
(`docker/nchan_meta.js:450`), so every leave carries `,"o":"internal"` — 15 bytes. Shortening the
value to `"i"` saves 7; omitting `o` saves all 15 and adds no new magic value to match up in a
caller.

Nothing reads a presence leave's origin:

- `Lobby.applyPresence()` deletes the user on `type === "leave"` (`src/lobby.ts:553-558`), so no
  renderer sees the frame; `getEmoji()` reads `meta.origin` only for a listed user
  (`src/client/user-list.js:198`, `:233`).
- The frame never reaches `presence_live` or `/api/online/presence`, so the dashboard cannot see it
  either.
- The guard that did distinguish a server auto-leave from a page's explicit leave
  (`Lobby.shouldIgnoreAutoLeave`) was removed with `meta.t`; the surviving equivalent is table-only
  (`src/table.ts:529-530`), and `table_unsub` keeps `origin: "internal"` on table leaves
  (`docker/nchan_meta.js:1338`) because that check is live.

So the presence call becomes
`publish_auto_leave(r, "/internal/publish/presence/lobby", { m: "p", t: "l", u: userId }, { t: now })`.
`meta.t` stays: the join-buffer cutoff (`(msg.meta?.ts ?? 0) <= snapshot.ts`, `src/lobby.ts:201`)
and the sweep's `lastSeen` comparisons use the server stamp. This is a source-side change in
`flushExpiredLeaves()`, independent of the `internalPublish()` strip, and both ship together.

An explicit leave still carries whatever `buildMeta()` wrote for the page's own request, so only
the server-generated frame loses `origin`, and only that frame has no reader for it.

### Client: restore on receipt, before the existing decode

The subscription knows the channel, so it supplies the default and `decodeWire` stays
context-free everywhere else:

- `subscribePresence()` (`src/nchanclient.ts:270`) passes `assumePresence: true` to the private
  `subscribe()`; `subscribeTable()` does not.
- `socket.onmessage` (`:401`) becomes `onMessage(decodeWire(raw, assumePresence))` — the one line
  that sees every frame, before role-key expansion and before the `Lobby`/`Table` handlers.
- `decodeWire(raw, assumePresence)` (`src/wire.ts:197`) parses, and when the object has neither
  `m` nor `messageType` it sets `messageType = "presence"` on the copy it hands to
  `decodeWireValue()`. Existing compact and canonical frames — and any frame that still carries
  `m` — take exactly the path they take today, and a table frame never sees the flag.

No public signature changes: `Lobby`, `Table`, `setUsers`, `onUsersChange` and the snapshot path
are untouched, and `fetchPresenceSnapshot()` needs no change because the snapshot keeps `m`.
`recordedMessages` (`:143`) decodes without the flag, so presence frames lose `messageType` in
that debug view only.

### Cost

8 bytes × subscribers per fanned presence frame, uncompressed (WebSocket frames are not gzipped).
Measured fanout was 7 subscribers (`minbandwidth.md`), so ~56 B per publish, on a path now limited
to joins, state changes, changed heartbeats and auto-leaves. An auto-leave drops a further 15
bytes for `meta.o` (above) on a frame that is otherwise only `t`/`u`. The saving is small; the
reason to do it is that the channel makes `m` redundant and nothing reads `o`, not the bytes.

### Tests

- `test/nchan-meta-unit.spec.ts`: fanned frames from all three routes (`publish` join/change,
  auto-leave, changed heartbeat) carry no `"m":"p"`; the stored `presence_live` entry and
  `/api/online/presence` still do; a challenge and a chat publish still carry theirs; a body with
  `m` last keeps it (pins the accepted miss).
- `test/wire.spec.ts`: `decodeWire(strippedPresence, true)` equals the canonical record; the same
  input without the flag is unchanged (the table-channel guard); a frame that still has `m`
  decodes identically with the flag.
- `docker/autoleave-check.mjs` and the matching `testnchan.sh` case: expect
  `{"t":"l","u":"autoprobe"` — no `m`, no `meta.o` — and still `"meta":{"t":`.

## First frame: drop empty `T`/`A`/`o` from the presence fanout

**Status: implemented.** The snapshot projection above drops these too; this is the live channel.

`Lobby.presenceFrame()` always carries `tableId`/`arenaId` so an explicit clear can be expressed,
and `elidePresence()` treats `""`, `null` and an absent key as the same nothing. The first frame
of a session has no stored base at all, so an empty value has nothing to clear:
`trimFirstPresenceFrame()` drops it, reusing `PRESENCE_EMPTY_TRIM_KEYS` and `presenceEmpty()` from
the snapshot projection.

- Only the whole-frame path is trimmed: `previous === null`, in `publish()` and in
  `presence_heartbeat()`. A diffed frame keeps an empty `T`/`A`, because it is there precisely
  because it differs from a real id — that is the clear. The spelling-mismatch fallback keeps it
  too: a record exists, in the other spelling.
- A real id always rides, and `meta` is untouched. `meta.i` and `meta.v` only ever appear on this
  frame and `elidePresence()` drops both, so the trim is deliberately not a trip through it.
- No client change: `applyPresence()` builds the row from the frame when it has none, and every
  reader tests `tableId`/`arenaId`/`options` for truthiness.
- The registry still stores the full body, the `""` included, so a later heartbeat diffs against
  the explicit-clear spelling and is suppressed as unchanged.

Known consequence, accepted: a `presence_live` entry that expires by the 130 s TTL is not a
publish — no auto-leave is fanned out, and clients never age users out. A user who expires while a
peer still renders their row, then returns to the lobby, used to clear that stale table/arena with
the first frame's `""`; now it lasts until their next real table or arena transition. Every path
that goes through a leave is unaffected, because a leave deletes the entry and publishes the
removal.

Covered by `test/nchan-meta-unit.spec.ts`: a first join drops empty `T`/`A`/`o` but keeps
`meta.i`/`meta.v`; a first join keeps a real id; a first heartbeat drops an empty arena; the
stored entry keeps both `""`.

## Projection request: names-only snapshot (`?s=1`)

**Status: design, not implemented.** Everything above is shipped, apart from this projection.

The idea: a page that only shows an online count (and maybe the names) asks for a projection
instead of the full frames. The server answers with a flat name/id list; the library expands it
back into ordinary `PresenceMessage` records with benign defaults, so `Lobby`, `onUsersChange`,
the merge paths and every external signature stay exactly as they are. Live frames then fill in
the detail as users change state.

Decisions taken: the request is `?s=1`; the response is a flat positional `names` array; an
empty `challenges` is elided from every presence response; held offers still ride a slim
response; the client opts in through a new library initialise config, not a changed API; and
the snapshot's per-user stringify round-trip is replaced by an object-level decode.

### Request and response

```
GET /api/online/presence?s=1            {"ts":1796629452008,"names":["Anon-한","user-o78t","17","17-4g2x"]}
GET /api/online/presence?s=1&uid=<id>   same, plus "challenges":[…] when any are held
```

- `r.args.s === "1"` selects the projection; absent or any other value serves the existing
  full response. No nginx change: `location = /api/online/presence` matches with or without a
  query string, and `access_log off`, `limit_req zone=api burst=60` and the CORS include apply
  to both. `Cache-Control: no-store` stays.
- `names` is flat and positional: even index = display name (`n` / `userName`, coalesced to
  `""` when the stored frame has none), odd index = `userId`. Same display-name order as the
  full array, because it is built from the same `getPresenceFrames()` result.
- `ts` stays at the top level. `Lobby.join()` uses it as the cutoff that drops buffered frames
  the snapshot already reflects, and a projection without it cannot keep that behaviour.
- `challenges` is carried when `uid` is present and `heldOffersFor()` has something for them,
  and is elided from **both** variants when empty (the client already reads
  `body.challenges ?? []`). Keeping it on the slim variant is what keeps the challenge page's
  `<remote-inbox>` receiving offers sent while the player was away; eliding it everywhere also
  drops a constant `"challenges":[]` from the full snapshot, which every lobby load fetches.
  `/api/challenges` keeps its key: it is the dedicated endpoint and its callers read
  `body.challenges` directly (`test/lostchallenge.spec.ts`).
- The key is `names`, deliberately not `users`. A slim body fed to the full decoder fails
  loudly (`body.users` is undefined, the fetch throws, the lobby warns and stays empty)
  instead of mapping strings through `decodeWire` and collapsing every user onto
  `undefined.userId`, which would show a wrong count.

A pair costs roughly 25 bytes raw (`"Anon-한","user-o78t"`) against ~275 for a post-trim full
frame, so ten users are ~280 bytes instead of ~2.7 KB. The fixed envelope is ~30 bytes. gzip
narrows the gap because the full form's repeated keys compress well, but cannot make the full
body smaller than the list. `/api/online/presence` is ~48% of API response bodies
(`minbandwidth.md` §1); only the opted-in share of its calls changes, so the aggregate moves
by that share — measure it before quoting a saving.

### Server

One branch in `online_presence_api`, plus a builder. `getPresenceFrames()` still runs, so the
per-entry `JSON.parse` and TTL/leave filtering are unchanged; the saved work is the per-frame
`presenceSnapshotFrame()` clone and stringifying large objects. The registry stays untouched,
under the same build-time-projection constraint as the sections above.

```js
function presenceNames(frames) {
  const names = [];
  for (let i = 0; i < frames.length; i++) {
    const id = presenceUserId(frames[i]);
    if (!id) continue; // the registry key is the id; skip anything unusable
    names.push(String(frames[i].n || frames[i].userName || ""));
    names.push(id);
  }
  return names;
}

function online_presence_api(r) {
  const uid = r.args.uid;
  const challenges = uid ? heldOffersFor(uid) : [];
  const frames = getPresenceFrames();
  const ts = Date.now();
  const body =
    r.args.s === "1"
      ? { ts: ts, names: presenceNames(frames) }
      : { ts: ts, users: frames.map(presenceSnapshotFrame) };
  if (challenges.length > 0) body.challenges = challenges;
  const payload = JSON.stringify(body);
  noteApiOut(r, payload);
  r.headersOut["Content-Type"] = "application/json";
  r.headersOut["Cache-Control"] = "no-store";
  r.return(200, payload);
}
```

The empty-challenge elision is worth keeping separate from the projection: it is a few bytes
on every response (not just slim ones) and it removes a key no consumer needs when there is
nothing held.

`apiSlug(r.uri)` ignores the query string, so both variants report under the same `presence`
series in `usage.html`; the saving shows as a lower byte average, not a separate line. If
adoption needs measuring before making it the default anywhere, count `?s=1` calls under their
own key in `noteApiOut` (a one-line addition, not part of this design).

### The `JSON.stringify` cost (light touch)

The earlier note called out two stringify costs. Only the simple parts are in scope; nothing
here changes the wire format or adds a cache.

**Handler.** The slim branch already removes the large-object stringify for opted-in pages:
one `JSON.stringify` over `{ ts, names }` (~25 B per user) instead of over an array of whole
projected frames (~275 B per user). The full branch is left as it is — it still maps
`presenceSnapshotFrame` and stringifies once. No hand-built JSON, no per-frame pre-encoding,
no cached payload: those buy a little more at the cost of escaping bugs and staleness.

**Client.** `fetchPresenceSnapshot()` currently decodes each entry with
`JSON.parse(decodeWire(JSON.stringify(u)))`, i.e. a stringify, a parse, a second stringify and a
second parse per user on every join and reconnect. The fix is one function: move the body of
`decodeWire` into an exported `decodeWireValue(parsed)` that takes and returns a plain object,
and make `decodeWire(raw)` the `JSON.parse` / `JSON.stringify` wrapper around it. The snapshot
then maps `decodeWireValue` directly — one parse for the whole body, no per-user round trip.
The role/type/meta tables and their selection by `m` are unchanged, so the output is identical;
`test/wire.spec.ts` gains an object-path case asserting exactly that.

Out of scope on purpose: caching the encoded snapshot or the parsed registry, memoising
`getPresenceFrames()`, batching `JSON.parse` across entries, and any change to `elidePresence`
or the stored frames. Those are measurable later, once this lands.

### Library

Everything lands in `NchanClient.fetchPresenceSnapshot()`. `Lobby`, `setUsers`, `mergePresence`,
`onUsersChange` and every public signature keep their current shape; the projection is a
transport detail that is decoded back into full records before `Lobby` sees it.

New initialise config:

```ts
const client = new MessagingClient({ baseUrl, slimPresence: true })
```

`MessagingClient` forwards the flag to the `NchanClient` it constructs (an injected
`nchan` keeps whatever config its owner gave it), and `fetchPresenceSnapshot()` appends `&s=1`
and expands `names` instead of reading `users`. The config is additive, so nothing external
breaks; the library's own defaults are what keep third-party readers safe:

```ts
function presenceDefaults(
  userId: string,
  userName: string,
  ts: number
): PresenceMessage {
  return {
    messageType: "presence",
    type: "join", // inert: snapshot records carry no type; required by the interface
    userId,
    userName,
    tableId: "",
    arenaId: "",
    ruleType: "",
    options: {},
    meta: { ts: ts }, // server clock from the envelope, not the client's Date.now()
  }
}
```

Why those defaults:

| Field | Default | Effect |
| --- | --- | --- |
| `userId`, `userName` | from the pair | Map key and sort key (`getUsersList()` calls `localeCompare`, so the name must be a string). |
| `type` | `"join"` | Only `applyPresence` reads it, and it only tests `leave`; satisfies the interface. |
| `tableId`, `arenaId` | `""` | Every reader is truthiness-based: available, no arena. Matches what `presenceFrame()` publishes. |
| `ruleType` | `""` | `getEmoji()` shows its generic ball rather than guessing a rule. |
| `options` | `{}` | `options?.tableSize` / `freeaim` read as off, and `hasMeaningfulChange`'s `JSON.stringify` compares equal to the merged record, so no spurious re-render. |
| `meta` | `{ ts }` | `user.meta.country` no longer throws for consumers that skip optional chaining; country/UA/origin stay absent, so the flag is blank rather than wrong. |
| `opponentId`, `seek`, `custom`, `isSpectator` | absent | Every predicate (`canChallenge`, `canSpectate`, `userStatus`, `activeGames`) tests truthiness; `false` or `{}` would claim knowledge the projection does not have. |

The defaults exist only in memory; they add nothing to the wire.

### What happens as live frames arrive

- `setUsers()` keys by `userId`, so the online count is the map size exactly as before, and
  the join-buffer cutoff still uses the envelope `ts`.
- A user who joins after the snapshot sends a full join frame; `mergePresence` replaces the
  defaults with real values.
- Heartbeats and state changes merge as today. A meaningful change (table, name, rule, seek)
  carries the changed keys, so the entry converges on the truth.
- The one caveat worth stating plainly: an *unchanged* heartbeat is elided server-side and
  carries only the required envelope (`m`, `t`, `u`, `n`) plus `meta.ts`. A user who was
  already online when the snapshot was taken therefore keeps the defaults for `ruleType`,
  `tableId`, `meta.c`, `meta.y`, … until they change state or rejoin. Idle users do not
  "slowly populate"; they stay at the defaults. That is fine for a count/name page and it is
  why this is opt-in per client — a page that renders the icon, flag, city or table must keep
  the full snapshot.
- `refreshSnapshot()` (after a dropped socket, or `MessagingClient.resumeSession(true)`)
  refetches and replaces the map. In slim mode that resets learned detail back to defaults
  for everyone still online. Accepted for count pages; another reason not to opt in where the
  list renders detail.

### Who opts in

`topbar._connectPresence()` constructs the client, so its single `joinLobby()` call covers
reveal, map and challenge. None of those renders a user list; the topbar's only consumer is
`users.length`. One added field there is the whole client change.

The lobby (`online-panel.js`) and the arena (`arena-view.js`) keep the full snapshot: the
lobby list renders icon, flag, city, UA and challenge/spectate state, and arena eligibility
reads `custom`, `arenaId` and `meta`. `../billiards`' game page can adopt the same one-line
init when it only needs the count; its `onUsersChange` callback still receives
`PresenceMessage[]`.

### Failure modes and invariants

- Missing stored name → `""`; ids are the registry keys and always non-empty, so the array
  stays even. The client loop ignores a trailing unpaired element defensively.
- The flat array is not run through `decodeWire`: server-side names and ids are already
  canonical (`n`/`userName`, `u`/`userId` are resolved by the handler), so there are no compact
  keys to map and no second parse per user.
- `?s=1` with `uid` still returns offers; without `uid` it never did, and that does not change.
- A slim response is never cached (`no-store`), same as the full one, so a stale list cannot
  outlive the socket.

### Tests

- `test/nchan-meta-unit.spec.ts`: `?s=1` body is `{ ts, names }` with no `users`; compact and
  canonical frames both appear as name/id pairs in display-name order; a nameless frame
  yields `""`; held offers are still returned with `uid`; an empty offer list is omitted from
  both variants; the plain URL still returns `{ ts, users }`.
- `docker/testnchan.sh`: publish two probes, then `curl "…?s=1"` and match
  `"names":["Reg A","reg-probe-a"`; assert the plain URL still contains `"users":[` and that
  the slim response is `no-store`.
- `test/wire.spec.ts`: `decodeWireValue(obj)` equals `JSON.parse(decodeWire(JSON.stringify(obj)))`
  for compact and canonical frames, including the role table selected by `m`; non-objects pass
  through.
- Library: a `NchanClient` unit test with a mocked `fetch` asserts the URL carries `s=1`,
  `names` expands to `PresenceMessage[]` with the defaults above, an odd-length array is
  tolerated, and a server that ignores `s=1` (returns `users`) still yields the full list.
  `Lobby` needs no new test for the shape, but a join test that feeds a slim snapshot and then
  a heartbeat confirms the count and the merge over defaults.
- `npm run test`, `npm run lint`; the challenge page's count is a browser check for the user
  (AGENTS.md: UI is not self-verified).

### Rollout

1. Handler branch, `presenceNames()`, empty-challenge elision, shell + meta unit tests. Ships
   alone; nothing requests it yet.
2. `decodeWireValue` + its wire test. Independent of the projection, ships alone.
3. `slimPresence` init config, names decode/defaults, `MessagingClient` pass-through, library
   tests.
4. `topbar` opt-in. Observe the `presence` byte average, and count `?s=1` calls if the share
   is not obvious.
5. If the share is material, an ETag on the slim variant is the natural follow-on: a name
   list changes rarely, and the blocking `ts` question for the join path is already noted
   above.

### Alternatives rejected

- **Count only** (`{ ts, count }`): ~10x smaller again, but it needs a new count field on
  `Lobby` and drops the map; name+id keeps every existing path working for ~25 B per user.
- **Array of `{ u, n }` objects**: ~8 B per user more and needs the same client loop; the
  flat array is the tighter form of the same information.
- **Separate `/api/online/names` endpoint**: another location block and another stats slug for
  a query-param branch that `location =` already serves.
- **Slim by default for every lobby**: breaks the lobby list and arena, per the elided
  heartbeat caveat — the defaults would be permanent for idle users on pages that render
  detail.
