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

Read the API rows as an upper bound on work, not as egress. `noteApiOut` in
`docker/nchan_meta.js` records **pre-gzip** bytes, and `docker/nginx.conf` already gzips
`application/json` (`gzip_proxied any`), so those bodies are a fraction of their recorded size
on the wire; headers are never compressed at all. The API argument below is therefore about the
**number of calls that reach this server** — which is what a cache, or a conditional request,
takes away — not about bytes waiting to be compressed.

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

WebSocket compression is off the table (see 6.1), so on the fanout side every byte has to come
from sending **fewer or smaller frames**, not from compressing them.

1. **Push repeated reads off this server.** The snapshot is 1 460 calls at 1.4 KB with
   `no-store`, the largest API route by bytes. A strong `ETag` on the presence snapshot and on
   `/api/summary` lets a client revalidate for a 304 (headers only, no body), and a `since`
   watermark returns only frames newer than what the client already holds. Adding those headers
   is also the precondition for anything shared in front of this container to answer for us.
2. **A KV cache in front of the KV cache.** `summary` costs 19 KB per call and `match`
   4.6 KB, 5.6 MB back from Upstash in the window — more than every presence publish combined.
   These are the same few keys re-read; keep them in an NJS shared dict behind a short TTL
   (seconds, not minutes) and the Upstash round trips, latency and bytes all drop together.
3. **Header diet.** Over half the measured API bytes are headers now that bodies are gzipped:
   what every publish and API response writes (CORS, cache, server, dates) is the remaining
   per-call cost on the hot endpoints. Cheapest large number left on the page.
4. **Cap what a late joiner downloads.** Table subscribers use
   `nchan_subscriber_first_message oldest` over a 3 000-message / 24 h buffer, in canonical
   (uncompacted) JSON. One spectator or one reload of a long game can pull far more than any
   presence frame, and publishing only counts fanout at publish time, so it never appears in
   `t:total`. Measure one such join before capping or compacting the replay.
5. **Presence: coalesce instead of broadcasting per event.** Every change is copied to every
   subscriber; one tick carrying the changes since the previous tick is O(1) per interval
   instead of O(subscribers) per event. This is the structural answer to the O(N²) fanout the
   spec already accepts, and the only one left now that compression is unavailable.
6. **Presence: diff before broadcasting, always.** Make the join path diff too — a "join" for
   a user the registry already holds, with no changed field, is a heartbeat wearing the wrong
   label. That generalises this proposal to every client that re-announces itself (page
   reloads, the game iframe taking over presence, `refreshPresence()` in `topbar.js`).
7. **Stop signalling the same departure twice.** 1 021 client leaves and 669 server
   auto-leaves cover ~1 362 unsubscribes. When the socket close already publishes the leave,
   the explicit one is a duplicate broadcast — subject to the shared-userId case `topbar.js`
   documents, where the leave is doing real work.
8. **One frame, one purpose.** `p:challenge` is 4.2 KB per message and `p:other` 2.6 KB, while
   `p:join` is 2.0 KB against `p:change`'s 1.7 KB: whatever rides in `custom`, `options` and
   `meta` is a meaningful slice of every frame. Measure one real join frame field by field
   before trimming — per-field cuts beat protocol work if the fields are the bulk.
9. **Table channels: otherwise leave them alone.** 2.0 MB total, 9.4 KB of auto-leave, 54
   subscriptions. Apart from the replay in item 4 there is nothing there worth touching.
10. **Batch the analytics writes.** `/api/usage*` GETs already carry `max-age=3600`, so 1 381
    calls at 290 B is mostly the per-event PUTs. Coalesce them per session.
11. **Long term: shard presence.** A per-arena or per-lobby channel turns O(all users) fanout
    into O(visible users), at the cost of a membership index.

### 6.1 Rejected, so they are not re-proposed

- **`nchan_deflate_message_for_websocket`.** Nchan would deflate each message once at publish
  for every permessage-deflate subscriber, which is exactly the shape of this fanout — but
  Cloudflare does not pass the extension header through, so no browser ever negotiates it and
  the directive would only cost shared memory. Closed at the edge, not by us.
- **Tuning `nchan_websocket_ping_interval` (20 s).** Deliberately unchanged: it is keepalive,
  not presence, and moving it trades socket health for bytes nobody asked to save.
- **Heartbeat interval.** Already 0 B of response body at 2 217 calls; the remaining cost is a
  round trip and a header set, which item 1 addresses without touching liveness.

## 7. Where to focus going forward

The traffic is not dominated by presence messages; it is dominated by *reads of server state
by clients* (snapshot, summary, KV) and by *fixed per-response overhead* (headers). Presence
publishes are the most visible thing on the page and roughly a tenth of the wire.

So:

1. **The read path first** — ETag/conditional GET and a `since` delta on the snapshot and
   `/api/summary`, the NJS cache in front of the KV reads, then the headers themselves. This is
   the only group that takes work *off this server* rather than moving bytes around on it, and
   none of it touches the presence protocol or the game.
2. **Then this proposal** (§1–§5), as the first instance of rule 6 — correct verb on resume, no
   snapshot refetch, and debounce. Small, contained, testable with two existing numbers
   (`p:join` messages, `/api/online/presence` calls).
3. **Then the table replay** (§6.4), because it is the largest unmeasured burst and a
   spectator on a long game is one request away from a two-megabyte download.
4. **Then presence volume** — coalescing (§6.5) and the duplicate leave (§6.7) — since the
   encoding lever is closed at the edge.
5. **Only then** the shape of the frames themselves (§6.8).

The one thing to resist is adding a new periodic broadcast to solve a bandwidth problem: on
this architecture every periodic broadcast is multiplied by the number of subscribers, and
that multiplier is what makes a presence frame cost more than the state it describes.
