# Pairing Fixes

This note describes four changes to make lobby pairing more reliable. It is a plan only. No code is changed here.

The four changes:

1. Open the game first, then update presence.
2. Buffer an accept that arrives before the offer is fully recorded.
3. Keep one user ID per browser, or block a second tab from joining the same table.
4. Cancel an open offer when the player accepts another offer or sends a new one.

Each section lists the current problem, the change, edge cases, and tests.

---

## 1. Launch the game before the presence update

### Status: red herring for single-participant tables

The await on the presence update is intentional. It is how the lobby learns that the
player is now at a table. It is one HTTP round-trip, so the delay is small. The
challenger still receives the `accept` message before that round-trip starts, and
the accepter launches when it finishes.

The logs around the one-participant table `08970d1e` (last subscribe at
`2026-12-16T17:09:31Z`) show no broken pipe, timeout, or failed presence publish.
There is no evidence that this await caused that table to have one participant.
Treat this section as a hardening improvement only, not as the cause of the
single-participant tables.

### Problem

`Lobby.acceptChallenge()` in `src/lobby.ts` does three things:

1. It publishes the `accept` challenge message.
2. It calls the `onChallengeAccepted` usage hook.
3. It awaits `updatePresence({ tableId, ruleType, options })`.

The caller awaits `acceptChallenge()` before it updates local state. `online-panel.js` does this in `#acceptChallenge()`. `arena-view.js` does it in `_acceptArenaChallenge()`.

The challenger launches as soon as it receives the `accept` message. The accepter can be held up by the presence publish. Presence can be slow or fail, for example when the API returns 429 from the presence rate limit. Then the accepter stays in the lobby while the challenger is already at the table. In the worst case, the accepter never opens the game.

### Change

Do not await the presence update before opening the game.

In `Lobby.acceptChallenge()`:

1. Publish the `accept` message as now. This must still be awaited so it leaves before navigation.
2. Fire the `onChallengeAccepted` hook as now. It already runs without blocking.
3. Update `currentUser` synchronously, then start `syncPresence({ type: "heartbeat" })` without awaiting it. Catch and log errors.
4. Return.

In `online-panel.js` and `arena-view.js`:

1. Dispatch the local `accept` state as soon as `acceptChallenge()` resolves, or better, dispatch it before the presence update starts.
2. Schedule the game redirect as now.
3. Do not wait for presence before the redirect.

`updatePresence()` already changes `this.currentUser` before its first `await`, so calling it without awaiting still records the new `tableId`. The next heartbeat (first one is 3 seconds after join) also sends the `tableId` if the immediate publish fails.

### Edge cases

- The accepter can appear as "available" in the lobby for a short time if the presence publish fails. The game page calls `joinLobby()` with the same `tableId`, which repairs presence. The next heartbeat also repairs it.
- Do not remove the await on the `accept` publish. If the page unloads before that publish leaves, the challenger never launches.
- Keep existing error logging. A failed presence publish must not cancel the match.
- The usage hook must stay non-blocking. It already is.
- In `arena-view.js`, `_acceptArenaChallenge()` currently returns early when `acceptChallenge()` throws. With the change, only a failed `accept` publish should stop the launch. A presence failure must not.

### Files

- `src/lobby.ts`: `acceptChallenge()`
- `src/client/online-panel.js`: `#acceptChallenge()`
- `src/client/tournament/arena-view.js`: `_acceptArenaChallenge()`

### Tests

- Unit test: make the presence publish reject or stay pending. Call `acceptChallenge()`. Check that it resolves after the `accept` message is published, and that the game URL is launched.
- Unit test: check that `currentUser.tableId` is set even when the presence publish fails.
- Integration test: the challenger receives the `accept` and launches while the accepter's presence call is delayed.

---

## 2. Buffer an early accept in the lobby

### Problem

`online-panel.#challenge()` calls `await this.#lobby.challenge(...)` and only then dispatches `CHALLENGE_SENT` with the new `tableId`.

A fast opponent can accept before that dispatch happens. When the `accept` arrives, `reduce()` in `src/client/utils.js` checks for a pending challenge with the same `tableId`. It finds none and drops the message. The challenger then waits in the lobby while the accepter has already opened the game.

