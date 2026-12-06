# NchanClient

A low-level, platform-agnostic transport layer for interacting with an Nchan-powered messaging server. It handles WebSocket subscriptions and HTTP POST publishing, with built-in support for automatic reconnection and server-enriched metadata (`meta`).

## Browser Compatibility

`NchanClient` is designed to work in all modern browsers, including **Safari (Desktop and iOS)**.

- **Reconnection**: Includes exponential backoff logic to handle connection drops common in mobile browsers and background tabs.
- **Standards-based**: Uses standard `WebSocket`, `fetch`, and `globalThis`.
- **Requirements**: Requires a browser supporting `fetch` (Safari 10.1+) and `globalThis` (Safari 12.1+).

## Constructor

```typescript
const client = new NchanClient('your-server.com:8080')
```

- `server`: The hostname and port. The client automatically handles `http/ws` protocol prefixes.

## Publishing

All JSON messages are automatically enriched by the server with a `meta` object containing timing, origin, and message identity information. The server assigns `meta.msgId`; clients must not generate or overwrite it. `meta.ts` is the event timestamp, not a unique message key.

### Presence

Broadcast user join/leave/heartbeat events to the global lobby.

```typescript
await client.publishPresence({
  type: 'join' | 'leave' | 'heartbeat',
  userId: 'user-123',
  userName: 'Alice',
})
```

### Challenges

Broadcast a peer-to-peer game challenge.

```typescript
await client.publishChallenge({
  type: 'offer' | 'accept' | 'decline' | 'cancel',
  challengerId: 'user-1',
  challengerName: 'Alice',
  recipientId: 'user-2',
  ruleType: 'standard',
})
```

### Table Events

Publish game-specific events to a specific table.

```typescript
await client.publishTable(
  'table-xyz',
  {
    type: 'MOVE',
    data: { x: 10, y: 20 },
  },
  'user-123',
) // tableId, message, senderId
```

## Subscribing

Subscription methods return a `Subscription` object. The client will automatically attempt to reconnect with exponential backoff if the connection is lost.

### Global Presence & Challenges

```typescript
const sub = client.subscribePresence('user-123', (data: string) => {
  const msg = JSON.parse(data)
  // msg is either PresenceMessage or ChallengeMessage
  console.log(msg.messageType, msg.meta.ts)
})
```

### Table Events

```typescript
const sub = client.subscribeTable('table-xyz', (data: string) => {
  const msg = JSON.parse(data)
  console.log('Received move:', msg.data)
})
```

### Stopping a Subscription

```typescript
sub.stop() // Closes the WebSocket and prevents reconnection
```

## Internal Reconnection Logic

The client uses an exponential backoff strategy for reconnections:

1.  Immediate attempt on the first connection.
2.  After a disconnect, retry with exponential backoff starting at 8 seconds.
3.  Maximum reconnect delay: 60 seconds, with at most 10 attempts.
4.  Reset: the reconnect counter resets to 0 after a successful `onopen`.
5.  Table resume: a retry sends the last message id Nchan delivered back as
    `last_event_id`, so the server replays only the gap instead of the whole
    channel buffer. The first connection never sends a cursor, so a fresh
    joiner still receives the retained history.

## Data Models

Refer to `src/types.ts` for the full TypeScript interfaces, including the `meta` structure which provides the absolute source of truth for message timing.
