# Reducing bandwidth: tab resume as a heartbeat, not a join

Numbers are the live figures on
<https://billiards-network.onrender.com/usage.html> at the time of writing; treat them as
relative weights for one reporting window, not daily totals.

> **Status (2026-12-05):** implemented. `MessagingClient.resumeSession(reconnected)` sends one
> `POST /api/presence/heartbeat` per joined lobby and refetches the snapshot only when
> `reconnected` is true, where frames can have been missed; `Lobby.join()`'s own `onReconnect`
> fallback does the same when no orchestrator is attached, and `topbar.refreshPresence()` was
> already on the heartbeat verb. §2 describes the behaviour before the change. Debounce (§5)
> was **not** shipped.

## 1. The proposal

When a backgrounded tab becomes visible again, the client used to republish a **join** and
refetch the **whole lobby snapshot**. Replace both with one **heartbeat** against
`/api/presence/heartbeat`. That is what shipped (status note above).

## 2. What the code did before this change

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

So a hide/resume cycle used to cost:

1. one join publish (~2.0 KB as measured under `p:join`), fanned out to **every** lobby subscriber;
2. one `GET /api/online/presence` (~1.4 KB, the largest API route by bytes, and `no-store`);
3. a second identical join publish if the socket also reconnected, because `onReconnect`
   calls `resumeSession()` as well;
4. in the long-hidden case, the `presence_live` entry expires at 130 s, the eventual socket
   close produces `p:auto_leave`, and the next frame re-creates the user from scratch.

**As shipped (2026-12-05).** `resumeSession(reconnected)` performs step 1 as a heartbeat and
skips steps 2–4: one private POST per joined lobby, no snapshot, no fanout, and a reconnect
still pays the single snapshot that repaired presence genuinely needs. Because the verb is now
`heartbeat`, the server-side diff in §3b applies — a tab returning to a user every peer already
knows sends an elided frame and usually publishes nothing at all. Two existing numbers move if
this worked: `presence.out.join` falls (resume joins left the line) and the
`/api/online/presence` call count falls by the resume share of its 1 460 reads.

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

**Cost, per hide/resume cycle — before, and now:** ~1.4 KB snapshot body + ~2.0 KB publish
body + ~2.0 KB × subscribers of fanout + two round trips, versus ~0.3 KB request + ~0.25 KB
headers + one round trip, with fanout usually zero.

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

- Resume-joins were a subset of the 1.5 MB `p:join` line, so the direct saving was on the
  order of half a megabyte per window of publish bodies plus ~1 MB of snapshot bodies. That
  is now taken; what remains is to read it off the counters (`presence.out.join` and the
  `/api/online/presence` call count) and to keep the reconnect path honest, since a resume
  that regressed to the join verb would grow the line straight back.
- The change's *principle* was worth as much as the change: **anything periodic that goes
  through the broadcast channel is paying N times for information that is usually "nothing
  changed"; anything periodic that goes through a diffing HTTP endpoint pays once.** Every
  idea below is that principle applied somewhere else.

## 5. What to watch with it shipped

- **Hiding must still mean "offline".** Today a hidden tab stops beating and drops out of the
  registry after 130 s, but peers only learn of a departure from a leave frame, so a hidden
  tab is invisible to new snapshot readers and still listed in every existing client's map.
  That is already the behaviour; do not make it worse by beating from hidden tabs unless you
  want hidden tabs to look online.
- **The 2-hour cap interacts with this.** `Lobby.syncPresence()` calls `leave()` after 60
  presence messages (~2 h), and `leave()` stops the heartbeat *and* the subscription and fires
  `onLeave`, which drops the lobby from `MessagingClient.activeLobbies`. `resumeSession()` only
  walks `activeLobbies`, so the cap still ends the session; a resume heartbeat counts as one of
  the 60 and cannot outlive it. Resolved, not merely survived — but anyone moving the cap onto a
  different counter should re-check this.
- **Visibility flapping.** Alt-tab or a phone lock/unlock produces bursts, and this was **not**
  addressed: `resumeSession()` collapses *concurrent* calls through `resumePromise`, not two
  returns a second apart, so each swing still costs its heartbeat. Debounce (ignore a re-entry
  within a few seconds of the last one) is the follow-up. It is cheap on the wire either way —
  no fanout, no snapshot — so it is a request-count nit, not a bandwidth one.