The arena already has a fix for this. `_pendingArenaChallenge` is created before the offer is published. If an `accept` arrives while `pending.tableId` is still `null`, `_handleArenaChallengeMessage()` stores it in `pending.earlyAccept`. When `challenge()` resolves and sets `pending.tableId`, the stored accept is replayed.

The regular lobby has no such buffer.

### Change

Copy the arena pattern into `online-panel.js`.

1. Before calling `this.#lobby.challenge()`, create a pending outgoing offer record:
   `{ challengeeId, ruleType, options, nextTurnId, tableId: null, earlyAccept: null }`.
2. In the challenge message handler, when the incoming message is an `accept` for this opponent:
   - If `pending.tableId` is `null`, store the message in `pending.earlyAccept` and return.
   - Otherwise handle it through the existing `reduce()` path.
3. When `this.#lobby.challenge()` resolves, set `pending.tableId` to the returned ID. If `pending.earlyAccept` is set, clear it and dispatch it through `CHALLENGE_MSG`.
4. If `challenge()` rejects, clear the pending record and any stored accept.
5. Also store early `decline` and `cancel` messages, or clear the pending record on them so a late accept cannot start a match after the offer is gone.

An alternative is to generate the `tableId` before publishing, but the library currently creates it inside `challenge()`. The buffer is the smaller change and matches the arena.

### Edge cases

- The stored accept must still match the exact `tableId` when replayed. Do not bypass the `reduce()` check.
- Clear the early accept after replay so it cannot start the game twice.
- `#autoChallenge` and `#sentChallenge` logic must not send a duplicate offer while the first one is still resolving. The arena already clears `_pendingArenaChallenge` on accept and on error.
- Keep the existing `CHALLENGE_SENT` state update, so the banner and cancel button still work.
- A handoff accept (`#incomingAccept`) already seeds a pending offer before accepting. It does not use this path, but it should use the same guard.

### Files

- `src/client/online-panel.js`: `#challenge()`, challenge message handler, `#acceptChallenge()`
- `src/client/utils.js`: `reduce()` if any extra guard is needed

### Tests

- Unit test: dispatch `CHALLENGE_SENT` after an `accept` has already arrived with a matching `tableId` in the pending record. Check that the match starts.
- Component test: delay `lobby.challenge()` (return a promise that resolves later), deliver an `accept` in between, resolve the promise, and check that the game launch URL is built.
- Test the failure path: reject `challenge()`, send an accept, check that no game launches.

---

## 3. One user ID per browser, or block a second tab

Two options are possible. Pick one.

### Problem

`src/client/user-store.js` stores an anonymous ID in `sessionStorage` under `anonUserId`. Each new tab gets a new ID. A named player uses one `localStorage` ID in every tab.

So the same person can appear as two or more different users in the lobby. That person can challenge their own other tab and launch a table with one real player. A stale waiting tab can also register another table or appear as a third player. This matches the single-user and three-user tables seen in `/api/tables/recent`.

### Option A: keep one stable ID per browser (recommended)

Change anonymous identity from per-tab to per-browser, and remove `sessionStorage` from `user-store.js`. Use the existing `localStorage.userId` slot. A separate key is not needed.

Why the existing slot is enough:

- The identity is now per browser, so one browser has one `userId`. A second key would create two slots that can disagree and would still need to mirror `userId` for `active.html`.
- `localStorage.userName` tells the two cases apart: no stored name means anonymous, a stored name means named. The anonymous path can reuse `localStorage.userId` when it is valid.
- The current anonymous path already copies its ID into `localStorage.userId`. So old anonymous sessions already have the ID in the existing slot. Removing `sessionStorage` loses nothing.

Algorithm for the constructor in `user-store.js`:

1. Read `storedId` from `localStorage.userId` and `storedName` from `localStorage.userName`, as now.
2. Keep the URL `userId` and test harness paths exactly as they are.
3. Compute `nameForPrefix = urlName || storedName || ""`.
4. If `nameForPrefix` is empty (anonymous):
   - Use `storedId` when `storedId.length > 2`.
   - Otherwise call `genId("")`.
   - Write the result to `localStorage.userId` when it changed.
   - Do not store `anonName()`. It still derives from the browser locale on each load; only the ID is stable.
