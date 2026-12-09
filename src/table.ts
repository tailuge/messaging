import { NchanClient, Subscription } from "./nchanclient"
import {
  TableMessage,
  TableLeaveData,
  isSpectatorTableLeave,
  parseMessage,
  PresenceMessage,
} from "./types"
import { Lobby } from "./lobby"

/**
 * Configuration for the bounded application-publish outbox.
 */
export interface TableOutboxOptions {
  /** Max queued publishes before publish() rejects. Default 1000. */
  maxSize?: number
  /** Base retry delay on publish failure (doubles each attempt). Default 4000ms. */
  initialRetryDelayMs?: number
  /** Maximum retry delay. Default 30000ms. */
  maxRetryDelayMs?: number
}

interface PendingPublish<T> {
  type: string
  data: T
  resolve: () => void
  reject: (err: Error) => void
}

/**
 * Represents a specific communication channel for a 2-player/spectator scenario at a table.
 * Uses `any` as default for internal storage flexibility; consumers should use `unknown` or specific types.
 */
export class Table<T = any> {
  private subscription: Subscription | null = null
  private isJoined = false
  private isClosed = false
  /** True once the subscription socket has opened (vs. still connecting). */
  private socketEstablished = false
  /** Bounded application-publish outbox. */
  private readonly maxOutboxSize: number
  private readonly initialRetryDelayMs: number
  private readonly maxRetryDelayMs: number
  private publishQueue: PendingPublish<T>[] = []
  private flushing = false
  private flushPromise: Promise<void> | null = null
  private retryAttempt = 0
  /** In-flight join operation; concurrent join() calls share it. */
  private joinPromise: Promise<void> | null = null
  private messageListeners: ((event: TableMessage<T>) => void)[] = []
  private spectatorListeners: ((spectators: PresenceMessage[]) => void)[] = []
  private opponentLeftListeners: (() => void)[] = []
  private opponentRejoinedListeners: (() => void)[] = []
  public opponentLeft = false

  public readonly bothJoined: Promise<void>
  private resolveBothJoined!: () => void
  private bothJoinedListeners: (() => void)[] = []
  private bothJoinedResolved = false
  private seenIds = new Set<string>()
  /** Last `joined` server timestamp per opponent sender (auto-leave grace). */
  private opponentJoinTs = new Map<string, number>()
  private preJoinQueue: TableMessage<T>[] = []
  /**
   * Reconnect replay dedup. A reconnect resumes from the last message id, but
   * any overlap at the resume point — or a replay from `oldest` when no cursor
   * was available — re-delivers messages already processed. Preferred key:
   * the server-generated per-message `msgId`, which survives the server
   * round-trip (the server stamps it; src/wire.ts restores its compact key). Server `meta.ts` has millisecond
   * granularity, so two DISTINCT messages can share a ts — a ts-only dedup
   * would drop the second one and, e.g., strand the bothJoined handshake.
   * FIFO-bounded to the message buffer size (3000) with headroom.
   */
  private seenMsgIds = new Map<string, true>()
  private static readonly MAX_SEEN_MSG_IDS = 8192
  /**
   * Window in which a server auto-leave is treated as belonging to the
   * connection the opponent has already replaced (see isStaleAutoLeave).
   */
  private static readonly AUTO_LEAVE_GRACE_MS = 1000
  /** True once leave() has completed; join() rejects afterwards. */
  public get closed(): boolean {
    return this.isClosed
  }

  constructor(
    private nchan: NchanClient,
    public readonly tableId: string,
    public readonly userId: string,
    private lobby?: Lobby,
    public readonly isSpectator = false,
    onMessage?: (event: TableMessage<T>) => void,
    onBothJoined?: () => void,
    /** Internal: invoked after teardown so the owning client can drop the closed session. */
    private onClosed?: () => void,
    outbox?: TableOutboxOptions
  ) {
    this.maxOutboxSize = outbox?.maxSize ?? 1000
    this.initialRetryDelayMs = outbox?.initialRetryDelayMs ?? 4000
    this.maxRetryDelayMs = outbox?.maxRetryDelayMs ?? 30000
    this.bothJoined = new Promise<void>((resolve) => {
      this.resolveBothJoined = () => {
        if (this.bothJoinedResolved) return
        this.bothJoinedResolved = true
        // Fire onBothJoined callbacks FIRST, so consumers' flags are set
        // before we drain queued messages into onMessage.
        this.bothJoinedListeners.forEach((cb) => cb())
        // Now drain queued messages synchronously. By this point bothJoinedResolved
        // is true and all onBothJoined callbacks have run, so any consumer checking
        // a flag set in onBothJoined will see it as set when onMessage fires.
        const queued = this.preJoinQueue.splice(0)
        queued.forEach((msg) => this.messageListeners.forEach((cb) => cb(msg)))
        resolve()
      }
    })
    if (onMessage) {
      this.messageListeners.push(onMessage)
    }
    if (onBothJoined) {
      this.bothJoinedListeners.push(onBothJoined)
    }
  }

