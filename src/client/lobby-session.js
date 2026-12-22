import { LitElement, html, css } from "lit"
import { MessagingClient } from "../index.ts"
import { userStore } from "./user-store.js"
import {
  INITIAL_STATE,
  reduce,
  flag,
  formatVersion,
  CLIENTVERSION,
  NCHANBASE,
  spectateUrl,
} from "./utils.js"
import { logUsage } from "./logusage.js"
import { THEME_VARS } from "./styles.js"
import "./challenge-banner.js"
import "./challenge-modal.js"
import "./message-modal.js"

export const BOTS = [
  {
    userId: "bot-clawbreak",
    userName: "ClawBreak",
    isBot: true,
    meta: { country: "BOT" },
  },
  {
    userId: "bot-thefarjaw",
    userName: "TheFarJaw",
    isBot: true,
    meta: { country: "BOT" },
  },
]

/**
 * `<lobby-session>` — the one presence owner on a page.
 *
 * It joins the lobby once and keeps chat and challenges flowing for every
 * slotted child. It renders the shared overlays itself: the challenge banner,
 * the challenge modal, the message window and the offer card. A page with the
 * top bar and no player list still receives and answers offers and chat.
 *
 * Attributes:
 *   handoff         — incoming offers are answered by handing off to the
 *                     lobby page, and incoming chat opens the message window.
 *   rule-type       — presence rule type for the page (e.g. "map").
 *   no-version      — do not publish the build version.
 *
 * Events:
 *   lobby-ready  { lobby }
 *   lobby-state  state
 *   users-change users
 *   chats-change pendingChats
 *   match-ready  { match, userId, userName, custom }
 *   bot-challenge { user, ruleType, options, userId, userName, custom }
 */
class LobbySession extends LitElement {
  static properties = {
    theme: { type: String, reflect: true, attribute: "theme" },
    handoff: { type: Boolean },
    ruleType: { type: String, attribute: "rule-type" },
    noVersion: { type: Boolean, attribute: "no-version" },
  }

  static styles = [
    THEME_VARS,
    css`
      :host {
        display: contents;
      }
      .overlay {
        position: fixed;
        inset: 0;
        z-index: 101;
        pointer-events: none;
      }
      .overlay > * {
        pointer-events: auto;
      }
      challenge-banner {
        position: fixed;
        top: 5rem;
        left: 50%;
        transform: translateX(-50%);
        width: min(26rem, calc(100vw - 1rem));
        z-index: 102;
      }
    `,
  ]

  #state = { ...INITIAL_STATE, settled: false }
  #lobby = null
  #myId
  #myName
  #client
  #pendingChallenge = null
  #pendingMessage = null
  #pendingChats = new Map() // userId → unread count
  #autoChallenge = null
  // Intent carried by the game page's Accept redirect (?acceptTableId=...):
  // accept the challenger's existing offer instead of issuing a new one.
  #incomingAccept = null
  #paused = false