- **Challenge latency while hidden.** Keeping the socket open means offers still arrive; they
  are just not acknowledged while hidden. Nothing here should change that, but check the
  inbox path still works after a long hide.

## 6. What the bill says

Render's dashboard for this service (Outbound bandwidth, month-to-date, read 2026-12-04)
splits the egress into four rows that sum to the month total (347 of the 348 MB shown;
the difference is rounding):

| Render category | Month to date | Share |
| --- | --- | --- |
| HTTP Responses | 147 MB | 42% |
| WebSocket Responses | 142 MB | 41% |
| Service-Initiated | 58 MB | 17% |
| Service-Initiated (Private Link) | 0 MB | 0% |
| **Total** | **348 MB** | |

These are Render's categories, and they are *billed* bytes: egress only, what this container
sends to the public internet, after whatever compression happens on the way out, across all
protocols. Inbound bytes — a client's request, a KV response — are not billed, and the
private-link row is 0 because Upstash is reached over the public internet, not a private
link. The 24-hour curve behind the same figure is spiky (hours above 4 MB/h against quiet
hours near 0.5 MB/h), so a monthly share describes the mix, not any particular hour.

Two things follow that the earlier sections could not see.

- **HTTP and WebSocket responses are equal, so this is not a read-dominated bill.** 147
  against 142 is a 3% gap. The read-path group (ETag/`since`, the header set) addresses the
  42% half; everything Nchan writes to a socket addresses the other 41%. Presence *publishes*
  are still only a tenth of the wire (§4), because most of that half is fanout and replay,
  not publish bodies.
- **The third row is the KV request path.** Every `redis()`/`redisPipeline()` call in
  `docker/upstash.njs` is one HTTPS request from this container to Upstash, and all of them
  are billed here. 58 MB is 41% of the WebSocket row and larger than every presence publish
  measured in §4. `upstash.njs` counts a call's *request body* (`up.in` = `body.length`) and
  its *response body* (`up.out` = `text.length`) and nothing else — no request headers, no
  connection setup — so this is the first number that includes the cost of making a call at
  all, and not just the command it carries.

