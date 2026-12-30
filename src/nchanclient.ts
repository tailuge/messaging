import type {
  PresenceMessage,
  ChallengeMessage,
  TableMessage,
  ChatMessage,
} from "./types"
import { encodeWire, decodeWire, decodeWireValue } from "./wire"

const PATHS = {
  PRESENCE_PUBLISH: "/publish/presence/lobby",
  PRESENCE_SUBSCRIBE: "/subscribe/presence/lobby",
  TABLE_PUBLISH: (tableId: string) => `/publish/table/${tableId}`,
  TABLE_SUBSCRIBE: (tableId: string) => `/subscribe/table/${tableId}`,
} as const

/** Nchan subprotocol that prefixes each frame with its message id and content type. */
const WS_META_SUBPROTOCOL = "ws+meta.nchan"

function presenceDefaults(userId: string, userName: string): PresenceMessage {
  return {
    messageType: "presence",
    type: "join", // inert: snapshot records carry no type; required by the interface
    userId,
    userName,
    tableId: "",
    arenaId: "",
    ruleType: "",
    options: {},
    meta: { ts: Date.now() },
  }
}

function expandSlimNames(names: unknown[]): PresenceMessage[] {
  const users: PresenceMessage[] = []
  for (let i = 0; i + 1 < names.length; i += 2) {
    users.push(presenceDefaults(String(names[i + 1]), String(names[i] ?? "")))
  }
  return users
}

export type Subscription = {
  stop: () => void
  ready: Promise<void>
  onReconnect?: () => void
  /** Last `id:` Nchan sent on this subscription; the resume cursor. */
  readonly lastEventId?: string
}

export class NchanClient {
  private server: string
  private version?: string
  private slimPresence: boolean
  private _recordedMessages: Array<{ raw: string; id?: string }> = []

  constructor(server: string, options?: { slimPresence?: boolean }) {
    this.slimPresence = options?.slimPresence ?? false
    // Ensure server string doesn't end with a slash
    this.server = server.replace(/\/$/, "")

    // If no protocol is provided, determine it based on the environment
    if (!this.server.includes("://")) {
      if (typeof window !== "undefined") {
        // Use current page protocol if available
        const protocol = window.location.protocol // "http:" or "https:"
        this.server = `${protocol}//${this.server}`
      } else {
        // Fallback for non-browser environments
        this.server = `http://${this.server}`
      }
    }
  }

  /**
   * Sets the global version string to be included in all published messages.
   */
  setVersion(version: string): void {
    this.version = version
  }

  private getWsUrl(path: string): string {
    // Replace http with ws, and https with wss
    return this.server.replace(/^http/, "ws") + path
  }

  private getHttpUrl(path: string): string {
    return this.server + path
  }

