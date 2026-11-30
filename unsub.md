# unsub.md — the ghost row: instrument, then decide

## Symptom

Two browsers (one Firefox, one Chromium) join the deployed lobby and see each
other. Closing one window (the X in the title bar) leaves its row **online** in
the other browser's list — still online after 5 minutes. The same steps on
localhost turn the row grey.

The Cloudflare proxy is not in play: the client connects to
`wss://billiards-network.onrender.com` (`src/client/utils.js`), and the page may
be served from `billiards.tailuge.workers.dev`.

A grey row is not a delete: `UserSlotManager` (`src/client/user-slot-manager.js`)
greys a slot when its `userId` disappears from the list it is fed. So "grey"
means `Lobby` removed the user from `users`; "still online" means it never did.

## Every way a leave can be produced

1. **Explicit leave (page unload).** `window.pagehide`
   (`MessagingClient.start`, `src/messagingclient.ts:48`) → `stop({isTeardown:true})`
   → `Lobby.leave()` (`src/lobby.ts`, ~425) →
   `publishPresence({type:"leave"}, {keepalive:true})` → `navigator.sendBeacon`
   with a `application/json` Blob (`src/nchanclient.ts:71`) →
   `POST /publish/presence/lobby` → `publish()` in `docker/nchan_meta.js`
   (explicit-leave branch, meta is `{t}` only).
2. **Disconnect leave (server).** nginx sees the subscriber socket go away →
   `nchan_unsubscribe_request` (`docker/nchan.conf`, presence subscriber
   location) → `/internal/presence/unsub` → `presence_unsub()` in
   `docker/nchan_meta.js` → `publish_leave()` →
   `/internal/publish/presence/lobby`.
3. **Peer side.** `Lobby.applyPresence()` leave branch (`src/lobby.ts`, ~484) →
   `users.delete()` + `notifyListeners()` → slot manager greys the row. An
   internal auto-leave within 250 ms of that user's last frame is ignored
   (`shouldIgnoreAutoLeave`, `AUTO_LEAVE_REJOIN_GRACE_MS`).

A leave that is never generated, never delivered, or ignored at (3) all look
identical from the lobby: a row that stays online.

## What is already ruled out (measured, not theorised)

| Probe | Result |
| --- | --- |
| Local docker, abrupt socket kill, **without** any config change | leave published, immediate |
| Local docker, abrupt kill, **with** `proxy_ignore_client_abort on` | leave published, immediate |
| Production Render direct, abrupt kill | leave at 6.4 s (one run stamped ~19 s after the kill) |
| Production via `nchanproxy.tailuge.workers.dev`, graceful close | leave at 7.1 s |
| Production via the Worker, abrupt kill | leave at 20.0 s (= `nchan_websocket_ping_interval 20s`) |
| Production `nchan_stats.subscribers` after abrupt kill | drops within ~5 s |

So the unsubscribe hook does run and does publish on Render, including through
the Cloudflare Worker — just later than on localhost (same-box socket close is
immediate; a proxied close is noticed at the next 20 s ping). Nothing here
explains a row that survives 5 minutes, which means the difference in a real
browser session is either that no leave is produced for it at all, or that the
surviving client never applies one.

`proxy_ignore_client_abort on` is currently set on `/internal/presence/unsub`
and `/internal/table/unsub` in `docker/nchan.conf`. It matches what the nchan
docs require for aborted subscribers, but it changed no measurement above.
Keep or revert once the real cause is known.

## Confirmed defect: the auto-leave is addressed to a percent-encoded uid

Found with a local probe and fixed in `docker/nchan_meta.js`.

`NchanClient.subscribePresence()` builds the subscribe URL with
`uid=${encodeURIComponent(userId)}` (`src/nchanclient.ts:226`). nginx forwards
that argument undecoded as `X-User-Id` (`proxy_set_header X-User-Id $arg_uid`,
which does not percent-decode), and `presence_unsub()` used it verbatim in the
leave frame. For an ASCII id the two forms are identical; for anything else they
are not:

```
join frame : {"m":"p","t":"j","u":"제니-hrsd", ...}
leave frame: {"m":"p","t":"l","u":"%EC%A0%9C%EB%8B%88-hrsd", ...}
```

Peers store users under the join's `u`, so `users.delete("%EC%A0%9C...")`
misses: the row stays **forever**, which is exactly the reported symptom. The
same mismatch made `presence_unsub` delete the wrong `presence_live` key, and
`table_unsub` publish a `senderId` the opponent cannot match.

Declared URLs are also canonicalised by the browser, so this hits any non-ASCII
name even if a client forgets to encode: Chromium percent-encodes non-ASCII in
a `wss:` URL's query, Firefox leaves the raw UTF-8 bytes. Both browsers are in
the repro.

Fix: `subscriberUserId()` decodes `X-User-Id` once (falling back to the raw
value when it is not valid percent-encoding) and is used by `presence_unsub`,
`table_unsub` and `table_sub`. Verified locally: join and leave `u` now match for
`제니-hrsd` and for an ASCII control, and `docker/testnchan.sh` passes 32/32.

Note on the production log: the leave line for `제니-hrsd` printed a decoded uid,
so that particular session's leave was already addressed correctly (it came
through Firefox, whose raw query bytes need no decoding). The fix closes the
Chromium/other-encoded case; it does not by itself explain that session, which
still needs the survivor-side check below.

## New instrumentation (this change)

Server, `docker/nchan_meta.js`:

