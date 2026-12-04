# Reducing bandwidth: tab resume as a heartbeat, not a join

Analysis only — no code change. Numbers are the live figures on
<https://billiards-network.onrender.com/usage.html> at the time of writing; treat them as
relative weights for one reporting window, not daily totals.

## 1. The proposal

When a backgrounded tab becomes visible again, today's client republishes a **join** and
refetches the **whole lobby snapshot**. Replace both with one **heartbeat** against
`/api/presence/heartbeat`.

## 2. What the code does today

| Event | Code | On the wire |
| --- | --- | --- |
| Tab hidden | `MessagingClient.handleVisibilityChange` → `Lobby.pauseHeartbeat()` (`src/messagingclient.ts`, `src/lobby.ts`) | nothing — the timer stops, the WebSocket stays open |
| Tab visible | `handleVisibilityChange` → `MessagingClient.resumeSession()` | `Lobby.resumeHeartbeat()` **plus** `Lobby.syncPresence()` **plus** `refreshSnapshot()` |
| Reconnect | `Lobby.join()`'s `onReconnect` → `resumeSession()` | same pair again |

`syncPresence()` decides the channel by `presence.type`. The frame is built from
`currentUser`, whose `type` is whatever `joinLobby()` was called with — `'join'` in both the
lobby and the online panel. So a resume takes the **`publishPresence` → `/publish/presence/lobby`**
branch, i.e. a full join frame broadcast to every presence subscriber. Only an explicit
`type: 'heartbeat'` (as `arena-view.js` sets for arena changes) reaches the HTTP endpoint.

So a hide/resume cycle currently costs:

1. one join publish (~2.0 KB as measured under `p:join`), fanned out to **every** lobby subscriber;
2. one `GET /api/online/presence` (~1.4 KB, the largest API route by bytes, and `no-store`);
3. a second identical join publish if the socket also reconnected, because `onReconnect`
   calls `resumeSession()` as well;
4. in the long-hidden case, the `presence_live` entry expires at 130 s, the eventual socket
   close produces `p:auto_leave`, and the next frame re-creates the user from scratch.

## 3. Why a heartbeat is cheaper than a join

Five independent reasons, and the fifth is the one that actually matters.

**a. It is not broadcast.** `p:join` is 2.0 KB *per message* before fanout. A heartbeat is a
small POST (~0.2–0.3 KB body) whose response is an empty `204` — the page already reports
2 217 heartbeat calls and **0 B** of response body. Nchan is a broadcast bus: every presence
frame is copied to every subscriber, which is how 3 MB of publishes becomes part of a 34 MB
wire. The HTTP endpoint is a private door with no copies.

**b. The server diffs it; it cannot diff a join.** `presence_heartbeat` in
`docker/nchan_meta.js` compares the incoming frame with the stored `presence_live` entry and
returns without publishing when nothing user-visible changed (`presence.msg.unchanged`). When
something did change it sends the elided frame, counted as `p:change` (1.7 KB, only 130
messages in the window). The join publish path has no such suppression. Repeated re-entries
therefore converge to *zero* fanout on the heartbeat path and to *full* fanout on the join
path.

**c. It carries no new information either way.** `Lobby.applyPresence` merges the frame and
only notifies listeners when a meaningful field moved. A resume join for a user every peer
already knows changes nothing, so the protocol itself does nothing with the frame — we pay
the broadcast and the JSON parse for a message whose documented outcome is "ignore".

**d. It removes the snapshot refetch.** Resuming keeps the subscription open the whole time
the tab is hidden, so the client has been receiving live presence frames and already holds
current state. Refetching it is the expensive way to learn nothing. In the window there were
773 joins and 1 460 snapshot reads — close to two per join, consistent with every re-entry
fetching a second copy (the dashboard polls the same route, so read this as an upper bound).
Dropping the resume-side fetch is worth roughly half of the 2.0 MB that route carries, and
all of its round trips.

**e. It never lets the user expire, so it never has to re-create them.** The registry TTL is
130 s against a 120 s beat. Because hidden tabs stop beating, a tab hidden for more than two
minutes is *gone* from `presence_live`, and the resume frame is a first frame: no `previous`,
so it publishes a full body. Choosing the verb correctly at resume — while the client still
holds the live subscription — is what keeps the cycle cheap; choosing it wrongly turns every
yo-yo of the tab into a delete + create.

**Cost, per hide/resume cycle:** ~1.4 KB snapshot body + ~2.0 KB publish body + ~2.0 KB ×
subscribers of fanout + two round trips, versus ~0.3 KB request + ~0.25 KB headers + one
round trip, with fanout usually zero.

## 4. The honest ceiling

This is a good change and a small one. It is not where most of the bytes are.

| Line item | Bytes | Share of what |
| --- | --- | --- |
| `p:join` | 1.5 MB | 50% of presence publish egress, ~4% of wire |
| `p:auto_leave` | 683 KB | 23% of presence publish egress |
| all presence publishes | ~3.0 MB | ~9% of 34 MB wire |
| `/api/online/presence` | 2.0 MB | 48% of 4.2 MB API response bodies |
| `/api/summary` | 1.1 MB | 179 calls at 6.1 KB |
| KV response-in (`summary` alone: 3.8 MB) | 5.6 MB | more than all presence egress |
| API + publish response headers | 3.4 MB | 80% of all API response bodies |