5. If `nameForPrefix` is set (named): keep the current logic. Reuse `storedId` when it is valid and matches the name prefix; otherwise call `genId(nameForPrefix)`. Write the result to `localStorage.userId`.
6. Remove `SESSION_ANON_KEY`, `readSession`, and `writeSession`. Remove the `writeSession(SESSION_ANON_KEY, "")` call from the named path and from `set()`.
7. Keep clearing `localStorage.userId`, `userName`, and `custom` in the `isVercel` branch.
8. If storage is blocked, use a random ID for this page load. That is the current fallback.

Trade-offs of one slot:

- Picking a name replaces the anonymous ID. Clearing the name later reuses whatever ID is in `userId`, or makes a new one if invalid. If you need to keep the old anonymous ID across a name change, then a separate key is required. That is not a current requirement.
- The named path currently rejects IDs starting with `user-` to avoid reusing an anonymous ID. A named player whose name starts with "user" can get a new ID on each load. This design should decide on one rule. With `localStorage.userName` as the named/anonymous marker, the named path can reuse any stored ID whose prefix matches the name, and the anonymous path can reuse any valid stored ID.
- Two fresh tabs opened at the same moment can both generate an ID before either writes. Re-read `userId` after writing, or use `navigator.locks` if supported, to make them agree.

Two tabs then share one `userId`. This stops self-challenges and duplicate presence rows. It also needs a tab coordination rule:

9. Add a small active-tab lock in `localStorage` with a timestamp and tab ID, refreshed by the heartbeat.
10. When a second tab opens the lobby while another tab is alive, do not join as a second player. Show a short message ("Lobby is open in another tab") and offer to take over. On take-over, the old tab leaves or closes its lobby connection.
11. On tab close or `pagehide`, release the lock if this tab owns it.

Without the lock, two tabs share a user ID but can both accept the same offer, and a `leave` from one tab removes the user while the other tab is still open.

### Option B: keep per-tab IDs and block duplicate table joins

Keep the current IDs, but add a browser-wide table claim:

1. When a player accepts an offer or starts a game, write a claim in `localStorage` keyed by `tableId`: `{ tabId, userId, ts }`.
2. When another tab tries to join or accept the same `tableId`, find the claim. Do not join as a player. Show a message, or open as a spectator if that is useful.
3. Release the claim on leave, game end, or when the tab closes. Ignore stale claims older than a short timeout.
4. Also detect two lobby tabs in the same browser. Warn the user that challenges can go to either tab.
5. Keep the existing per-tab session ID.

Option B is smaller, but it does not stop a person from challenging their own second tab to a fresh table. Option A fixes the identity problem at the source.

### Edge cases

- Private mode and blocked storage: fall back to a random per-page ID, as now.
- Migrating existing users: the current code already copies the anonymous ID into `localStorage.userId`, so an existing session keeps its ID after `sessionStorage` is removed. A tab that never reached that write gets a new ID once.
- Named users already share one `localStorage` ID, so apply the same tab lock to them.
- Do not change the ID format. The server, `active.html`, and the game page already read it.
- If both options are rejected by product needs, at minimum the server table list should require two distinct joined users. That is a separate change in `docker/nchan_meta.js` and is not part of this plan.

### Files

- `src/client/user-store.js`
- `src/client/online-panel.js`: tab lock handling and take-over
- Possibly `src/client/lobby.js` or `active.html` for lock messaging

### Tests

- User-store test: loading the store in two simulated tabs returns the same anonymous ID in Option A.
- Test that a reload keeps the ID in both options.
- Test storage failure falls back to a random ID.
- Tab lock test: second tab does not join while the first tab is live; take-over clears the old tab.
- Option B test: second tab cannot join a claimed `tableId`.

---

## 4. Cancel a pending offer when accepting or sending another

### Problem

The lobby only sends a cancel when the player clicks the cancel button (`#cancelChallenge()`).

Two gaps:

