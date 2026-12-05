# Table sessions: pause on page hide, don't leave

**Status: proposal, not implemented.** No code changes; this file is the plan.

> **Checked 2026-12-05 (§4):** no current browser keeps an open WebSocket
> through the bfcache. Chrome 149+ and Safari close it on bfcache entry, and
> Firefox does not cache a page with an open socket at all. The pause buys state
> continuity, not bytes — still safe to implement, but not a bandwidth saving.

## 1. The problem

`MessagingClient.handlePageHide` calls `stop({ isTeardown: true })`
(`src/messagingclient.ts`), which leaves every lobby **and** every table:
`Table.leave({ isTeardown: true })` closes the table for good (`isClosed`,
`closed` getter), drops it from `activeTables`, stops its subscription and
clears its listeners.

For the lobby that is correct: a hidden tab must read as offline, so the presence
leave goes out and no ghost user is left. A table is not a presence
registration — it is a live session between two browsers, and closing it costs:

| On page hide | Today |
| --- | --- |
| Client | `table:leave` publish skipped, socket closed, table closed |
| Server | socket close → `table_unsub` → auto `table:leave` (`nchan-auto-table-leave`) |
| Opponent | `onOpponentLeft`; and `onOpponentRejoined` once we return |
| On return | new `Table`, new `table_sub`, up to 3 000 retained messages replayed in canonical JSON |

So a page that will come back (bfcache, app switch) ends a game session the
player never left, and the return additionally rebuilds the client side: a new
`Table`, a new `table:join`, new listeners. The replay of the retained buffer is
paid either way (§4), and `minbandwidth.md` §7 item 5 calls it the dominant term
for a late joiner. `visibilitychange` already does the right thing for tables (it
leaves them open and only pauses lobby heartbeats); `pagehide` is the outlier.

## 2. Proposal: pause, then resume

Split "the page is going away" from "the session is over":

- **`MessagingClient.pause()`** — called from `handlePageHide`:
  - lobbies: unchanged, `leave({ isTeardown: true })` with `keepalive` presence
    leave, one per lobby;
  - tables: `table.pause()` — no publish, no `subscription.stop()`, listeners
    kept, `isClosed` stays false.
- **`MessagingClient.resume()`** — called from `handlePageShow` (persisted or
  not), reuses `resumeSession()` for lobbies and adds, per active table,
  `table.resume()`:
  - flush the existing outbox (a move published just before the hide);
  - if the transport is still retrying or has already reopened, nothing else —
    that retry is the reconnect, and it runs on restore because the page's JS is
    frozen while cached;
  - if the transport gave up (10 backoff retries, 8 s → 60 s), re-subscribe once
    and re-announce `joined` — i.e. today's rejoin, as the fallback. §4 says this
    is the normal bfcache path, not an edge case.
- **`MessagingClient.stop()`** — unchanged: an explicit teardown (logout, back to
  lobby, unmount, tests) still leaves tables. The pause is opt-in through the
  lifecycle handler, not a new meaning for `stop()`.
- **`Table.pause()` / `Table.resume()`** — new and tiny. `leave()` is untouched.
- **`NchanClient`** — only if the dead-socket fallback needs it: expose whether a
  subscription is still live (or a `reopen()`), since today the retry loop gives
  up after 10 attempts and nothing can revive the `Subscription`.

Wire behaviour after the change:

| Event | Client | Opponent |
| --- | --- | --- |
| Tab hidden (`visibilitychange`) | nothing on the wire | unchanged |
| `pagehide` | one lobby presence leave per lobby; the `Table` is kept, not closed by us | the browser closes the table socket on bfcache entry (§4) |
| Return from bfcache | the same `Table` reconnects through the transport (8 s retry), re-announces `joined`, and the replayed buffer is deduped by `meta.msgId` | auto `table:leave`, then `joined` → rejoin — the same frames as today |
| Real unload, tab close, discard | document dies, no cleanup code runs | auto `table:leave` (as today) |

## 3. Why this is safe

- **Real unload still cleans up.** The document is destroyed, the browser closes
  the socket, Nchan runs `nchan_unsubscribe_request` → `table_unsub`, which
  publishes the auto `table:leave` (`docker/nchan_meta.js`). That frame is exactly
  what the opponent sees today, with or without the client's `leave()`.
- **No ghost table.** Table membership is `tables_seen` from `table_sub`, already
  independent of the client closing (it expires after 2 days), so nothing new
  lingers server-side.
- **No server change.** No config, directive or NJS change: `table_sub`,
  `table_unsub`, `leave_grace` and the 24 h / 3 000-message retention stay as
  they are.
- **Never worse, and on bytes never better.** The socket closes in every
  browser (§4), so the opponent's leave and the replay are paid exactly as
  today. What pause avoids is the page-side teardown: the `Table`, its
  listeners, `bothJoined` and `seenMsgIds` survive, and a restored page does not
  construct a second session or send a second `table:join`/`joined`.
- **`pagehide` with no `pageshow` leaks nothing.** The document is destroyed,
  the library object dies with it, and the server's auto-leave is the departure.
  No timer, retry or half-open session outlives the page.
- **No lost publishes.** While suspended, `Table.publish()` still accepts and the
  bounded outbox (1 000, retries 4 s → 30 s) holds anything unsent; `leave()`
  still rejects queued publishes.

## 4. What browsers do with the socket (checked 2026-12-05)