Two conclusions a reader should take from that table:

- Resume-joins are a subset of the 1.5 MB `p:join` line, so the direct saving is on the order
  of half a megabyte per window of publish bodies plus ~1 MB of snapshot bodies — real, cheap
  to get, and easy to verify (`presence.out.join` and the snapshot call count should both fall).
- The change's *principle* is worth more than the change: **anything periodic that goes
  through the broadcast channel is paying N times for information that is usually "nothing
  changed"; anything periodic that goes through a diffing HTTP endpoint pays once.** Every
  idea below is that principle applied somewhere else.

## 5. What to watch before shipping it

- **Hiding must still mean "offline".** Today a hidden tab stops beating and drops out of the
  registry after 130 s, but peers only learn of a departure from a leave frame, so a hidden
  tab is invisible to new snapshot readers and still listed in every existing client's map.
  That is already the behaviour; do not make it worse by beating from hidden tabs unless you
  want hidden tabs to look online.
- **The 2-hour cap interacts with this.** `Lobby.syncPresence()` calls `leave()` after 60
  presence messages (~2 h) and nothing rejoins, so a long-open lobby tab goes invisible while
  the page is still open. If resume becomes a heartbeat, decide whether that heartbeat
  resurrects the user; today it would, silently, and the cap stops meaning anything.
- **Visibility flapping.** Alt-tab or a phone lock/unlock produces bursts. Debounce the
  resume (e.g. ignore a re-entry within a few seconds of the last one) or the "cheap" verb
  still fires on every swing.
- **Challenge latency while hidden.** Keeping the socket open means offers still arrive; they
  are just not acknowledged while hidden. Nothing here should change that, but check the
  inbox path still works after a long hide.

## 6. Further ideas, in the order the numbers argue for them

1. **Header diet.** 3.4 MB of response headers against 4.2 MB of bodies. Look at what every
   publish response and every API response carries (CORS, cache, server, dates), and whether
   the chatty endpoints can answer with fewer. This is the cheapest large number on the page.
2. **Stop reading the lobby snapshot so often.** 1 460 calls at 1.4 KB with `no-store`:
   conditional `GET` (ETag or `If-None-Match` on the snapshot `ts`), a `since` parameter that
   returns only frames newer than the client's watermark, and dropping the resume-side fetch
   as in §3. Also stop the dashboard polling it when the tab is hidden.
3. **KV `summary` reads (3.8 MB at 19 KB/call).** Bigger than every presence publish
   combined. Re-read cadence, cache in NJS shared memory with a short TTL, or return less.
   `/api/summary` at 6.1 KB × 179 is the same data on the wire again.
4. **Presence: diff before broadcasting, always.** Make the join path diff too — a "join" for
   a user the registry already holds, with no changed field, is a heartbeat wearing the wrong
   label. That generalises this proposal to every client that re-announces itself (page
   reloads, the game iframe taking over presence, `refreshPresence()` in `topbar.js`).
5. **One frame, one purpose.** `p:challenge` is 4.2 KB per message and `p:other` 2.6 KB: the
   enriched `meta` (ua, ip, country, city) rides on every frame whether or not the reader uses
   it. `p:join`'s 2.0 KB versus `p:change`'s 1.7 KB says meta is a meaningful slice. Send the
   fields the receiving client actually reads.
6. **Spread the auto-leave cost.** 683 KB over 669 frames, each 1.0 KB, for a message that is
   almost always `{t, u}`. Compress the shape before compressing the rate — or let the
   presence leave be *implied* by heartbeat expiry plus the existing snapshot, instead of a
   broadcast frame per socket close.
7. **Keep heartbeats boring.** They already cost 0 B of response body; the remaining cost is
   headers and round trips. Consider a longer interval with a matching TTL rather than more
   intelligence per beat.
8. **Table channels: leave them alone for now.** 2.0 MB total, 9.4 KB of auto-leave, 54
   subscriptions. The 3 000-message replay to a late spectator is the only large unknown
   there; measure one before touching it.
9. **Batch the analytics.** `/api/usage*` is 1 381 calls at 290 B. Coalesce client-side
    counters into one PUT per session, not per event.

## 7. Where to focus going forward

The traffic is not dominated by presence messages; it is dominated by *reads of server state
by clients* (snapshot, summary, KV) and by *fixed per-response overhead* (headers). Presence
publishes are the most visible thing on the page and roughly a tenth of the wire.

So:

1. **The read path first**, in this order: header overhead, snapshot conditional/delta fetch,
   then `summary` + KV caching. Together these are ~10 MB of measured traffic and none of
   them changes the presence protocol or the game.
2. **Then this proposal**, as the first instance of rule 4 — correct verb on resume, no
   snapshot refetch, and debounce. Small, contained, testable with two existing numbers
   (`p:join` messages, `/api/online/presence` calls).
3. **Only then** the shape of the frames themselves (`meta` trimming, compact leave).
4. **Leave the table channels alone** unless a measurement says otherwise.

The one thing to resist is adding a new periodic broadcast to solve a bandwidth problem: on
this architecture every periodic broadcast is multiplied by the number of subscribers, and
that multiplier is what makes a presence frame cost more than the state it describes.