The two datasets run on different clocks (Render bills month-to-date; every counter here is
since the container's last restart, which is what "since uptime" means on the usage page), so
only shares are comparable — §6.3 sets out the procedure and §6.4 does it for one window. On the side that
matters, that is enough: the KV path is not a rounding error in someone else's budget, it is a
sixth of this one.

### 6.1 Where the 58 MB goes

`/api/net/history` for the 3.3 hours from the last restart — 2026-12-04 18:38 to 21:58 UTC —
records 581 KV calls carrying 110 KB of request bodies and receiving 2.0 MB of response
bodies. Divided by caller (`up.<scope>.*`, recorded per call in `noteUpstash`):

| Caller | Calls | Share of calls | Request body | Share of body | Body/call |
| --- | --- | --- | --- | --- | --- |
| `arena` | 236 | 41% | 30.3 KB | 27% | 128 B |
| `usage` | 231 | 40% | 16.9 KB | 15% | 73 B |
| `summary` | 68 | 12% | 7.4 KB | 7% | 109 B |
| `match` | 45 | 8% | 55.7 KB | 51% | 1,239 B |
| `peak` | 1 | 0% | 56 B | 0% | 56 B |

Three readings, and they are what re-order the ideas below.

**1. Calls and bodies are in different places.** `match` is 8% of the calls but half the
request bytes: two calls per upload (`HMGET` for the Elo maths, then one write pipeline), and
the pipeline carries the replay blob, which is why its body averages 1.2 KB against 73–128 B
everywhere else. `arena` and `usage` are 81% of the calls and 42% of the bytes. So a fix is
one thing or the other — bodies for `match`, call count for `arena` and `usage`.

**2. The bill is mostly the price of a call, not the command it carries.** 581 calls at 190 B
of body is 110 KB, which is not 58 MB on any clock. At this window's 175 calls/h a month
holds ~126 000 calls, putting the bill at roughly 470 B per call — about 280 B more than the
measured body, which is what request headers and connection setup cost. This window is a busy
stretch (it sent 8 MB in 3.3 h against a monthly average nearer 0.5 MB/h), so if the bill's
period was quieter the same 58 MB sits on *fewer* calls and the non-body share is larger
still. Either way the conclusion holds: the KV row is dominated by per-call overhead, and the
only lever on it is fewer calls. `up.ms` reads 35–53 ms per call with no fast tail, which is
the shape of a fresh connection per `ngx.fetch()` rather than a pooled one — a hypothesis,
settleable by timing two calls in a row from inside the container.

**3. The call list is `arena` and `usage`, in that order.** `usage` is one single-command
`ZINCRBY` per logged event (`docker/api.njs`, `usage()`), 73 B of body and a full round trip.
`arena` is worse than its size suggests: `arenaCreate`, `arenaJoin` and `arenaLeave` each
write the same arena JSON twice — `SET arena:<id>` then `HSET arena:active` — and `arenaList`
runs `tidyFinishedArenas`'s unconditional `HGETALL` on every mount, including the quiet ones
(that one is not waste — the listing is built from the entries it returns — but it is still a
round trip per mount).
`summary` is already the well-behaved one: four pipelines per miss, 30 s response cache, 1 h
ELO cache, a handful of misses in the window.

The consequence for the list below: a cache in front of the KV reads (§7.6) removes `summary`
misses, and `summary` is 12% of the calls. It is a latency win. The call diet is `usage` and
`arena`.

### 6.2 What the counters do not attribute

`net_history_api` reconciles its own numbers against the container's interface counter and
publishes the difference as `unaccounted_bytes`. `accounted_bytes` is exactly seven terms:
`api.out` + `api.hdr_out` + `publish.hdr_out` + `presence.out` + `table.out` + `other.out` +
`up.in`. In the §6.1 window that is 1.84 MB of the 8.35 MB the container put on the wire;
6.42 MB — 77% — has no owner.

That is not a bug and not the bill going missing. It is everything nginx serves that the NJS
layer never sees, plus everything Nchan multiplies:

| Missing term | Why the ledger misses it | Size in the window |
| --- | --- | --- |
| Static files | nginx serves `lobby.html` / `lobby.js`; `noteApiOut` only runs on `/api/*` | ~4.0 MB if each of the 60 `/api/summary` calls was a page load |
| Fanout | `presence.out` counts each publish once; Nchan writes it once per subscriber — the multiplier is ~10, not 7 (§6.4) | ~5 MB at that multiplier, not 1.7 MB |
| Pings, upgrades | the 20 s WebSocket ping and the upgrade response are neither published nor counted | ~0.1 MB over 229 subscriptions |
| Compression | `api.out` is counted **pre**-gzip, static post-gzip | ~0.9 MB of the "accounted" side is not on the wire |

One lobby page load is 66 KB on the wire — `lobby.html` 8.7 KB plus `lobby.js` 57.5 KB, both
gzipped, one request each, measured against the running service. The 60 summary calls in the
window are the best available count of page loads (each load fetches it once, and its
`max-age=60` stops a reload inside a minute from counting), so page loads alone plausibly carry
two thirds of the residual. Add seven-way presence fanout and the ping traffic — 7 is the
concurrent presence subscriber count `/api/net/history` reported at the same time — and the
three terms reach ~5.8 MB against 6.42 MB. §6.4 re-splits them: fanout is the larger term and
static the smaller.

The last ~0.6 MB is the same order as the pre-gzip slack, which is why this section claims a
shape rather than a total: no fourth large term is hiding, but the bucket cannot be closed to
better than ±50% from these counters alone. The 15-hour window in §6.4 closes it, to within the
error of its largest term. So do not read "unattributed bytes" as a number to
optimise — it is a bucket with three known contents of unknown proportion.

The measurement that empties the bucket is cheap, and one of the three is already in a log:
`log_format` in `docker/nginx.conf` records `bytes=$bytes_sent`, so grouping that by path class
per minute gives static exactly. Fanout has no such source — `$bytes_sent` on an upgraded
connection is the handshake, not the frames — so it needs one counter at the subscriber write
path (`presence.out` × `subscribers.presence` is the estimate until then). Pings can be derived
from the interval and the subscription count, and gzip can be measured once by serving a
response twice.

### 6.3 Reconciling the two views

Render's total and `tx_bytes` count the same bytes from opposite ends of one hop, so they must
agree once the clocks do. What differs, in the order it matters:

- **Clock.** Render's 348 MB is month-to-date and `tx_bytes` restarts with the container. At the
  §6.1 window's rate a month would be ~1.8 GB, five times the bill — not a discrepancy but the
  daily shape: the 24-hour curve peaks above 4 MB/h and sits near 0.5 MB/h most of the time, and
  the bill is the area under that curve, not its peak. Comparing a busy 3.3 hours with a month is
  how a "5× unexplained" appears where there is none.
- **Direction.** Both sides are egress only, and inbound is free on both, which is why the 2.0 MB
  of KV responses in the window appears in neither total. `up.in` appears in both, and that is
  the whole point of the 58 MB row.
- **Layer.** nginx compresses before writing, so both sides count gzipped bytes; the client-facing
  hop then adds TLS record headers, TCP/IP headers and retransmits, so for the same hour Render
  should read a few percent *above* `tx_bytes`, never below. A reading well below would mean
  something is being served from outside this container. §6.4 reads 2.5× *below*, so this is
  the one rule the matched data breaks; treat the layer term as unsettled until Render's
  dashboard for the same hour is compared with it.

The reconciliation that works is one hour compared in both. Render's API returns hourly
bandwidth for a service broken down by traffic source — HTTP, WebSocket, NAT (service-initiated)
and PrivateLink — and the local side has per-minute counters in `series` for everything since
the last restart. For one matched hour:

1. Render HTTP against `api.out` + `api.hdr_out` (+ the static in 6.2): the gap is compression
   plus page loads, and it is where the static share stops being an estimate.
2. Render WebSocket against `presence.out` + `table.out`: the ratio is the fanout multiplier, the
   only direct measurement of it available, and it settles the largest of the three open
   magnitudes in §6.2.
3. Render NAT against `up.in`: the gap is request headers and connection setup, i.e. the ~280 B
   per call §6.1 infers from the bill.

Do it once and every open number in this document stops being an inference. Until then the
honest reading is §6's: shares compare, totals do not — and an A/B of any fix (usage batching,
the arena writes) is only valid if both sides are read for the same hour, because one counter
restarts and the other does not.