  constructor() {
    super()
    this.#myId = userStore.clientId
    this.#myName = userStore.userName

    const p = new URLSearchParams(location.search)
    const opponentId = p.get("opponent.userId")
    // An opponent param combined with an arena param means the player accepted
    // an Arena challenge while in a game page and was redirected back here.
    // The arena panel (opened by lobby.js for tournamentId) replays the original
    // offer and auto-accepts it through the arena flow, so a fresh regular
    // challenge must not be sent and the params are left for the arena view.
    const arenaParam =
      p.get("tournamentId") || p.get("arenaId") || p.get("arena")
    if (opponentId && !arenaParam) {
      const options = {}
      const tableSize = p.get("tableSize") || p.get("tablesize")
      if (tableSize) options.tableSize = tableSize

      const raceTo = p.get("raceTo") || p.get("raceto")
      if (raceTo) options.raceTo = raceTo

      const shotClock = p.get("shotClock") || p.get("shotclock")
      if (shotClock) options.shotClock = shotClock

      const reds = p.get("reds")
      if (reds) options.reds = reds

      const freeaim = p.get("freeaim")
      if (freeaim) options.freeaim = freeaim

      const collaboration = p.get("collaboration")
      if (collaboration) options.collaboration = collaboration

      // The literal string "false" is truthy, so this still forwards an
      // explicit practice=false. That matters: threecushion's practiceMode
      // defaults to true for non-nineball rules, so dropping it would
      // wrongly launch "Traditional (10)" in practice mode.
      const practice = p.get("practice")
      if (practice) options.practice = practice

      // The game page puts the tableId of the offer the player accepted in
      // the redirect. Carrying it means the returning lobby can send a real
      // accept for a table that already exists rather than re-challenging
      // (a second offer with a new tableId loses to the simultaneous-offer
      // tie-breaker whenever the challenger sorts higher, deadlocking both).
      const acceptTableId = (p.get("acceptTableId") || "").trim()
      const handoff = {
        opponentId,
        opponentName: p.get("opponent.userName") || opponentId,
        ruleType: p.get("ruletype") || "nineball",
        nextTurnId: p.get("nextTurnId"),
        options: Object.keys(options).length > 0 ? options : undefined,
      }

      if (/^[\w-]{1,64}$/.test(acceptTableId)) {
        this.#incomingAccept = { ...handoff, tableId: acceptTableId }
      } else {
        this.#autoChallenge = handoff
      }

      const url = new URL(location.href)
      url.searchParams.delete("opponent.userId")
      url.searchParams.delete("opponent.userName")
      // Strip namespaced customisation keys (custom.*, opponent.custom.*) that the
      // game page echoes back. The lobby reads customisation from localStorage only.
      const staleKeys = []
      for (const key of url.searchParams.keys()) {
        if (key.startsWith("opponent.") || key.startsWith("custom."))
          staleKeys.push(key)
      }
      for (const key of staleKeys) url.searchParams.delete(key)
      url.searchParams.delete("ruletype")
      url.searchParams.delete("nextTurnId")
      url.searchParams.delete("tableSize")
      url.searchParams.delete("tablesize")
      url.searchParams.delete("raceTo")
      url.searchParams.delete("raceto")
      url.searchParams.delete("shotClock")
      url.searchParams.delete("shotclock")
      url.searchParams.delete("reds")
      url.searchParams.delete("freeaim")
      url.searchParams.delete("collaboration")
      url.searchParams.delete("practice")
      // Consumed once: a reload or back-navigation must not replay the accept.
      url.searchParams.delete("acceptTableId")
      history.replaceState(null, "", url)
    }

    let baseUrl = `https://${NCHANBASE}`
    if (
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1"
    ) {
      const protocol = location.protocol === "https:" ? "https:" : "http:"
      baseUrl = `${protocol}//${location.host}`
    }
    this.#client = new MessagingClient({ baseUrl })
  }

  connectedCallback() {
    super.connectedCallback()
    this._syncTheme()
    this._onThemeChanged = () => this._syncTheme()
    document.addEventListener("theme-changed", this._onThemeChanged)
    this._onUserChanged = (e) => {
      this.#myId = e.detail.userId
      this.#myName = e.detail.userName
      if (this.#lobby) {
        this.#lobby
          .updatePresence({ userId: this.#myId, userName: this.#myName })
          .catch((err) => console.error("Failed to update presence:", err))
      } else {
        this._connect().catch((e) => console.error("Lobby connect failed:", e))
      }
    }
    document.addEventListener("user-name-changed", this._onUserChanged)
    this.addEventListener("challenge", this._onListChallenge)
    this.addEventListener("open-chat", this._onListChat)
    this.addEventListener("spectate", this._onListSpectate)
    this._connect().catch((e) => console.error("Lobby connect failed:", e))
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    document.removeEventListener("theme-changed", this._onThemeChanged)
    document.removeEventListener("user-name-changed", this._onUserChanged)
    this.removeEventListener("challenge", this._onListChallenge)
    this.removeEventListener("open-chat", this._onListChat)
    this.removeEventListener("spectate", this._onListSpectate)
    try {
      this.#lobby?.leave()
      this.#client?.stop()
    } catch {}
  }

  _syncTheme() {
    let stored = null
    try {
      stored = localStorage.getItem("theme")
    } catch {
      // Storage can be blocked; the dark default matches the page palette.
    }
    this.theme =
      document.documentElement.getAttribute("theme") || stored || "dark"
  }

  _onListChallenge = (e) => {
    this.openChallenge(e.detail)
  }

  _onListChat = (e) => {
    this.openChat(e.detail)
  }

  _onListSpectate = (e) => {
    const u = e.detail
    window.location.href = spectateUrl({
      tableId: u.tableId,
      userId: this.#myId,
      userName: this.#myName,
      ruleType: u.ruleType || "nineball",
      options: u.options,
    })
  }

  openChallenge(userId) {
    const u = this.#visibleUsers.find((u) => u.userId === userId)
    this.#pendingChallenge = {
      userId,
      userName: u?.userName ?? userId,
    }
    this.requestUpdate()
  }

  openChat(userId) {
    const u = this.#visibleUsers.find((u) => u.userId === userId)
    this.#pendingMessage = {
      userId,
      userName: u?.userName ?? userId,
    }
    this.requestUpdate()
  }