  private async publish(
    path: string,
    message: any,
    options: { keepalive?: boolean } = {}
  ): Promise<void> {
    const url = this.getHttpUrl(path)

    // Inject version into meta if set
    if (this.version) {
      message.meta = { ...message.meta, version: this.version }
    }

    // Lobby and table publishes use the compact wire form.
    const body = encodeWire(message)

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 20000)
    let response: Response
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: options.keepalive,
        signal: controller.signal,
      })
    } finally {
      clearTimeout(timeout)
    }
    if (!response.ok) {
      throw new Error(`Publish failed: ${response.status}`)
    }
  }

  /**
   * Records a raw message string for debugging/inspection.
   */
  record(raw: string, id?: string): void {
    this._recordedMessages.push({ raw, id })
  }

  /**
   * Returns all recorded messages as canonical JSON strings. Frames are stored
   * raw and decoded on read.
   */
  get recordedMessages(): string[] {
    return this._recordedMessages.map(({ raw, id }) =>
      decodeWire(raw, false, id)
    )
  }

  // Publishing

  async publishPresence(
    // The narrow form is the minimal leave frame (leave.md): no presence record.
    message:
      Omit<PresenceMessage, "messageType"> | { type: "leave"; userId: string },
    options?: { keepalive?: boolean }
  ): Promise<void> {
    return this.publish(
      PATHS.PRESENCE_PUBLISH,
      {
        ...message,
        messageType: "presence",
      },
      options
    )
  }

  /** Refreshes presence through the registry API without publishing routine heartbeats. */
  async publishPresenceHeartbeat(
    message: Omit<PresenceMessage, "messageType">
  ): Promise<void> {
    const body = encodeWire({ ...message, messageType: "presence" })
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 20000)
    let response: Response
    try {
      response = await fetch(this.getHttpUrl("/api/presence/heartbeat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: controller.signal,
      })
    } finally {
      clearTimeout(timeout)
    }
    if (!response.ok)
      throw new Error(`Presence heartbeat failed: ${response.status}`)
  }

  async publishChallenge(
    message: Omit<ChallengeMessage, "messageType">,
    options?: { keepalive?: boolean }
  ): Promise<void> {
    return this.publish(
      PATHS.PRESENCE_PUBLISH,
      {
        ...message,
        messageType: "challenge",
      },
      options
    )
  }

  async publishChat(
    message: Omit<ChatMessage, "messageType" | "meta">,
    options?: { keepalive?: boolean }
  ): Promise<void> {
    return this.publish(
      PATHS.PRESENCE_PUBLISH,
      {
        ...message,
        messageType: "chat",
      },
      options
    )
  }

  async publishTable<T>(
    tableId: string,
    message: Omit<TableMessage<T>, "senderId">,
    senderId: string,
    options?: { keepalive?: boolean }
  ): Promise<void> {
    return this.publish(
      PATHS.TABLE_PUBLISH(tableId),
      {
        ...message,
        senderId,
      },
      options
    )
  }

  // Snapshot

  /**
   * Fetches every currently online user in one call. Snapshot records carry no
   * server time; the client stamps received frames with Date.now().
   * Throws on non-2xx or after a short timeout; the caller decides the fallback.
   */
  async fetchPresenceSnapshot(userId?: string): Promise<{
    users: PresenceMessage[]
    challenges: ChallengeMessage[]
  }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 3000)
    try {
      const params: string[] = []
      if (userId) params.push(`uid=${encodeURIComponent(userId)}`)
      if (this.slimPresence) params.push("s=1")
      const query = params.length > 0 ? `?${params.join("&")}` : ""
      // Default cache mode: the server sends Cache-Control: private, no-cache
      // with an ETag, so the browser stores the body and revalidates it on each
      // call. An unchanged list comes back as a 304 with no body.
      const res = await fetch(this.getHttpUrl(`/api/online/presence${query}`), {
        signal: controller.signal,
      })
      if (!res.ok) throw new Error(`Snapshot failed: ${res.status}`)
      const body = await res.json()
      const users = Array.isArray(body.names)
        ? expandSlimNames(body.names)
        : body.users.map(decodeWireValue)
      return {
        users,
        challenges: (body.challenges ?? []).map(decodeWireValue),
      }
    } finally {
      clearTimeout(timer)
    }
  }

  // Subscribing

  subscribePresence(
    userId: string,
    onMessage: (data: string) => void
  ): Subscription {
    let params = `uid=${encodeURIComponent(userId)}`
    const referrer = typeof document !== "undefined" ? document.referrer : ""
    if (referrer) {
      // Send the referring page only: the server strips the query/fragment
      // before recording it, and game URLs carry long option tails that would
      // otherwise bloat every handshake URL.
      params += `&ref=${encodeURIComponent(referrer.split(/[?#]/)[0])}`
    }
    const path = `${PATHS.PRESENCE_SUBSCRIBE}?${params}`
    // Presence frames leave the server without their coded message type; the
    // subscription knows the channel, so it restores it on receipt.
    return this.subscribe(path, onMessage, { assumePresence: true })
  }

  subscribeTable(
    tableId: string,
    userId: string,
    onMessage: (data: string) => void,
    options?: { isSpectator?: boolean }
  ): Subscription {
    let path = `${PATHS.TABLE_SUBSCRIBE(tableId)}?uid=${encodeURIComponent(userId)}`
    if (options?.isSpectator) {
      path += "&spectator=1"
    }
    // Table frames are the only ones eligible for cursor-based resume (their
    // channel has a replay buffer), so only table subscriptions ask Nchan for
    // message ids. The id on each frame is kept and sent back as
    // `last_event_id` on a reconnect, so only the gap is replayed. Presence
    // stays on the plain ws subprotocol.
    return this.subscribe(path, onMessage, { wsMeta: true })
  }

  private subscribe(
    path: string,
    onMessage: (data: string) => void,
    options?: { wsMeta?: boolean; assumePresence?: boolean }
  ): Subscription {
    const url = this.getWsUrl(path)
    const ts = () => new Date().toISOString().slice(11, 23) // HH:MM:SS.mmm
    let ws: WebSocket | null = null
    let stopped = false
    let reconnectAttempts = 0
    const initialReconnectDelay = 8000
    const maxReconnectDelay = 60000
    let reconnectTimer: any = null
    let firstConnection = true
    /** Opaque Nchan message id from the last ws+meta frame; the resume cursor. */
    let lastEventId: string | undefined
    const CONNECTION_TIMEOUT_MS = 20000
    let connectionTimeoutTimer: any = null

    const subscription: Subscription = {
      stop: () => {
        stopped = true
        if (reconnectTimer) {
          clearTimeout(reconnectTimer)
          reconnectTimer = null
        }
        if (connectionTimeoutTimer) {
          clearTimeout(connectionTimeoutTimer)
          connectionTimeoutTimer = null
        }
        if (ws) {
          ws.close()
          ws = null
        }
      },
      ready: null as any,
      get lastEventId() {
        return lastEventId
      },
    }

    let resolveReady: () => void
    subscription.ready = new Promise<void>((r) => {
      resolveReady = r
    })

    const connect = () => {
      if (stopped) return
      if (ws && ws.readyState <= WebSocket.OPEN) {
        resolveReady()
        return
      }

      // Resume from the last id Nchan sent, so a dropped connection replays only
      // the gap. The id is opaque (whatever followed `id: `) and is only sent on
      // a replacement connection: the first one must still get full history.
      const resumeAt =
        options?.wsMeta && !firstConnection && lastEventId
          ? lastEventId
          : undefined
      if (resumeAt) {
        console.log(`reconnecting at ${resumeAt}`)
      }
      const socketUrl = resumeAt ? withResumeCursor(url, resumeAt) : url
      //console.log(`[NchanClient ${ts()}] Connecting to ${socketUrl} (attempt ${reconnectAttempts + 1})`);
      const socket = options?.wsMeta
        ? new globalThis.WebSocket(socketUrl, WS_META_SUBPROTOCOL)
        : new globalThis.WebSocket(socketUrl)
      ws = socket

      if (connectionTimeoutTimer) {
        clearTimeout(connectionTimeoutTimer)
      }
      connectionTimeoutTimer = setTimeout(() => {
        console.warn(
          `[NchanClient ${ts()}] Connection to ${url} timed out after ${CONNECTION_TIMEOUT_MS}ms, forcing reconnect`
        )
        ws?.close()
      }, CONNECTION_TIMEOUT_MS)
      connectionTimeoutTimer.unref?.()

      socket.onmessage = (event) => {
        let raw = event.data as string
        let messageId: string | undefined
        // ws+meta.nchan prefixes the body with `id: ...` and an optional
        // `content-type: ...` line, then a blank line. Only strip when the
        // server actually negotiated the subprotocol; a stripped body is
        // identical to the plain-ws frame.
        if (options?.wsMeta && socket.protocol === WS_META_SUBPROTOCOL) {
          const headerEnd = raw.indexOf("\n\n")
          if (headerEnd !== -1) {
            const id = readHeader(raw.slice(0, headerEnd), "id")
            if (id) {
              lastEventId = id
              messageId = id
            }
            raw = raw.slice(headerEnd + 2)
          }
        }
        this.record(raw, messageId)
        onMessage(decodeWire(raw, options?.assumePresence === true, messageId))
      }

      socket.onopen = () => {
        const isReconnect = !firstConnection
        firstConnection = false
        reconnectAttempts = 0
        if (reconnectTimer) {
          clearTimeout(reconnectTimer)
          reconnectTimer = null
        }
        if (connectionTimeoutTimer) {
          clearTimeout(connectionTimeoutTimer)
          connectionTimeoutTimer = null
        }
        //console.log(`[NchanClient ${ts()}] Connected to ${url}`);
        resolveReady()
        if (isReconnect && subscription.onReconnect) {
          subscription.onReconnect()
        }
      }

      socket.onclose = (_event) => {
        //console.log(`[NchanClient ${ts()}] Connection closed: ${url} (code=${event.code}, reason="${event.reason}", wasClean=${event.wasClean})`);
        if (connectionTimeoutTimer) {
          clearTimeout(connectionTimeoutTimer)
          connectionTimeoutTimer = null
        }
        if (!stopped) {
          if (reconnectAttempts >= 10) {
            console.error(
              `[NchanClient ${ts()}] Max reconnect attempts reached for ${url}, giving up`
            )
            return
          }
          const delay = Math.min(
            Math.pow(2, reconnectAttempts) * initialReconnectDelay,
            maxReconnectDelay
          )
          reconnectAttempts++
          //console.log(`[NchanClient ${ts()}] Reconnecting in ${delay}ms (attempt ${reconnectAttempts})`);
          reconnectTimer = setTimeout(connect, delay)
          reconnectTimer.unref?.()
        }
      }

      socket.onerror = (event) => {
        console.error(`[NchanClient ${ts()}] WebSocket error on ${url}:`, event)
        socket.onerror = null
        socket.close()
      }
    }

    connect()

    return subscription
  }
}

/** Reads one `name: value` line out of a ws+meta.nchan header block. */
function readHeader(block: string, name: string): string | undefined {
  for (const line of block.split("\n")) {
    const colon = line.indexOf(":")
    if (colon === -1) continue
    if (line.slice(0, colon).trim() !== name) continue
    const value = line.slice(colon + 1).trim()
    if (value) return value
  }
  return undefined
}

/** Adds the opaque Nchan resume cursor to a WebSocket subscribe URL. */
function withResumeCursor(url: string, lastEventId: string): string {
  const separator = url.includes("?") ? "&" : "?"
  return `${url}${separator}last_event_id=${encodeURIComponent(lastEventId)}`
}