### 6.4 Three meters on one window (2026-12-04 18:38 → 12-05 10:25 UTC)

One process counted three ways. The container did not restart inside the window
(`uptime_start` 18:38:24, 948 minutes elapsed), so only the window's two edges need
correcting, not its middle.

| Source | Elapsed | Out | In | Notes |
| --- | --- | --- | --- | --- |
| `/proc/net/dev`, `eth0` only | 15.8 h | 42.65 MB | 55.15 MB | every byte the container wrote, counted once (checked, below) |
| NJS ledger (`accounted_bytes`) | 15.8 h | 10.74 MB | — | 25% of the above; residual 31.91 MB |
| Render hourly API | 15.8 h | 17.22 MB | — | HTTP 11.46 + WebSocket 2.33 + NAT 3.43 |

Fifteen full hours (19:00Z to 09:00Z), the part both sides cover completely:

| | Render | In-app | App / Render |
| --- | --- | --- | --- |
| HTTP | 6.81 MB | 6.52 MB (pre-gzip) | 0.96 |
| WebSocket | 1.43 MB | 2.49 MB | 1.74 |
| NAT | 3.18 MB | 0.49 MB (bodies) | 0.15 |
| **Total** | **11.43 MB** | **9.50 MB** | **0.83** |
| Linux `tx_bytes` | — | **40.5 MB** | **3.5× Render** |

So the numbers do not match, and not in one direction: **the kernel counts ~4× what the app
records and 3.5× what Render bills.** Apportioned at the window's 2.70 MB/h, those fifteen
hours should have carried 40.5 MB on the wire; Render bills 11.4. The hourly ratio is stable —
app/Render runs 0.55 to 0.99 across the fifteen hours and never once exceeds 1 — so this is a
level difference, not one bad hour.

