import { html } from "lit"
import { I18nElement, i18n } from "./i18n.js"
import { activeGames } from "../index.ts"
import { ACTIVE_PAGE } from "./utils.js"
import { SHARED_STYLES, PLAYER_PANEL_STYLES } from "./styles.js"
import { BOTS } from "./lobby-session.js"

/**
 * `<online-panel>` — the lobby's "Play Online" panel frame.
 *
 * It renders the header (connection dot and player count) and slots the
 * `<online-users>` list. Presence, chat and challenges belong to the ancestor
 * `<lobby-session>`.
 */
class OnlinePanel extends I18nElement {
  static styles = [SHARED_STYLES, PLAYER_PANEL_STYLES]

  static properties = {
    _state: { state: true },
  }

  #session = null

  connectedCallback() {
    super.connectedCallback()
    this.#session = this.closest("lobby-session")
    this._onState = (e) => {
      this._state = e.detail
    }
    this.#session?.addEventListener("lobby-state", this._onState)
    if (this.#session?.state) this._state = this.#session.state
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#session?.removeEventListener("lobby-state", this._onState)
  }

  _openActiveTables = () => {
    const users = this._state?.users ?? []
    const ids = activeGames(users).map((g) => g.tableId)
    const qs = ids.map((id) => "active=" + encodeURIComponent(id)).join("&")
    window.open(ACTIVE_PAGE + (qs ? "?" + qs : ""), "_blank", "noopener")
  }

  _info = () => {
    this.#session?.logInfo?.()
  }

  render() {
    const state = this._state
    const connected = state?.connected
    const settled = state?.settled
    const myId = this.#session?.myId
    const count = [...(state?.users ?? []), ...BOTS].filter(
      (u) => u.userId !== myId
    ).length
    return html` <div class="panel-header">
        <span
          class="dot ${connected ? (settled ? "green" : "blue") : ""}"
          role="status"
          aria-label="${connected ? (settled ? "Settled" : "Connecting") : "Disconnected"}"
          @click=${this._openActiveTables}
          style="cursor:pointer"
        ></span>
        <span class="panel-title" @click=${this._info}
          >${i18n.t("Play Online")} (${count})</span
        >
      </div>
      <slot></slot>`
  }
}

customElements.define("online-panel", OnlinePanel)