- `#challenge()` does not cancel an earlier pending offer. A player can have offers open to several people.
- `#acceptChallenge()` and the handoff accept do not cancel a pending outgoing offer. The player can accept one challenge while their old offer is still open.

On the server, `updateChallengeRegistry()` in `docker/nchan_meta.js` stores one open offer per `challengerId|challengeeId` pair. A new offer to the same person overwrites the old one, but offers to different people stay open. The registry also expires offers after one minute, while the client UI and the target may still show the old offer.

There is also a state bug: `reduce()` handles `cancel` by deleting `C[other(m)]` without checking the `tableId`. A late cancel for an old offer can delete a newer offer to the same person.

### Change

Add one helper in `online-panel.js`:

`#cancelPendingSentOffer({ exceptUserId, publish = true } = {})`

It looks at the pending sent offer. If it is open and not the exception:

1. Publish `cancelChallenge` with the existing challenger/challengee pair.
2. Dispatch `CHALLENGE_DISMISS` so the local banner and state clear.
3. Clear `#autoChallenge` when it points at that opponent.

Call it here:

1. **Before sending a new challenge** in `#challenge()`. Cancel any open sent offer first. Await the cancel publish before publishing the new offer, so the server processes them in order.
2. **Before accepting an offer** in `#acceptChallenge()`. Cancel every pending sent offer to other users.
3. **In the handoff accept** `#acceptIncomingChallenge()` and auto-accept paths. Cancel any pending sent offer first.
4. **After accepting**, always clear any local record of a sent offer to that same opponent. No cancel publish is needed for the same pair, because the server's accept handling already deletes the pair key.

Do not publish a cancel to the same opponent just before an accept. The target would see `cancel` then `accept`. Its `reduce()` deletes the pending offer on `cancel`, so the `accept` would be dropped. For the same pair, let the `accept` replace the old offer.

Also harden matching:

5. Add the `tableId` to `cancelChallenge()` and decline messages if the client has it.
6. In `reduce()`, delete a challenge only when its `tableId` matches. Ignore a cancel or decline for an old table.
7. For the server, rely on message order. Nchan delivers in order per channel, so an awaited cancel before a new offer clears the pair first.

### Edge cases

- Simultaneous offers to the same opponent: the higher ID ignores the incoming offer. If the lower ID accepts, the pair is resolved. The higher ID must clear its sent state when it sees the accept, without sending its own cancel first.
- Multiple offers: after this change there should be at most one open sent offer per client. State keyed by opponent still works, but the helper should scan all pending sent offers in case old state exists.
- A failed cancel publish should not block a new challenge or accept forever. Log it and clear local state, or allow a short timeout. If left pending, the target's copy expires on the server after one minute.
- Decline should clear the declined challenge and any matching sent offer.
- Keep the explicit cancel button working through the same helper.

### Files

- `src/client/online-panel.js`: `#challenge()`, `#acceptChallenge()`, `#acceptIncomingChallenge()`, `#cancelChallenge()`
- `src/lobby.ts`: `cancelChallenge()` optional `tableId`
- `src/client/utils.js`: `reduce()` matching for cancel and decline
- `src/client/tournament/arena-view.js`: `_initiateChallenge()` and auto-accept if arena offers also need the same rule

### Tests

- Unit test: with an open offer to A, accepting an offer from B sends a cancel to A and then an accept to B.
- Unit test: sending a challenge to B while A is pending cancels A first.
- Unit test: accepting an offer from the same opponent does not send a cancel to that opponent.
- Unit test: a cancel for an old `tableId` does not delete a newer offer.
- Integration test: A receives the cancel and its banner clears; a late accept from A cannot start the old match.

---

## Suggested order

1. Section 4 (cancel stale offers) is small and fixes a clear one-sided launch.
2. Section 2 (early accept buffer) fixes the fast-accept race.
3. Section 3 (browser identity) is the largest change and needs a product choice between Option A and Option B.

Section 1 is not a cause of single-participant tables (see its status note); do it only as optional hardening.

Run `npm run lint` after the changes. Run the focused Jest tests for `src/client/utils.js`, `src/lobby.ts`, and any new user-store tests. Do not start Docker or do browser checks as part of the code change; ask for manual UI verification of the lobby.