**HTTP: the app lands near the bill for the wrong reasons.** 6.52 against 6.81 pre-gzip hides
two errors that cancel. Compression is not small: `/api/usage` measures 96,046 B as JSON and
11,740 B on the wire, 8.2×, so 4.99 MB of `api.out` is roughly 0.8 MB out of the door, and
with headers and publish acks the app's HTTP share is ~2.4 MB. The remaining ~4.4 MB — 65% of
Render's HTTP row — is static files, which `noteApiOut` never sees: about 67 lobby page loads
at 66 KB each. The 18:00 hour excluded above is the same effect at another scale: Render
4.24 MB against 0.34 MB of app HTTP, 12×, the container restart and the page loads around it.

**WebSocket: the app counts higher than Render, and neither counts deliveries.** `presence.out`
averages 1,116 B over 2,389 frames in the window, while a join frame alone is 1,707 B and
`notePublishBytes` multiplies the frame by `channelSubscribers()`. A multiplier of 1 is the only
way to arrive at 1,116, so the factor is not firing and the ledger is recording publish bodies.
`/api/stats` reported 15 presence subscribers at the read, 9–10 twenty minutes later, so each
frame left the box about ten times. Render's WebSocket row is 42% *below* the app's
single-copy figure, so the bill is not a delivery meter either.

**NAT: Render counts the connection the app cannot see.** 3.18 MB over 2,477 calls is 1.28 KB
per call against a 197 B request body; 85% of the row is headers, TLS and TCP. §6.1 inferred
~470 B per call from a monthly total; the direct figure is 1.28 KB. At that rate the month's
58 MB NAT row is about 45,000 calls — 1,500 a day — which is the budget §7's first two items
are spending.

**The residual closes on fanout.** 31.9 MB has no owner in the ledger. Charging static 4.4,
KV per-call overhead 2.7 (billed minus body) and ~1 MB of TCP/TLS framing leaves 23.8 MB, and
23.8 / 2.49 MB of publish bodies is 9.6 copies — the concurrent subscriber count again. That
replaces §6.2's three-hypothesis split: fanout is the largest missing term by an order of
magnitude (~22 MB, not 1.7 MB), static is real but a fifth of it, and pings and compression are
noise at this resolution. §6.2's own window divides the same way — ~5 MB of fanout at the same
multiplier plus ~1 MB of static against its 6.42 MB residual — and its accounted bytes are 22%
of the wire against 25% here.

**Inbound is the larger direction and the least counted.** 55.15 MB came in against 42.65 MB
out. The app's inbound ledger is 8.3 MB — Upstash response bodies (7.4) plus API, presence and
table request bodies (0.8) — 15% of the kernel's figure. The rest is request headers and
connection setup across 34,475 requests and 20,761 accepts. Render does not bill inbound, so
this matters only as a check: rx > tx is not the shape of a container that only serves.

**What this does not settle.** Render and the kernel measure the same hop and cannot both be
right. The kernel is the one that can be checked: seven fetches of a 57,501 B file moved
`tx_bytes` by ~57.4 KB per request, so it counts what nginx wrote, once, with no interface
doubling. That leaves Render reading ~40% of `tx_bytes` for the same hours, with the WebSocket
row the largest disagreement (1.43 MB billed against ~22 MB of estimated deliveries). Two
readings survive: Render's meter does not see what Nchan copies to subscribers, or a large
share of `eth0` tx never leaves Render's network (health probes, internal metrics) and is not
billable — in which case the bill is right and the kernel is counting private traffic. Per-
interface `/proc/net/dev` in `/api/stats` separates them: if the 42.65 MB sits entirely on
`eth0`, the first reading holds.

Two smaller cautions. Render's value for the current hour is a running total that backfills
over minutes — a 2.01 MB burst of static fetches moved the 10:00 bucket from 1.30 to 2.14 over
about two minutes — so the newest row is always short and hour-edge attribution is soft. And
the units differ by ~5% (the API's "mb" reads as 10^6 bytes, the usage page's byte panel is
MiB), which is smaller than every ratio above.