  /**
   * Joins the table: creates exactly one subscription and, for players, one
   * initial `joined` handshake per join cycle. Idempotent: concurrent calls
   * share one in-flight operation and calls after the table is ready are
   * no-ops. Rejects once the table has been closed via leave().
   *
   * Deliberately not `async`: concurrent callers must receive the very same
   * Promise object (an `async` wrapper would create a new one per call).
   */
  join(): Promise<void> {
    if (this.isClosed) {
      return Promise.reject(
        new Error(`Cannot join table ${this.tableId}: table is closed`)
      )
    }
    if (this.isJoined) return Promise.resolve()
    if (this.joinPromise) return this.joinPromise

    this.joinPromise = this.doJoin().finally(() => {
      this.joinPromise = null
    })
    return this.joinPromise
  }

  private async doJoin(): Promise<void> {
    if (this.isClosed) return

    this.subscription = this.nchan.subscribeTable(
      this.tableId,
      this.userId,
      (data) => {
        this.handleIncomingMessage(data)
      },
      { isSpectator: this.isSpectator }
    )
    // The transport reconnects internally, keeping the same Subscription and
    // Table object; re-announce the handshake and flush the outbox per
    // replacement connection.
    this.subscription.onReconnect = () => this.handleReconnect()
    try {
      await this.subscription.ready
    } catch (e) {
      this.subscription.stop()
      throw e
    }
    this.socketEstablished = true

    // The table may have been closed while the subscription was connecting.
    if (this.isClosed) {
      this.subscription.stop()
      return
    }

    if (!this.isSpectator) {
      try {
        // Control path: never queued behind application publishes (handshake
        // deadlock), retried until accepted so bothJoined cannot hang.
        await this.publishControl("joined", { id: this.userId })
      } catch (e) {
        // The handshake could not be announced. Tear the subscription down so a
        // retry starts clean instead of a broken half-joined state with a
        // duplicate subscription.
        this.subscription.stop()
        throw e
      }
    }
    if (this.isClosed) {
      this.subscription?.stop()
      return
    }
    this.isJoined = true
  }

  /**
   * Broadcast an event to all participants at the table.
   *
   * Publishes are enqueued to a single bounded outbox, sent serially and in
   * order by a flusher, and retried with exponential backoff until the server
   * accepts them. Publishes issued before the subscription is live are held
   * until readiness. The promise resolves when the server accepted the POST;
   * it rejects if the table is closed or the queue is full. This is not a
   * guarantee of remote delivery — applications needing state recovery should
   * use acks or a replayable state protocol.
   */
  publish(type: string, data: T): Promise<void> {
    if (this.isClosed) {
      return Promise.reject(
        new Error(`Cannot publish to table ${this.tableId}: table is closed`)
      )
    }
    if (this.publishQueue.length >= this.maxOutboxSize) {
      return Promise.reject(
        new Error(
          `Table ${this.tableId} publish queue is full (max ${this.maxOutboxSize})`
        )
      )
    }
    return new Promise<void>((resolve, reject) => {
      this.publishQueue.push({ type, data, resolve, reject })
      void this.flush()
    })
  }

  /**
   * Reconnect handling: the transport replaced our connection, so re-announce
   * the `joined` handshake for the new connection (control path — fixes the
   * server-restart dead-table hang) and kick the outbox so any publishes
   * queued during the gap are sent. Keeps the same Table object and listeners.
   */
  private handleReconnect(): void {
    if (this.isClosed || !this.isJoined) return
    if (!this.isSpectator) {
      this.publishControl("joined", { id: this.userId }).catch((e) => {
        console.error(`Table ${this.tableId} re-announced joined failed:`, e)
      })
    }
    // Kick the flusher so publishes held or queued during the gap are sent.
    void this.flush()
  }

