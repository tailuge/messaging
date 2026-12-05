# Table sessions: pause on page hide, don't leave

**Status: proposal, not implemented.** No code changes; this file is the plan.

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

So a tab that was only hidden (bfcache, app switch, a tab the browser kept) tears
down a session that never ended, and the return pays the replay that
`minbandwidth.md` §7 item 5 calls the dominant term. `visibilitychange` already
does the right thing for tables (it leaves them open and only pauses lobby
heartbeats); `pagehide` is the outlier.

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
  - if the subscription is still live, nothing else — the socket never dropped;
  - if the transport gave up (10 backoff retries, 8 s → 60 s), re-subscribe once
    and re-announce `joined` — i.e. today's rejoin, as the fallback.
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
| `pagehide` | one lobby presence leave per lobby; tables untouched | unchanged |
| bfcache/pageshow, socket survived | table outbox flushed | unchanged |
| bfcache/pageshow, socket dropped | one rejoin + replay (as today) | leave + rejoin (as today) |
| Real unload, tab close, discard | document dies, socket closes | auto `table:leave` (as today) |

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
- **Never worse.** If the browser drops the socket anyway, resume rejoins and pays
  the replay it pays today. The change only avoids a teardown when the socket
  survives.
- **No lost publishes.** While suspended, `Table.publish()` still accepts and the
  bounded outbox (1 000, retries 4 s → 30 s) holds anything unsent; `leave()`
  still rejects queued publishes.

## 4. Viability and open questions

- **Browsers and bfcache.** Chrome, Firefox and Safari differ on keeping an open
  WebSocket on a page taken into bfcache; a browser may close it anyway. The
  fallback in §2 covers that, but `resume()` must be able to tell "socket alive"
  from "socket dead" — that is the one transport change this plan needs.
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

## 5. Outline of changes (for a later commit)

- `src/messagingclient.ts`: `handlePageHide` → `this.pause()`; add `pause()`;
  `handlePageShow` → `resume()`/`resumeSession()` for tables; `stop()` unchanged.
- `src/table.ts`: `pause()` and `resume()`; expose the live-socket state.
- `src/nchanclient.ts`: only `Subscription` liveness/restart if the fallback needs
  it.
- `MESSAGING_SPEC.md` §3, `TESTING.md` §11 and the `pagehide` description in
  `SKILL.md`/`AGENTS.md` if they repeat "close connections".

## 6. Tests that need work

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
- `test/messagingclient.spec.ts` (container): the proof — a table survives a
  simulated pagehide/pageshow, the opponent does not see `opponentLeft`, no replay
  is delivered twice (`meta.msgId`), and a publish made after resume reaches the
  peer.
- `test/nchanclient.spec.ts`: only if `Subscription` gains liveness/restart.
- `playwright/`: `e2eLaunchFromGameAccept`, `e2eBothReturnToLobby` and the rematch
  specs navigate between documents, i.e. a real unload, so the leave path stays.
  Add one browser-level check only after the Jest work if a real bfcache round trip
  can be made reliable.

## 7. Out of scope

Lobby presence on hide (stays), the 2-hour presence cap, table retention and
replay config, and any compaction of table frames.