Until the interface question is answered, read shares from the kernel — it is the only meter
that sees fanout — and money from Render.

## 7. Further ideas, in the order the bill argues for them

WebSocket compression is off the table (see 7.1), so on the fanout side every byte has to come
from sending **fewer or smaller frames**, not from compressing them. Items 1 and 2 are the KV
call diet; item 2 is the one to take first if item 1 (deferring writes) is judged too invasive.

1. **Batch the analytics writes.** 231 of the window's 581 KV calls are single-command
   `ZINCRBY`s, one per logged event, at 73 B of body against ~470 B of billed traffic each
   (§6.1's inference from the monthly total; §6.4's matched hour measures 1.28 KB per call).
   Coalescing per session, or one pipeline per flush, takes about 40% of the KV call count
   off the 58 MB row — the largest single lever on it, and the client-side change is small,
   but it defers writes and needs a flush timer.
2. **Stop writing the same arena twice.** `arenaCreate`/`arenaJoin`/`arenaLeave` send
   `SET arena:<id>` and `HSET arena:active` as two requests carrying the same JSON, and
   `arenaGet` reads `GET arena:<id>` then `HGETALL arena:<id>:scores` as two more. Folding each
   pair into one pipeline makes create one request (from two), join/leave two (from three) and a
   single-arena read one (from two), with no new state. This is not item 1's batching: nothing
   is deferred, nothing is coalesced across requests, and the same commands are sent in the same
   order, so a failure leaves exactly the partial write it leaves today. At §6.4's 1.28 KB per
   call, one call removed per arena operation is worth roughly half the `arena` row — the
   largest KV saving available without a flush timer.
   The one thing *not* worth doing here is "a dirty check before the tidy". `arenaList` builds
   its listing from the entries `tidyFinishedArenas`'s `HGETALL` already returns, so on a quiet
   mount the tidy costs no extra call; skipping it would still need that read. Only caching the
   listing removes it, and that is a different change with its own staleness question.
   **First step taken (2026-12-05):** `arenaCreate`, `arenaJoin` and `arenaLeave` now write the
   record and the index entry through one `writeArena()` pipeline in `docker/api.njs`, so a
   create is one call and a join/leave two (`GET` for the status check, then the pipeline).
   `arenaGet` still spends two, because it hydrates through `loadArena()`.
3. **Push repeated reads off this server.** The snapshot is 1 460 calls at 1.4 KB with
   `no-store`, the largest API route by bytes. A strong `ETag` on the presence snapshot and on
   `/api/summary` lets a client revalidate for a 304 (headers only, no body), and a `since`
   watermark returns only frames newer than what the client already holds. Adding those
   headers is also the precondition for anything shared in front of this container to answer
   for us. This is the lever on the 42% HTTP half.
4. **The header diet.** Now confirmed from both directions: over half the measured API bytes
   are headers, and the KV row is mostly the same overhead at 280 B per call. What every
   publish and API response writes (CORS, cache, server, dates) is the remaining per-call
   cost on the hot endpoints. Cheapest large number left on the page.
5. **Cap what a late joiner downloads.** Table subscribers use
   `nchan_subscriber_first_message oldest` over a 3 000-message / 24 h buffer, in canonical
   (uncompacted) JSON. One spectator or one reload of a long game can pull far more than any
   presence frame, and publishing only counts fanout at publish time, so it never appears in
   `t:total`. Measure one such join — against Render's WebSocket row, not just locally —
   before capping or compacting the replay.
6. **A KV cache in front of the KV cache.** `summary`'s reads are the expensive ones (19 KB
   per response, but inbound and therefore free) and only 12% of the calls; keeping them in
   an NJS shared dict behind a few-second TTL is now a **latency** win, not a byte win. Worth
   doing, ranked here rather than at the top because the bill does not ask for it.
7. **Presence: coalesce instead of broadcasting per event.** Every change is copied to every
   subscriber; one tick carrying the changes since the previous tick is O(1) per interval
   instead of O(subscribers) per event. This is the structural answer to the O(N²) fanout the
   spec already accepts, and the only one left now that compression is unavailable.
