import { LitElement, html, css } from "lit"
import { userStore } from "./user-store.js"
import { UserSlotManager } from "./user-slot-manager.js"
import { BOTS } from "./lobby-session.js"
import "./user-list.js"

/**
 * `<online-users>` — the live player list, bound to the ancestor
 * `<lobby-session>`.
 *
 * It renders the lobby's own `<user-list>` with stable slots and forwards the
 * list's `challenge`, `open-chat` and `spectate` events, which the session
 * handles. Use the `sidebar` attribute when the list fills a column.
 */
class OnlineUsers extends LitElement {
  static properties = {
    sidebar: { type: Boolean },
    _slots: { state: true },
    _users: { state: true },
    _state: { state: true },
    _pendingChats: { state: true },
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
    }
    :host([sidebar]) {
      flex: 1 1 auto;
      min-height: 0;
    }
    :host([sidebar]) user-list {
      flex: 1 1 auto;
      min-height: 0;
    }
  `

  #slotManager = new UserSlotManager()
  #session = null

  constructor() {
    super()
    this._slots = []
    this._users = []
    this._state = null
    this._pendingChats = new Map()
  }

  connectedCallback() {
    super.connectedCallback()
    this.#session = this.closest("lobby-session")
    this._onUsers = (e) => this.#applyUsers(e.detail)
    this._onState = (e) => {
      this._state = e.detail
    }
    this._onChats = (e) => {
      this._pendingChats = e.detail
    }
    this._onUserName = () => this.requestUpdate()
    this.#session?.addEventListener("users-change", this._onUsers)
    this.#session?.addEventListener("lobby-state", this._onState)
    this.#session?.addEventListener("chats-change", this._onChats)
    document.addEventListener("user-name-changed", this._onUserName)
    if (this.#session) {
      if (this.#session.state) this._state = this.#session.state
      this._pendingChats = this.#session.pendingChats
      if (this.#session.lobby) this.#applyUsers(this.#session.users)
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#session?.removeEventListener("users-change", this._onUsers)
    this.#session?.removeEventListener("lobby-state", this._onState)
    this.#session?.removeEventListener("chats-change", this._onChats)
    document.removeEventListener("user-name-changed", this._onUserName)
  }

  #applyUsers(users) {
    this._users = Array.isArray(users) ? users : []
    const myId = userStore.clientId
    const allVisible = [...this._users, ...BOTS].filter(
      (u) => u.userId !== myId
    )
    this.#slotManager.update(allVisible)
    this._slots = this.#slotManager.getSlots()
  }

  async autoExpandIfSupported() {
    await this.updateComplete
    this.renderRoot.querySelector("user-list")?.autoExpandIfSupported()
  }

  render() {
    const myId = userStore.clientId
    const myName = userStore.userName
    const state = this._state ?? {}
    const challenges = state.challenges ?? {}
    const sent = Object.values(challenges).find(
      (c) => c.challengerId === myId && c.status === "pending"
    )
    return html`
      <user-list
        .slots=${this._slots}
        .users=${this._users}
        myId=${myId}
        myName=${myName}
        tableId=${state.currentMatch?.tableId || ""}
        .isChallengePending=${!!sent}
        .challenges=${challenges}
        .pendingChats=${this._pendingChats}
      ></user-list>
    `
  }
}

customElements.define("online-users", OnlineUsers)