  dispatch(action) {
    const before = this.#state.currentMatch
    this.#state = reduce(this.#state, { ...action, myId: this.#myId })
    if (action.type === "CHALLENGE_MSG") {
      this.#handleAutoChallengeOnMessage(action.payload)
    }
    const match = this.#state.currentMatch
    if (match && (!before || before.tableId !== match.tableId)) {
      this.#emit("match-ready", {
        match,
        userId: this.#myId,
        userName: this.#myName,
        custom: this.localCustom,
      })
    }
    this.#emit("lobby-state", this.#state)
    this.requestUpdate()
  }

  #emit(type, detail) {
    this.dispatchEvent?.(
      new CustomEvent(type, { detail, bubbles: true, composed: true })
    )
  }

  #checkAutoChallenge() {
    // Called from onSettled. By this point handleAutoChallengeOnMessage has
    // already processed any buffered offers reactively during the settle period.
    // We only need to send a challenge if we haven't already and the opponent is online.
    if (!this.#autoChallenge || !this.#state.connected) return
    const opponentId = this.#autoChallenge.opponentId
    if (
      !this.#sentChallenge &&
      this.#state.users.some((u) => u.userId === opponentId)
    ) {
      this.#challenge(
        opponentId,
        this.#autoChallenge.ruleType,
        this.#autoChallenge.options,
        this.#autoChallenge.nextTurnId
      )
    }
  }

  /**
   * Resolves the intent carried by the game page's Accept redirect: publish an
   * accept for the table the challenger already offered.
   *
   * The pending record is seeded first. This lobby has only just loaded and,
   * with no presence replay, holds no record of the offer being accepted, so
   * acceptChallenge() would have nothing to accept and reduce()'s tableId
   * guard would drop the accept locally.
   */
  #acceptIncomingChallenge() {
    const handoff = this.#incomingAccept
    this.#incomingAccept = null
    if (!handoff || !this.#state.connected) return

    if (!this.#users.some((u) => u.userId === handoff.opponentId)) {
      // The challenger has gone. Accepting would strand us at an empty table,
      // so fall back to the re-challenge path (also our auto-accept hook if
      // their offer turns up later).
      this.#autoChallenge = handoff
      this.#checkAutoChallenge()
      return
    }

    this.dispatch({
      type: "CHALLENGE_MSG",
      payload: {
        type: "offer",
        challengerId: handoff.opponentId,
        challengerName: handoff.opponentName,
        challengeeId: this.#myId,
        ruleType: handoff.ruleType,
        tableId: handoff.tableId,
        options: handoff.options,
        nextTurnId: handoff.nextTurnId,
      },
    })
    this.#acceptChallenge(handoff.opponentId, handoff.nextTurnId).catch((e) =>
      console.error("Handoff accept failed:", e)
    )
  }

  #handleAutoChallengeOnMessage(msg) {
    if (
      this.#autoChallenge &&
      (msg.challengerId === this.#autoChallenge.opponentId ||
        msg.challengeeId === this.#autoChallenge.opponentId)
    ) {
      if (msg.type === "decline" || msg.type === "cancel") {
        this.#autoChallenge = null
      }
    }
    if (msg.type === "offer" && msg.challengeeId === this.#myId) {
      if (
        this.#autoChallenge &&
        this.#autoChallenge.opponentId === msg.challengerId
      ) {
        // Capture and clear synchronously so checkAutoChallenge() (fired by
        // onSettled 50ms later) sees #autoChallenge as null and doesn't send
        // a duplicate challenge that races with this accept.
        const nextTurnId = this.#autoChallenge.nextTurnId
        this.#autoChallenge = null
        const sent = this.#sentChallenge
        if (
          sent &&
          sent.challengeeId === msg.challengerId &&
          sent.status === "pending"
        ) {
          // Simultaneous offers: Lower ID accepts
          if (this.#myId < msg.challengerId) {
            this.#acceptChallenge(msg.challengerId, nextTurnId).catch((e) =>
              console.error("Simultaneous auto-accept failed:", e)
            )
          }
        } else {
          // No simultaneous offer from us: Just accept the incoming one
          this.#acceptChallenge(msg.challengerId, nextTurnId).catch((e) =>
            console.error("Auto-join accept failed:", e)
          )
        }
      }
    }
  }

  get state() {
    return this.#state
  }
  get lobby() {
    return this.#lobby
  }
  get users() {
    return this.#state.users
  }
  get visibleUsers() {
    return this.#visibleUsers
  }
  get myId() {
    return this.#myId
  }
  get myName() {
    return this.#myName
  }
  get pendingChats() {
    return this.#pendingChats
  }
  get #users() {
    return this.#state.users
  }
  get #activeChallenge() {
    return Object.values(this.#state.challenges).find(
      (c) => c.challengeeId === this.#myId && c.status === "pending"
    )
  }
  get #sentChallenge() {
    return Object.values(this.#state.challenges).find(
      (c) => c.challengerId === this.#myId
    )
  }

  get #visibleUsers() {
    return [...this.#users, ...BOTS]
  }

  get localCustom() {
    const custom = userStore.getCustom()
    if (custom.emoji === undefined || custom.emoji === null) {
      const country = this.#users.find((u) => u.userId === this.#myId)?.meta
        ?.country
      if (country) return { ...custom, emoji: flag(country).emoji }
    }
    return custom
  }

  async _connect() {
    if (!this.noVersion) {
      this.#client.setVersion(formatVersion(CLIENTVERSION))
    }
    this.#lobby = await this.#client.joinLobby(
      {
        messageType: "presence",
        type: "join",
        userId: this.#myId,
        userName: this.#myName,
        ...(this.ruleType ? { ruleType: this.ruleType } : {}),
      },
      {
        // Counted centrally in the library so every human challenge/accept
        // (lobby and arena) is recorded exactly once. Bot paths never call
        // the library, so they are excluded automatically.
        onChallengeSent: () => logUsage("createTable"),
        onChallengeAccepted: () => logUsage("joinTable"),
      }
    )
    this.#emit("lobby-ready", { lobby: this.#lobby })
    this.dispatch({ type: "CONNECTED", payload: true })
    this.dispatch({ type: "SETTLED", payload: false })
    this.#lobby.onUsersChange((users) => {
      this.dispatch({ type: "USERS_UPDATE", payload: users })
      this.#emit("users-change", users)
    })
    this.#lobby.onChat?.((msg) => {
      if (this.#paused || !msg?.text || !this.handoff) return
      const name =
        this.#users.find((u) => u.userId === msg.senderId)?.userName ||
        msg.senderId
      this.#pendingMessage = { userId: msg.senderId, userName: name }
      this.requestUpdate()
    })
    this.#lobby.onChallenge((msg) => {
      if (msg.options?.tournamentId) return
      if (this.#paused) return
      this.dispatch({ type: "CHALLENGE_MSG", payload: msg })
      if (
        this.#lobby.settled &&
        msg.type === "offer" &&
        msg.challengeeId === this.#myId &&
        document.hidden &&
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        new Notification("Challenge received!", {
          body: `${msg.challengerName} challenged you to ${msg.ruleType}`,
          icon: "/assets/threecushion.png",
        })
      }
    })
    this.#lobby.onSettled(async () => {
      this.dispatch({ type: "SETTLED", payload: true })
      if (this.#incomingAccept) this.#acceptIncomingChallenge()
      else this.#checkAutoChallenge()
      await this.updateComplete
      this.querySelector?.("online-users")?.autoExpandIfSupported?.()
    })
  }

  async #challenge(userId, ruleType, options, nextTurnId) {
    const isAutoChallenge =
      this.#autoChallenge && this.#autoChallenge.opponentId === userId
    if (!isAutoChallenge) this.#autoChallenge = null
    const u = this.#visibleUsers.find((u) => u.userId === userId)
    if (u?.isBot) {
      this.#emit("bot-challenge", {
        user: u,
        ruleType,
        options,
        userId: this.#myId,
        userName: this.#myName,
        custom: this.localCustom,
      })
      return
    }
    const tableId = this.#lobby
      ? await this.#lobby.challenge(
          userId,
          ruleType,
          options,
          nextTurnId,
          this.localCustom
        )
      : "test-" + Math.random().toString(36).slice(2, 4)
    this.dispatch({
      type: "CHALLENGE_SENT",
      payload: {
        challengerId: this.#myId,
        challengeeId: userId,
        recipientName: u?.userName || userId,
        ruleType,
        options,
        tableId,
        nextTurnId,
      },
    })
  }

  async #cancelChallenge() {
    this.#autoChallenge = null
    const s = this.#sentChallenge
    if (s?.status === "pending") {
      if (this.#lobby)
        await this.#lobby.cancelChallenge(s.challengeeId, s.ruleType)
      this.dispatch({ type: "CHALLENGE_DISMISS", payload: s.challengeeId })
    }
  }

  async #acceptChallenge(challengerId, nextTurnId) {
    const c = challengerId
      ? this.#state.challenges[challengerId]
      : this.#activeChallenge
    if (!c) return
    const opts = { ...c.options }
    if (Object.keys(opts).some((k) => k.startsWith("handicap_"))) {
      const myHandicap = localStorage.getItem(`handicap_${c.ruleType}`) || "15"
      opts["handicap_" + this.#myId] = myHandicap
    }
    if (this.#lobby)
      await this.#lobby.acceptChallenge(
        c.challengerId,
        c.ruleType,
        c.tableId,
        opts,
        c.challengerName,
        nextTurnId,
        this.localCustom
      )
    this.dispatch({
      type: "CHALLENGE_MSG",
      payload: {
        type: "accept",
        challengerId: c.challengerId,
        challengerName: c.challengerName,
        challengeeId: this.#myId,
        ruleType: c.ruleType,
        tableId: c.tableId,
        options: opts,
        nextTurnId,
        custom: this.localCustom,
      },
    })
    this.#autoChallenge = null
  }

  // On a handoff page, answering an offer means going to the lobby page, which
  // owns the accept, presence and game launch.
  #handoffAccept() {
    const c = this.#activeChallenge
    if (!c) return
    const url = new URL("../lobby", location.href)
    url.searchParams.set("action", "join")
    url.searchParams.set("acceptTableId", c.tableId)
    url.searchParams.set("ruletype", c.ruleType)
    url.searchParams.set("opponent.userId", c.challengerId)
    url.searchParams.set(
      "opponent.userName",
      c.challengerName || c.challengerId
    )
    if (c.nextTurnId) url.searchParams.set("nextTurnId", c.nextTurnId)
    // Game options (raceTo, reds, shotClock, …) still have to reach the table. The lobby
    // reads the ones it knows and drops the rest, so handicap keys are simply ignored.
    for (const [key, value] of Object.entries(c.options ?? {})) {
      url.searchParams.set(key, String(value))
    }
    location.href = url.toString()
  }

  async #declineChallenge() {
    this.#autoChallenge = null
    const c = this.#activeChallenge
    if (!c) return
    if (this.#lobby)
      await this.#lobby.declineChallenge(
        c.challengerId,
        c.ruleType,
        c.challengerName
      )
    this.dispatch({ type: "CHALLENGE_DISMISS", payload: c.challengerId })
  }

  #clearSentChallenge() {
    this.#autoChallenge = null
    const s = this.#sentChallenge
    if (s) this.dispatch({ type: "CHALLENGE_DISMISS", payload: s.challengeeId })
  }

  logInfo() {
    const data = [...this.#visibleUsers]
      .filter((u) => u.meta?.country !== "BOT")
      .map((u) => {
        const { meta = {}, ...user } = u
        const { ts: _ts, ...restMeta } = meta
        return { ...user, meta: restMeta }
      })
    console.log("=== USERS ===")
    console.log(JSON.stringify(data, null, 2))
    console.log("=== MY INFO ===")
    console.log(JSON.stringify({ myId: this.#myId, myName: this.#myName }))
    console.log("=== NCHAN RECORDED MESSAGES ===")
    console.log(this.#client.recordedMessages)
  }

  pausePresence() {
    this.#lobby?.pauseHeartbeat()
  }

  resumePresence() {
    this.#lobby?.resumeHeartbeat()
    this.refreshPresence()
  }

  refreshPresence() {
    this.#lobby
      ?.syncPresence({ type: "heartbeat" })
      .catch((err) =>
        console.error("lobby-session: refreshPresence failed", err)
      )
  }

  // Chat and challenges belong to the game document while it is open on this
  // page (the challenge page's game iframe): drop them instead of showing
  // windows or offers for them.
  pauseMessages() {
    this.#paused = true
    this.#pendingMessage = null
    this.requestUpdate()
  }

  resumeMessages() {
    this.#paused = false
    this.requestUpdate()
  }

  render() {
    const p = this.#pendingChallenge
    return html`
      <slot></slot>
      <div class="overlay">
        <challenge-banner
          .challenge=${this.#activeChallenge}
          .sent=${this.#sentChallenge}
          myId=${this.#myId}
          @accept=${() =>
            this.handoff ? this.#handoffAccept() : this.#acceptChallenge()}
          @decline=${() => this.#declineChallenge()}
          @cancel=${() => this.#cancelChallenge()}
          @dismiss=${() => this.#clearSentChallenge()}
        >
        </challenge-banner>
        <challenge-modal
          .userId=${p?.userId ?? null}
          .userName=${p?.userName ?? ""}
          @confirm=${(e) => {
            const opts = { ...e.detail.options }
            if (opts.handicap) {
              opts["handicap_" + this.#myId] = opts.handicap
              delete opts.handicap
            }
            this.#challenge(p.userId, e.detail.ruleType, opts)
            this.#pendingChallenge = null
          }}
          @message=${() => {
            this.#pendingMessage = { userId: p.userId, userName: p.userName }
            this.#pendingChallenge = null
            this.requestUpdate()
          }}
          @cancel=${() => {
            this.#pendingChallenge = null
            this.requestUpdate()
          }}
        >
        </challenge-modal>
        <message-modal
          .lobby=${this.#lobby}
          .paused=${this.#paused}
          .targetId=${this.#pendingMessage?.userId ?? null}
          .targetName=${this.#pendingMessage?.userName ?? ""}
          @close=${() => {
            this.#pendingMessage = null
            this.requestUpdate()
          }}
          @unread-changed=${(e) => {
            this.#pendingChats = new Map(this.#pendingChats).set(
              e.detail.userId,
              e.detail.count
            )
            this.#emit("chats-change", this.#pendingChats)
            this.requestUpdate()
          }}
        >
        </message-modal>
      </div>
    `
  }
}

customElements.define("lobby-session", LobbySession)
