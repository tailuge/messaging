/**
 * Server-enriched metadata added to all messages by Nchan.
 * This is the absolute source of truth for timing.
 *
 * Table frames carry `msgId` (`createIdMeta`) on the wire; the server removes
 * `meta.t` and the client rebuilds `ts` from the Nchan frame id. Presence frames
 * carry no server time: the client stamps a received presence message with
 * `Date.now()`.
 * Presence frames also omit the identity fields from the fanout when they match
 * the frame the server already holds for that user (tune.md). `/api/online/presence`
 * serves the stored presence frame, except that the snapshot projection drops
 * `msgId`, the frame's `type`/`t`, and per-user `meta.t`; the client stamps those
 * records with `Date.now()` when it receives the snapshot.
 */
export interface Meta {
  ts: number // Epoch milliseconds (Source of Truth for time)
  ip?: string // Client remote address
  origin?: string // Origin header value
  method?: string // HTTP method (always POST for publish)
  country?: string // Country code from IP (e.g., "US", "GB", "XX")
  version?: string // Optional client-side software version
  msgId?: string // Server-generated message identity used for reconnect replay suppression
}

/**
 * Seek object for table seeking in the lobby
 */
export interface Seek {
  tableId: string
  ruleType?: string
  // Note: Timing is handled by the wrapping message's meta.ts
}

/**
 * Presence-related messages (user join/leave/heartbeat)
 */
export interface PresenceMessage {
  messageType: "presence"
  type: "join" | "heartbeat" | "leave"
  userId: string
  userName: string
  ruleType?: string
  opponentId?: string | null
  seek?: Seek
  meta?: Meta // Server-enriched metadata (received messages only)
  tableId?: string // Current game/spectating table
  arenaId?: string // Current Arena
  isSpectator?: boolean // True when user is spectating (not playing) at tableId
  isLeaving?: boolean // True when user has sent 'leave' but grace period has not expired
  readonly options?: Record<string, string> // Optional: game-specific configuration
  custom?: Record<string, unknown> // Optional: customisation settings (nested objects flatten to custom.*.* URL params)
}

/**
 * Peer-to-peer challenge request
 */
export interface ChallengeMessage {
  messageType: "challenge"
  type: "offer" | "accept" | "decline" | "cancel"
  challengerId: string
  challengerName: string
  challengeeId: string
  ruleType: string
  tableId?: string // Optional: table created by challenger
  readonly options?: Record<string, string> // Optional: game-specific configuration
  custom?: Record<string, unknown> // Optional: customisation settings (nested objects flatten to custom.*.* URL params)
  nextTurnId?: string // Who goes first on rematch
  meta?: Meta // Server-enriched metadata (received messages only)
}

/**
 * 1-to-1 public-broadcast chat message
 */
export interface ChatMessage {
  messageType: "chat"
  senderId: string
  recipientId: string
  text: string
  meta?: Meta // Server-enriched metadata (received messages only)
}

/**
 * Generic structure for table/game events
 */
export interface TableMessage<T = unknown> {
  type: string
  senderId: string
  data: T // Application-specific payload
  meta?: Meta // Server-enriched metadata (received messages only)
}

/** Payload for table:leave system messages */
export interface TableLeaveData {
  isSpectator?: boolean
}

export function isSpectatorTableLeave(msg: TableMessage): boolean {
  return (
    msg.type === "table:leave" && !!(msg.data as TableLeaveData)?.isSpectator
  )
}

/**
 * Lobby-level information about an active game table
 */
export interface TableInfo {
  tableId: string
  ruleType: string
  players: { id: string; name: string }[]
  spectatorCount: number
  status: "waiting" | "playing" | "finished"
  createdAt: number // Derived from initial join meta.ts
}

/**
 * Derived active game from presence list
 */
export interface ActiveGame {
  tableId: string
  players: { id: string; name: string }[]
  ruleType?: string
}

/**
 * Union type for messages received via the lobby channel
 */
export type LobbyIncomingMessage =
  PresenceMessage | ChallengeMessage | ChatMessage

/**
 * Type guards
 */
export function isPresenceMessage(msg: any): msg is PresenceMessage {
  return msg?.messageType === "presence"
}

export function isChallengeMessage(msg: any): msg is ChallengeMessage {
  return msg?.messageType === "challenge"
}

export function isChatMessage(msg: any): msg is ChatMessage {
  return msg?.messageType === "chat"
}

/**
 * Predicate: can the current user challenge this target?
 * Returns true if target is not self, not in a game, and not seeking
 */
export function canChallenge(
  target: PresenceMessage,
  currentUserId: string
): boolean {
  return target.userId !== currentUserId && !target.tableId && !target.seek
}

/**
 * Predicate: can the current user spectate this target's game?
 * Returns true if target is a player (not spectator) at a different table
 */
export function canSpectate(
  target: PresenceMessage,
  currentTableId?: string
): boolean {
  return (
    !!target.tableId && !target.isSpectator && target.tableId !== currentTableId
  )
}

/**
 * Derived status of a user based on their presence state
 */
export type UserStatus = "available" | "playing" | "spectating"

export function userStatus(user: PresenceMessage): UserStatus {
  if (!user.tableId) return "available"
  if (user.isSpectator) return "spectating"
  return "playing"
}

/**
 * Predicate: is the user in the lobby (not in a game or spectating)?
 */
export function isInLobby(user: PresenceMessage): boolean {
  return !user.tableId
}

/**
 * Filter: derive active games from presence list
 * Returns unique games (one entry per tableId) with their players
 */
export function activeGames(users: PresenceMessage[]): ActiveGame[] {
  const gameMap = new Map<string, ActiveGame>()

  for (const user of users) {
    if (user.tableId) {
      if (!gameMap.has(user.tableId)) {
        gameMap.set(user.tableId, {
          tableId: user.tableId,
          players: [],
          ruleType: user.ruleType,
        })
      }
      gameMap.get(user.tableId)!.players.push({
        id: user.userId,
        name: user.userName,
      })
    }
  }

  return Array.from(gameMap.values())
}

/**
 * Helper to parse incoming Nchan JSON strings
 */
export function parseMessage<T>(data: string): T | null {
  if (!data || data.trim() === "") return null
  try {
    return JSON.parse(data) as T
  } catch (e) {
    console.error("Failed to parse Nchan message:", e)
    return null
  }
}
