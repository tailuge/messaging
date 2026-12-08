# AGENTS.md

## Commands

```bash
npm run test            # Run Jest unit & integration tests
npm run coverage        # Run the Jest suite with coverage
npm run test:debug      # Run Playwright browser tests (builds and starts Docker first)
npm run lint            # Type check (tsc) + oxlint
npm run lint:html       # Validate the client HTML with html-validate
npm run prettify        # Prettier format (src/, test/, client HTML, root js/ts/json)
npm run prettify:check  # Verify formatting without writing
npm run clientbump      # Bump CLIENTVERSION in src/client/utils.js
npm run build           # Build the library (tsc + esbuild) and the Lit client
npm run build:lit       # Bundle only the Lit client into docker/html
npm run docker:start    # Build the image and start the Nchan container on port 80
npm run docker:stop     # Stop the Nchan Docker container
npm run docker:logs     # Tail the container logs
npm run docker:build    # Alias for build:all (client bump + build + start Docker)
npm run build:all       # Bundle client + build & start Docker (serves the lobby on port 80)
npm run screenshot:iphone # Screenshot the locally served lobby
```

## Working with the user

- **Browserless**: for remote-browser work (screenshots, scraping, headless checks) use the
  Browserless endpoint. The token is `BROWSERLESS_TOKEN` in `.env` (gitignored) — never commit it or
  paste it into source or output. See [browserless.md](browserless.md) for the curl/Playwright
  snippets.
- **UI changes: do not self-verify.** For client/UI work, run `npm run lint` (and the build if the
  bundle changed) and then **ask the user to verify manually** — do not rebuild the Docker image or
  run browser/screenshot checks as a substitute for their eyes.

## Project Overview

This project consists of two parts:
- **Library**: A stateful messaging library exported as the npm package `tailuge/billiards` (from `src/`)
- **Client**: A Lit-based web client for the billiards lobby and game interface (from `src/client/`)

## System Setup & Deployment

The project is a stateful messaging library designed to handle presence and real-time synchronization using Nchan as the transport layer.

### Local Development
- **Transport**: Requires a running Nchan instance. Use `npm run docker:start` to build and start one locally (container `nchan-test-client`, lobby on `http://localhost/lobby.html`, logs via `npm run docker:logs`).
- **Client demo**: the Lit lobby served from `docker/html/` demonstrates presence, challenge and arena flows — `npm run build:all`, then open `http://localhost/lobby.html`.

### Screenshots

To look at the client (lobby UI), serve it and take a screenshot:

```bash
npm run build:all         # bundle the client, build the image, start Nchan on port 80
npm run screenshot:iphone # writes screenshots/lobby-iphone.png
```

`npm run build:all` is what fires up Docker, so run it first — `screenshot:iphone` only loads the
page and does not start anything. It runs `scripts/screenshot-webkit.mjs`, which opens
`http://localhost/lobby.html` in Playwright's WebKit at iPhone 15 size and writes a full-page PNG
(requires the WebKit browser: `npx playwright install --with-deps webkit`).

Overrides via env vars: `URL` (default `http://localhost/lobby.html`), `OUT` (default
`screenshots/lobby-iphone.png`), `DEVICE` (default `iPhone 15`). `scripts/screenshot.mjs` is the
same idea for arbitrary pages/devices and takes `url out device selector` as arguments.

### Nchan Configuration
The library interacts with the following Nchan endpoints:
- `/subscribe/presence/lobby`: Presence and challenge tracking.
- `/publish/presence/lobby`: Heartbeats, join/leave, and challenge events.
- `/subscribe/table/:tableId`: Table-specific messaging.
- `/publish/table/:tableId`: Game moves and table events.

## Project Structure

**Library (`src/`)** - The npm package `tailuge/billiards`:
```
src/
  messagingclient.ts # Main entry point & lifecycle management
  lobby.ts           # Presence, pruning, and challenges
  table.ts           # Table-specific messaging logic (players and spectators)
  nchanclient.ts     # Low-level Nchan pub/sub transport
  types.ts           # Shared TypeScript interfaces
  utils/             # Internal utilities (UID generation, etc.)
```

**Client (`src/client/`)** - The web interface:
```
src/client/
  lobby.js           # Main lobby component
  info-panel.js      # Lower stats panel: trophy cabinet, HiScores, history, rankings
  online-panel.js    # Active users panel
  user-store.js      # User state management
  styles.js          # Shared CSS
  utils.js           # Client utilities (icons, formatting, etc.)
test/
  messagingclient.spec.ts # Integration tests for the full flow
  nchanclient.spec.ts     # Tests for the transport layer
playwright/
  debug-connection.spec.ts # Browser-level connection tests
docker/
  Dockerfile         # Nginx + Nchan + NJS image
  nginx.conf         # Nchan channel configurations
  nchan_meta.js      # NJS script for message enrichment
  html/
    lobby.html       # Single-file lobby implementation (Lit)
```

## Testing Strategy

- **Integration (Jest)**: Uses `testcontainers` to spin up a real Nchan instance for every test run. Focuses on state management (pruning, heartbeats, table joining).
- **Browser (Playwright)**: Verifies WebSocket connectivity and event handling within a real browser environment.
- **Protocol (Shell)**: `docker/testnchan.sh` verifies Nchan endpoint behavior and metadata enrichment via `curl`.

## Nchan Message Enrichment