  /**
   * Direct publish with retry, used for internal control messages (e.g.
   * `joined`). Bypasses the application outbox so a control handshake can
   * never wait behind (or be starved by) application publishes.
   */
  private publishControl(type: string, data: unknown): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const attempt = (retries: number): void => {
        if (this.isClosed) {
          reject(
            new Error(
              `Cannot publish control message to closed table ${this.tableId}`
            )
          )
          return
        }
        this.nchan
          .publishTable(this.tableId, { type, data }, this.userId)
          .then(() => resolve())
          .catch((e: Error) => {
            if (this.isClosed) {
              reject(e)
              return
            }
            const delay = Math.min(
              Math.pow(2, retries + 1) * this.initialRetryDelayMs,
              this.maxRetryDelayMs
            )
            setTimeout(() => attempt(retries + 1), delay)
          })
      }
      attempt(0)
    })
  }

  /** Starts the serial flusher if it is not already running. */
  private flush(): Promise<void> {
    if (this.flushing && this.flushPromise) return this.flushPromise
    this.flushing = true
    this.flushPromise = this.runFlush().finally(() => {
      this.flushing = false
      this.flushPromise = null
      // A publish may have arrived in the window between the flusher's loop
      // exiting (queue momentarily empty) and this finally releasing the lock;
      // it grabbed the dead in-flight promise and would otherwise hang forever.
      // Restart the flusher so it is processed. (Without this, sequential
      // awaited publishes like `await publish(a); await publish(b)` deadlock.)
      if (this.publishQueue.length > 0 && !this.isClosed) {
        void this.flush()
      }
    })
    return this.flushPromise
  }

  /** Sends queued publishes one at a time, in order, retrying on failure. */
  private async runFlush(): Promise<void> {
    while (this.publishQueue.length > 0 && !this.isClosed) {
      // Per design decision 1, hold application publishes until the
      // subscription is live when a join is in flight.
      if (!this.socketEstablished && this.joinPromise) {
        try {
          await this.joinPromise
        } catch {
          // Join failed; the retry loop owns delivery from here.
        }
      }
      if (this.isClosed) break

      const item = this.publishQueue.shift()!
      try {
        await this.nchan.publishTable(
          this.tableId,
          { type: item.type, data: item.data },
          this.userId
        )
        this.retryAttempt = 0
        item.resolve()
      } catch (e) {
        if (this.isClosed) {
          item.reject(e as Error)
          return
        }
        // Keep the failed item at the head so retries preserve order.
        this.publishQueue.unshift(item)
        await this.delay(this.nextRetryDelay())
      }
    }
  }

  private nextRetryDelay(): number {
    const delay = Math.min(
      Math.pow(2, this.retryAttempt + 1) * this.initialRetryDelayMs,
      this.maxRetryDelayMs
    )
    this.retryAttempt++
    return delay
  }

  private delay(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms))
  }

  /**
   * Subscribe to opponent departure (explicit leave or timeout).
   */
  onOpponentLeft(callback: () => void): void {
    this.opponentLeftListeners.push(callback)
    if (this.opponentLeft) {
      callback()
    }
  }

  /**
   * Subscribe to opponent rejoin.
   */
  onOpponentRejoined(callback: () => void): void {
    this.opponentRejoinedListeners.push(callback)
  }

  /**
   * Subscribe to changes in the spectator list.
   * Note: In a real implementation, this would track presence messages on the table channel.
   */
  onSpectatorChange(callback: (spectators: PresenceMessage[]) => void): void {
    this.spectatorListeners.push(callback)
  }

  /**
   * Leave the table and stop all subscriptions.
   */
  async leave(options: { isTeardown?: boolean } = {}): Promise<void> {
    if (this.isClosed) return
    // Mark closed immediately so new publishes reject, the flusher stops, and
    // the control path aborts its retries.
    this.isClosed = true

    // Only send leave message on explicit user action, not on page hide/teardown
    if (!options.isTeardown) {
      try {
        await this.nchan.publishTable(
          this.tableId,
          {
            type: "table:leave",
            data: (this.isSpectator ? { isSpectator: true } : {}) as T &
              TableLeaveData,
          },
          this.userId
        )
        // Small delay to ensure message is dispatched before closing the socket
        await new Promise((r) => setTimeout(r, 100))
      } catch (e) {
        console.error("Error leaving table:", e)
      }
    }

    // Clear lobby presence if we have one
    if (this.lobby) {
      await this.lobby.updatePresence({ tableId: undefined })
    }

    // If the socket is still connecting, do NOT close it here: aborting a
    // still-connecting socket would prevent the server from ever establishing
    // the subscription, so its unsubscribe `table:leave` would never fire. The
    // in-flight doJoin() closes it itself once established (it sees `closed`
    // and tears down). Once established, close it directly.
    if (this.socketEstablished) {
      this.subscription?.stop()
    }
    this.messageListeners = []
    this.spectatorListeners = []
    this.opponentLeftListeners = []
    this.opponentRejoinedListeners = []
    this.opponentJoinTs.clear()
    this.isJoined = false
    this.joinPromise = null
    // Reject any held publishes: every held publish settles exactly once and
    // no stale async work can send them after the table is closed.
    this.rejectQueuedPublishes()
    // Notify the owning client so the closed session is dropped and later
    // joins create a fresh session.
    this.onClosed?.()
  }

  private rejectQueuedPublishes(): void {
    while (this.publishQueue.length > 0) {
      const item = this.publishQueue.shift()!
      item.reject(
        new Error(`Table ${this.tableId} publish cancelled: table closed`)
      )
    }
  }

  private handleIncomingMessage(data: string): void {
    const msg = parseMessage<TableMessage<T>>(data)
    if (!msg || !msg.type) return

    // Internal replay dedup: a reconnect resumes from the last message id, so
    // the overlap at the resume point (or a replay from `oldest` when there was
    // no cursor) re-delivers messages already processed. Dedup by the
    // per-message msgId, robust against same-millisecond ts collisions. This
    // runs before system-message handling so replayed `joined`/`table:leave`
    // cannot re-trigger opponent-left/rejoin notifications. Messages without
    // server metadata (e.g. unit fixtures) are always delivered.
    const msgId = msg.meta?.msgId
    if (typeof msgId === "string") {
      if (this.seenMsgIds.has(msgId)) return
      this.seenMsgIds.set(msgId, true)
      // FIFO-bounded: the channel buffer holds 3000 messages, so only that
      // many need remembering across a reconnect replay.
      if (this.seenMsgIds.size > Table.MAX_SEEN_MSG_IDS) {
        const oldest = this.seenMsgIds.keys().next().value
        if (oldest !== undefined) this.seenMsgIds.delete(oldest)
      }
    }

    // Handle system messages internally and filter them from generic onMessage.
    if (msg.type === "table:leave") {
      if (
        msg.senderId !== this.userId &&
        !isSpectatorTableLeave(msg) &&
        !this.isStaleAutoLeave(msg)
      ) {
        this.notifyOpponentLeft()
      }
      return // Filter out internal "table:leave" messages from onMessage listeners
    }

    if (msg.type === "joined") {
      // Remember when each opponent last announced itself. The server auto-leave
      // for that sender's *previous* connection can arrive right after this
      // join, so the timestamp is what tells the two apart (isStaleAutoLeave).
      if (msg.senderId !== this.userId && typeof msg.meta?.ts === "number") {
        this.opponentJoinTs.set(msg.senderId, msg.meta.ts)
      }

      const joinData = msg.data as any
      const joinedId = joinData?.id || msg.senderId
      if (joinedId) {
        this.seenIds.add(joinedId)
        if (this.seenIds.size >= 2) {
          this.resolveBothJoined()
        }

        // Detect rejoin if it is the opponent, bothJoined has resolved, and opponentLeft is currently true
        if (
          this.bothJoinedResolved &&
          joinedId !== this.userId &&
          this.opponentLeft
        ) {
          this.opponentLeft = false
          this.opponentRejoinedListeners.forEach((cb) => cb())
        }
      }
      return // Filter out internal "joined" messages from generic onMessage listeners
    }

    // Notify message listeners
    if (!this.isSpectator && !this.bothJoinedResolved) {
      // Queue messages that arrive before both players have joined.
      // They will be drained synchronously when resolveBothJoined() fires,
      // guaranteeing bothJoinedResolved is true before any onMessage callback runs.
      this.preJoinQueue.push(msg)
      return
    }
    this.messageListeners.forEach((cb) => cb(msg))
  }

  /**
   * True for a server-generated auto-leave that belongs to a connection the
   * opponent has already replaced.
   *
   * On a page refresh the new page's `joined` can be published before nginx
   * notices the old socket is gone (the dead peer is often only detected when
   * the next broadcast write fails), so the unsub hook's `table:leave` for the
   * *previous* subscription lands a millisecond or two after the new join —
   * consecutive `msgId`s, ascending, in true channel order. Applying it would
   * latch `opponentLeft` for an opponent who is already back, and no later
   * `joined` arrives to clear it.
   *
   * Only server-generated leaves qualify: table publishes carry no `origin`
   * (src/nchanclient.ts -> the server's createIdMeta), while the unsub hook
   * stamps `origin: "internal"`. An explicit leave is never ignored, and
   * spectator departures and our own leave are filtered before this runs.
   * Timestamps are server stamps, so no local clock is involved.
   */
  private isStaleAutoLeave(msg: TableMessage<T>): boolean {
    if (msg.meta?.origin !== "internal") return false
    const joinedAt = this.opponentJoinTs.get(msg.senderId)
    if (joinedAt === undefined) return false
    const ts = msg.meta.ts
    if (typeof ts !== "number") return false
    return ts - joinedAt < Table.AUTO_LEAVE_GRACE_MS
  }

  private notifyOpponentLeft(): void {
    if (this.opponentLeft) return // Only notify once
    this.opponentLeft = true
    this.opponentLeftListeners.forEach((cb) => cb())
  }
}
