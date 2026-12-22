# Proposal: `<lobby-session>` — one presence owner per page

## 1. Goal

Make every page able to share the lobby's top bar, online list, chat and
challenge handling without creating a second presence connection.

A page must be able to:

- show the top bar only;
- show the top bar and the online list;
- show the top bar and a custom list (for example `/challenge/`).

In all three cases the page must still:

- receive chat and open the lobby's message window;
- receive challenges and show the lobby's dialogs (offer, accept, decline,
  cancel, sent challenge banner).

## 2. Why `<lobby-session>` fits

Today two elements each create a `MessagingClient` and call `joinLobby()`:
`<online-panel>` (lobby) and `<app-topbar>` (challenge, map, reveal). If a
page uses both, one `userId` has two presence owners. They publish duplicate
heartbeats and leaves, and they race each other on `onChat` and
`onChallenge`.

`<remote-inbox>` on those pages is a second, partial owner of chat and
challenges. It opens the same `message-modal`, but its challenge card is a
local copy, and it relies on the event order between `app-topbar` and itself.

The fix is one element that owns the connection and the incoming streams.
The top bar becomes presentational. The online list becomes an optional
widget. The session stays on the page even when no list is shown, so chat and
challenges always work.

## 3. Shape

```html
<lobby-session>
  <app-topbar></app-topbar>
  <online-users></online-users>   <!-- optional -->
</lobby-session>
```

- `<lobby-session>` owns the single `MessagingClient`, the `joinLobby()`
  call, presence pause/resume, `UserSlotManager`, chat and challenge state,
  and all dialogs.
- `<app-topbar>` renders the header only. It reads the session from its
  ancestor (`closest("lobby-session")`) for the online count and for the
  `lobby-ready` state. It no longer creates a client. A top bar without a
  session still renders, but shows no count.
- `<online-users>` renders the list. It wraps `UserSlotManager` output and
  `<user-list>`, and emits actions (`challenge`, `open-chat`, `spectate`).
  It has no client and no state machine.
- If a page wants its own list (like `/challenge/`), it omits
  `<online-users>` and binds to the session's `users` / `lobby` itself.

The session renders the shared dialogs itself, after the slotted content:

- `<challenge-banner>` — active offer, sent challenge, cancel.
- `<challenge-modal>` — choose rule and options.
- `<message-modal>` — chat window.
- An offer card when there is no list on the page (the current
  `<remote-inbox>` card), with Accept handing off to the lobby and Decline
  publishing here.

Because the session owns them, any page gets the same behaviour: an
incoming message opens the message window, and an incoming offer is shown
with Accept / Decline. The page does not mount `<remote-inbox>` any more.

## 4. What the list controls

The list is only a way to act on presence:

| Capability | Top bar only | Top bar + list |
| --- | --- | --- |
| Presence and online count | yes | yes |
| Receive chat, open message window | yes | yes |
| Receive challenge, accept / decline | yes (offer card, handoff to lobby) | yes (banner) |
| Start a challenge | no | yes (list row button) |
| Spectate | no | yes (list row button) |

So "challenge from the list" and "challenge and chat dialogs" are separate.
The dialogs belong to the session, not to the list.

## 5. API (draft)

Properties:

- `slim-presence` (boolean, optional) — default false when
  `<online-users>` is present; may be true when only the count is needed.
  To keep the first version simple, join with full presence everywhere and
  revisit `slimPresence` after measuring payload size.
- `no-version` (boolean) — forwarded to `client.setVersion`, as on
  `app-topbar` today.
- `rule-type` (string) — forwarded into the join presence, as on
  `app-topbar` today.

Getters:

- `lobby` — the joined `Lobby`, null until ready.
- `users` — current users list.
- `myId`, `myName`.

Events:

- `lobby-ready` (`detail: { lobby }`, bubbling, composed) — same name as
  today, emitted by the session.
- `users-change` (`detail: users`) — for pages with a custom list.
- `open-challenge` / `open-chat`? No: the session handles these itself.
  Re-emit only if a page asks for a different UI later.

Methods:

- `pausePresence()`, `resumePresence()`, `refreshPresence()` — same
  semantics as on `app-topbar` today.
- `pauseMessages()`, `resumeMessages()` — as on `app-topbar` /
  `<remote-inbox>` today, for the game iframe on `/challenge/`.
- `updatePresence({ userId, userName })` — used on `user-name-changed`.

The session listens to `user-name-changed` itself, as both current owners
do.

## 6. What stays in the lobby

These are lobby concerns and stay with `lobby.js` / `online-panel`
(later renamed or narrowed):

- the URL handoff from the game page (`?acceptTableId`,
  `?opponent.userId`, `?ruleType`, options) and its `history.replaceState`
  cleanup;
- auto-challenge and simultaneous-offer tie-break;
- game URL launch (`gameUrl`) and the launch delay;
- arena flow (`challenge` messages with `tournamentId` are ignored by the
  session; the arena panel handles them);
- browser notification (can move to the session if wanted, since it only
  needs the offer);
- the bots in the list;
- the lobby's own two-column layout and sidebar toggle.

The lobby becomes:

```html
<lobby-session no-version?>
  <app-topbar ...></app-topbar>
  <online-panel>   <!-- lobby-only: solo, arena, handoff, launch -->
    <online-users></online-users>
  </online-panel>
</lobby-session>
```

or the lobby keeps `<online-panel>` as its own composition of session +
list. Exact nesting is an implementation choice; the session must be an
ancestor of both the top bar and the list.

## 7. Migration steps

1. Extract the presence/challenge core out of `online-panel.js` into
   `lobby-session.js`: client, `joinLobby`, `UserSlotManager`, challenge
   state (`reduce`, `INITIAL_STATE`), chat state, dialogs.
2. Move the challenge card and chat listener from `remote-inbox.js` into
   `lobby-session.js`. Delete `<remote-inbox>` from `challenge/`,
   `map/`, `reveal/`. Keep the pause/resume for the game iframe.
3. Strip the client and join call from `topbar.js`. Keep theme, logo,
   lobby link with online count, trophy, badge, settings.
4. Add `online-users.js`: `<user-list>` + slot manager + action events.
   Move `challenge-modal` opening into the session; keep rule selection
   there.
5. Convert `lobby.js` to use `<lobby-session>`, `<app-topbar>` and
   `<online-users>`. Remove the inline `<header class="topbar">` and the
   duplicate logo/lobby URLs (`assets/` vs `../assets/`). Decide one
   lobby link rule for every depth.
6. Keep `challenge/challenge.js` on `users-change` / `lobby-ready` and its
   local list skin. Its appearance (sort, drink emojis, link to lobby)
   stays unchanged.
7. Check tests that use the current element shape:
   - `test/rematch-unified.spec.ts` builds `<online-panel>` and reads its
     behaviour.
   - `playwright/e2eAcceptHandoff.spec.ts` reads `online-panel.state`.
   Update them to target `<lobby-session>` or keep an `online-panel`
   facade.

## 8. Decisions to confirm

1. Is `<app-topbar>` allowed to render without a `<lobby-session>`? Yes,
   but with no presence and no count.
2. Full presence or slim presence by default? Proposal: full presence for
   the first version.
3. Does `<lobby-session>` always show the sent-challenge banner, even with
   no list? Proposal: yes — it is part of the challenge state, not the
   list.
4. Should browser notifications move from `online-panel` to the session?
   Proposal: yes, so every page with a session gets them.