- **Chrome 149+** (June 2026): an active WebSocket no longer blocks the
  bfcache; the browser *closes* it on bfcache entry ("Disconnect WebSockets on
  bfcache entry"). On restore it fires `error` and `close`, so an app is meant
  to reconnect through its own close/error logic. The
  `BackForwardCacheForWebSocketsAllowed` enterprise policy restores the old
  blocking behaviour and is deprecated in Chrome 157.
- **Safari** ships the same behaviour (Chrome Platform Status: "Safari:
  Shipped/Shipping").
- **Firefox** has a positive intent but has not shipped it; web.dev says "Chrome
  (as of 149) and Safari do not block on open WebSockets but other browsers
  do". MDN's bfcache not-restored reason `websocket`: "While unloading, an open
  WebSocket connection was shut down, so the page was not in a stable state that
  could be stored in the bfcache."
- **MDN's WebSocket guide** still recommends closing in `pagehide` and reopening
  in `pageshow` when `event.persisted`, because the engines disagree.

So no engine keeps the socket, and the plan is safe but not a byte saving:

1. On bfcache-capable browsers the socket is closed on entry anyway, the
   server's `table_unsub` still publishes `table:leave`, and the restore still
   replays the buffer. Pause removes the duplicate page-side session, not the
   replay.
2. On browsers that refuse bfcache with an open socket, `pagehide` is a real
   unload and pause is inert.
3. If the replay/fanout is the target, it needs the server side — a rejoin from
   the same `uid` inside a grace window is not a departure, the shape
   `leave_grace` already has for presence — or the retention cap in
   `minbandwidth.md` §7 item 5. Client pause alone will not move that number.

## 5. Viability and open questions

- **Browsers and bfcache.** Resolved in §4: no engine keeps the socket, so the
  "socket survived" branch does not exist and the resume path must be built for
  a socket that always dropped — i.e. the fallback in §2 is the only path, and
  `resume()` must be idempotent because `pageshow` with `persisted: false` also
  fires on an ordinary load.
- **Retry exhaustion.** `NchanClient.subscribe` stops retrying after 10 attempts
  (8 s doubling to 60 s). A hidden page can outlive that, so the fallback needs a
  restart path rather than only `onReconnect`.
- **Who leaves the table now.** `topbar` and `online-panel` already call
  `lobby.leave()` / `client.stop()` on teardown; the game page (external, not in
  this repo) must call `table.leave()` when a match ends or the player goes back.
  Today `stop()` papers over a missing call; after this change it would not.
- **No `pageshow`.** A closed tab, crash or navigation never fires `pageshow` and
  the client-side state is gone; nothing needs cleaning up.
- **Spectators.** Same pause/resume; spectators have no `joined` handshake, so the
  resume is only a flush (and a re-subscribe if the socket died).

## 6. Outline of changes (for a later commit)

- `src/messagingclient.ts`: `handlePageHide` → `this.pause()`; add `pause()`;
  `handlePageShow` → `resume()`/`resumeSession()` for tables; `stop()` unchanged.
- `src/table.ts`: `pause()` and `resume()`; expose the live-socket state.
- `src/nchanclient.ts`: only `Subscription` liveness/restart if the fallback needs
  it.
- `MESSAGING_SPEC.md` §3, `TESTING.md` §11 and the `pagehide` description in
  `SKILL.md`/`AGENTS.md` if they repeat "close connections".

## 7. Tests that need work

- `test/lifecycle-unit.spec.ts`
  - update *"should re-join lobby on pageshow if persisted and set isStarted"*:
    pagehide must no longer stop a joined table;
  - new: *pagehide leaves lobbies but pauses tables* — one presence leave per
    lobby, no `table:leave` publish, `table.closed === false`, `stop()` not called
    on the subscription;
  - new: *pageshow resumes a live table without a new subscription* — outbox
    flushed, `subscribeTable` called once;
  - new: *pageshow after a dropped socket rejoins and re-announces `joined` once*;
  - keep: explicit `stop()` still closes tables.
- `test/table-outbox.spec.ts`, `test/table-join-idempotent.spec.ts`: unchanged
  (explicit `leave()` semantics), plus pause/resume assertions for the outbox.
- `test/table-reconnect.spec.ts`: add *pause does not re-announce `joined`* and
  *resume after retry exhaustion rejoins and re-announces once*.
- new: *pagehide with no pageshow leaves nothing half-open* — join a lobby and
  a table, fire `pagehide`, then never fire `pageshow`:
  - `activeLobbies` is empty and one presence leave went out with
    `keepalive: true`;
  - `activeTables` still holds the table, `table.closed === false`,
    `subscription.stop()` was not called and no `table:leave` was published;
  - advancing timers past the 130 s presence TTL sends nothing for the paused
    table;
  - the explicit `client.stop()` (which a real document death makes moot) then
    closes the table exactly once.
- `test/messagingclient.spec.ts` (container): a table survives a simulated
  pagehide/pageshow and the same `Table` rejoins once, the replay is not
  delivered twice (`meta.msgId`), and a publish made after resume reaches the
  peer.
- `test/nchanclient.spec.ts` already covers the transport half of the
  no-pageshow path: `subA.stop()` publishes `table:leave` for the peer (around
  lines 199–216), and the spectator variant carries `isSpectator`. Keep those
  as the pagehide-without-pageshow cleanup proof; add `Subscription` liveness or
  restart cases only if §6 adds them.
- `playwright/`: `e2eLaunchFromGameAccept`, `e2eBothReturnToLobby` and the rematch
  specs navigate between documents, i.e. a real unload, so the leave path stays.
  Add *pagehide with no pageshow*: A sits at a table, then `page.goto` away and
  never returns; B must see exactly one `table:leave` and one `onOpponentLeft`,
  with no ghost table and no duplicate leave. A bfcache round trip needs a real
  restore, which Playwright cannot force, so leave that to a manual check.

## 8. Out of scope

Lobby presence on hide (stays), the 2-hour presence cap, table retention and
replay config, and any compaction of table frames.