The Docker container uses Nginx with the Nchan module and an NJS script (`nchan_meta.js`) to enrich published messages with metadata (`meta`).

**How it works:**
1. All `/publish/*` endpoints route through `js_content nchan_meta.publish`
2. The NJS script parses the JSON payload and builds a `meta` object containing:
   - `ts`: ISO timestamp of the request (Source of Truth for timing)
   - `ua`, `origin`, `ip`, `country`, `city`: Request metadata
3. The original payload is merged with `meta` and forwarded to the internal Nchan publisher

**Verification:**
- `npm run test` verifies that `meta` is correctly received and parsed by the client.
- `./docker/testnchan.sh` provides specific assertions for metadata enrichment.

## Nchan Message Retention

Retention is configured per endpoint in `docker/nchan.conf`. Nchan applies a channel's
settings from its last-used **publishing** location, so the values below are the
publisher-side ones (the matching subscriber locations do not override retention).

**Table channels** (`/internal/publish/table/:tableId`):
- `nchan_message_buffer_length`: 3000 messages
- `nchan_message_timeout`: 24 hours

A table keeps its most recent 3000 messages for 24 hours after publication. Late joiners
and spectators (`/subscribe/table/:tableId` uses `nchan_subscriber_first_message oldest`)
receive those retained messages in order before live traffic. Nchan's built-in default
for this setting is 1 hour (`NCHAN_DEFAULT_MESSAGE_TIMEOUT 3600` in the pinned nchan
v1.3.8), so the explicit `24h` is what extends table history beyond an hour.

**Presence channel** (`/internal/publish/presence/lobby`):
- `nchan_message_buffer_length`: 0 (message buffering disabled)
- `nchan_message_timeout`: 0

Presence is live-only: joining or reconnecting clients do **not** receive replayed
presence frames and rely on live join events and heartbeats. The presence snapshot served by
`/api/online/presence` comes from the `presence_live` NJS dict, not from an Nchan buffer.

**Arena chat channels**: 20 messages, 1 hour.

Nchan stores this in its in-memory shared slab (`nchan_shared_memory_size 32M`); no
Redis or disk-backed store is configured. Retained messages are lost on restart/reload
(including container redeploys), messages above nginx's body buffer can spill to temp
files, and Nchan evicts old messages/channels when the slab fills.

Note: `/api/tables/recent` (read by `active.html`) is independent of channel retention.
It lists the `tables_seen` NJS dict, populated when a player subscribes and expiring
after 2 days, so it can list a table long after that table's message history is gone.

## Joining with TableId for External Games

When a user is redirected from the lobby to an external game page (e.g., billiards game), the game page can still update the user's presence to show they're "in a table". This provides a consistent view for other users in the lobby.

**Use case:** Players challenge each other in the lobby, then redirect to an external game. The game page starts a new MessagingClient and joins the lobby with the tableId already set, so other lobby users see them as "in game".

**How it works:**

Pass `tableId` in the PresenceMessage when calling `joinLobby()`:

```typescript
// In the game page (e.g., billiards.game.com?id=player1&tableId=table123)
const client = new MessagingClient({ baseUrl: nchanUrl });

// Join lobby with tableId already set - other users will see this player as "at table-123"
const lobby = await client.joinLobby({
  messageType: "presence",
  type: "join",
  userId: urlParams.get("id"),
  userName: urlParams.get("name"),
  tableId: urlParams.get("tableId"),  // This marks the user as "in game"
});
```

**Key points:**
- The `tableId` field in `PresenceMessage` is optional
- When provided on join, other lobby users will see this user as "at table" via `user.tableId`
- This works alongside the normal challenge/accept flow - both set `tableId` in presence
- The presence continues to update via heartbeat, maintaining the "in table" status
- When the user leaves the table or logs out, call `lobby.updatePresence({ tableId: undefined })` to clear the table status

**Page unload behavior:**
When the lobby page is unloaded (navigate away), the library sends a `leave` message to clear the user's presence. This is intentional - it removes the user from the lobby view. The game page is expected to then call `joinLobby()` with `tableId` to re-establish presence as "in game". This ensures:
- No ghost users if redirect fails
- Clean state transition from lobby to game context

This enables lobby users to see which players are currently in games, even when those games are on external pages.

### Game Apps with Presence

For games that want to show online user count (presence) without requiring full lobby functionality:

**Minimal approach - presence only (no tableId):**
```typescript
// Single player or any game that just wants to show online count
const client = new MessagingClient({ baseUrl: nchanUrl });
await client.joinLobby({
  messageType: "presence",
  type: "join",
  userId: "player1",
  userName: "Player One",
  // No tableId - user appears as "available" in lobby
});
```

**Multiplayer - include tableId when playing a game:**
```typescript
// When user starts a multiplayer game
await lobby.updatePresence({ tableId: "table-123" });

// When game ends
await lobby.updatePresence({ tableId: undefined });
```

The `tableId` is optional. Without it, users appear in the lobby as "available" (not at a table). With it, they appear as "in game" at that table. This works for any game - external pages, same-origin apps, or single-player modes that want presence tracking.

### Spectating a Table

Use `MessagingClient.spectateTable(tableId, userId)` for read-only table subscriptions. It reuses the same `Table` API as `joinTable` but does not update lobby presence, and spectator departures (explicit or on disconnect) do not trigger `onOpponentLeft` on player clients.