8. **Presence: diff before broadcasting, always.** Make the join path diff too — a "join" for
   a user the registry already holds, with no changed field, is a heartbeat wearing the wrong
   label. `topbar.refreshPresence()` already sends the heartbeat verb, so what is left is the
   genuine re-announcers: page reloads, and the game iframe taking over presence from the
   lobby under the same `userId`.
9. **Stop signalling the same departure twice.** 1 021 client leaves and 669 server
   auto-leaves cover ~1 362 unsubscribes. When the socket close already publishes the leave,
   the explicit one is a duplicate broadcast — subject to the shared-userId case `topbar.js`
   documents, where the leave is doing real work.
10. **One frame, one purpose.** `p:challenge` is 4.2 KB per message and `p:other` 2.6 KB, while
    `p:join` is 2.0 KB against `p:change`'s 1.7 KB: whatever rides in `custom`, `options` and
    `meta` is a meaningful slice of every frame. Measure one real join frame field by field
    before trimming — per-field cuts beat protocol work if the fields are the bulk.
11. **Table channels: otherwise leave them alone.** 2.0 MB total, 9.4 KB of auto-leave, 54
    subscriptions. Apart from the replay in item 5 there is nothing there worth touching.
12. **Long term: shard presence.** A per-arena or per-lobby channel turns O(all users) fanout
    into O(visible users), at the cost of a membership index.

### 7.1 Rejected, so they are not re-proposed

- **`nchan_deflate_message_for_websocket`.** Nchan would deflate each message once at publish
  for every permessage-deflate subscriber, which is exactly the shape of this fanout — but
  Cloudflare does not pass the extension header through, so no browser ever negotiates it and
  the directive would only cost shared memory. Closed at the edge, not by us.
- **Tuning `nchan_websocket_ping_interval` (20 s).** Deliberately unchanged: it is keepalive,
  not presence, and moving it trades socket health for bytes nobody asked to save.
- **Heartbeat interval.** Already 0 B of response body at 2 217 calls; the remaining cost is a
  round trip and a header set, which item 3 addresses without touching liveness.

## 8. Where to focus going forward

The bill splits almost evenly between what clients read over HTTP (42%) and what Nchan writes
to their sockets (41%), and the remaining sixth is the container talking to Upstash. Presence
publishes stay the most visible thing on the page and roughly a tenth of the wire, so nothing
below treats the presence protocol as the problem.

1. **Call count on the KV path first** — items 7.1 and 7.2. It is 17% of the bill, it is
   entirely server-side, it is mostly per-call overhead rather than data, and it is measurable
   in two places within the hour (`up.calls`, and Render's Service-Initiated row). Nothing here
   touches presence or the game. If 7.1 (coalescing analytics writes) is judged too invasive,
   7.2 is the item to take first: it is the only remaining change that removes a call without
   inventing any state, and it is the larger of the two in *calls* anyway (arena 41% against
   usage 40%, but arena's calls arrive in pairs and triples that can collapse).
2. **Then the read path** — ETag/conditional GET and a `since` delta on the snapshot and
   `/api/summary`, then the headers themselves (items 7.3, 7.4). This is the 42% half, and the
   only group that takes work *off this server* rather than moving bytes around on it.
3. **Then the WebSocket half, starting with a measurement** — one spectator joining a long
   table, watched against Render's WebSocket row (item 7.5). §6.4 puts the fanout multiplier
   at ~10 and closes the kernel's residual with it; the measurement still owed is per-interface
   `tx_bytes`, which decides whether that residual is fanout or traffic Render never bills.
4. **Then presence volume** — coalescing (7.7) and the duplicate leave (7.9) — since the
   encoding lever is closed at the edge.
5. **Only then** the shape of the frames themselves (7.10).

Shipped since this list was written: this proposal itself (§1–§5), the first instance of rule 8 —
correct verb on resume and no snapshot refetch, worth roughly 1% of the bill. Its one open part
is the resume debounce (§5).

The one thing to resist is adding a new periodic broadcast to solve a bandwidth problem: on
this architecture every periodic broadcast is multiplied by the number of subscribers, and
that multiplier is what makes a presence frame cost more than the state it describes. The
second thing to resist is trusting a byte total from one clock against a share from another:
these counters restart with the container, Render's do not.