- `[presence] disconnect leave skipped: no uid in unsubscribe request` — nginx
  fired the hook but `$arg_uid` was missing, so no leave was published.

Read it from `GET /api/stats` → `njs_logs` (the tail of
`/var/log/nginx/njs_error.log`, level `info`), or `npm run docker:logs` locally.
Whether a leave or auto-leave was published is tracked by counters in the same
response, under `system_stats`: `presence_leave_total` (any leave frame,
including page-unload beacons and auto-leaves), `presence_publish_total`,
`presence_unsubscribe_total`, `presence_unsubscribe_websocket_total`.

Client, `src/lobby.ts`:

- `[Lobby] applied leave for <id> (origin=client|internal)` — the leave was
  received and the user removed.
- `[Lobby] ignoring auto-leave for <id>` — suppressed by the 250 ms grace rule.
- `[Lobby] leave for unknown user <id> (already removed)` — received but there
  was nothing to delete.

These lines go to the browser console of every lobby client. They are the only
way to see whether the surviving browser got the frame.

## Next steps, in order

### 1. Deploy the logging build and reproduce

Close one window as before. In the **surviving** browser's console, look for
`[Lobby] applied leave` within a minute. In parallel poll `/api/stats` before
and after, recording `njs_logs` and `system_stats` with timestamps.

### 2. Follow the decision tree

- **`presence_leave_total` unchanged and `presence_unsubscribe_*` unchanged**
  → the container never saw the socket close. Compare
  `/nchan_stats` `subscribers` before/after. The browser process did not close
  the connection (another document/window holding the same identity, or the OS
  leaving it open). Fix has to be expiry-based, not hook-based.
- **`presence_leave_total` rose, survivor logs nothing** → the leave was
  published but not delivered to that subscription. Run the control test in
  step 3: if the survivor also misses a *new* user's join, its subscription is
  dead and the ghost is a stale UI, unrelated to leaves.
- **Leave counted but `presence_unsubscribe_total` unchanged** → the page-unload
  beacon worked and the socket close was not observed; check whether the
  auto-leave is merely late (20 s) or absent, and whether the explicit leave is
  the only one that should matter.
- **Survivor logs `applied leave` but the row stays** → something re-adds the
  user: a heartbeat from another document under the same `userId` (see step 5),
  or the UI did not re-render (check `UserSlotManager.update` inputs).
- **Survivor logs `ignoring auto-leave`** → the 250 ms rejoin grace is
  swallowing a real departure; check clock skew between the stored frame's
  `meta.ts` and the leave's.

### 3. Control test in the same session

After killing one window, open a **third** browser and join. If the survivor
does not show the newcomer either, its WebSocket is not delivering frames at
all and the ghost row is a client-side stale list. Repeat the survivor's
console check for a `join` frame.

### 4. Test the unload beacon cross-origin

On a deployed page (workers.dev), run in the console:

```js
navigator.sendBeacon(
  "https://billiards-network.onrender.com/publish/presence/lobby",
  new Blob(['{"m":"p","t":"l","u":"zz-beacon"}'], { type: "application/json" }),
);
```

Hypothesis: a Blob whose type is not CORS-safelisted makes `sendBeacon` fail
cross-origin (it returns `true`, so `nchanclient.publish()` never falls back to
`fetch`), while the same call works same-origin on localhost. That would make
every page-unload leave on Render a no-op. Verify by watching
`presence_leave_total` in `/api/stats` → `system_stats` as the beacon is sent,
and by checking `zz-beacon` does not appear in `/api/online/presence`.

### 5. Check for a second document under the same `userId`

`presence_unsub` has no socket counting: a leave removes the user even if
another socket for that `userId` is still connected, and that socket's next
meaningful heartbeat re-publishes the user. A lobby page plus a game iframe,
two windows of the same profile, or a service-worker-restored page would all do
this. Poll `/api/online/presence?uid=<id>` and `/api/presence/history` around
the kill, and add a `[presence] heartbeat publish uid=…` log to
`presence_heartbeat()` if needed.

### 6. Only then choose a fix

Candidates, in order of preference once the cause is known:

- **A. Unload leave as a CORS-simple request.** Send the teardown leave as
  `text/plain` (same trick as `reportPageReferrer`, `src/client/utils.js:46`),
  so `sendBeacon` survives a cross-origin page close. Small, client-only.
- **B. Server-side ghost sweep.** Add a `presence_seen` dict
  (`u:<id>` → last frame ms, ~10 min TTL) refreshed in
  `updatePresenceRegistry`, and on presence publish/heartbeat sweep entries
  older than ~3 min (two heartbeat intervals) publishing one internal leave
  each. Only ghosts cost a frame, so egress stays flat. Requires
  `presence_heartbeat()` to publish a frame when the registry has no entry, so
  a reaped-but-alive hidden tab re-announces itself.
- **C. Client reconciles against `/api/online/presence`.** Simplest logic, but
  each poll returns the full user list, so it costs far more than B at any real
  lobby size. Only viable as a stopgap.

## Acceptance criteria

- Deployed, close one of two windows: the survivor greys the row within the
  target (≤ 30 s with A; ≤ ~3 min with B as the backstop), and
  `/api/online/presence` no longer lists the user.
- Localhost behaviour is unchanged, `npm run lint` is clean, and
  `./docker/testnchan.sh -p` still passes (the auto-leave check included).
- The diagnostic log lines stay: they are cheap, one per departure, and they
  are what made this class of bug observable.
