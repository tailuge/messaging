import { html } from "lit"
import { I18nElement, i18n } from "./i18n.js"
import { LOBBY_APP_STYLES } from "./styles.js"
import { userStore } from "./user-store.js"
import { gameUrl, GAME_LAUNCH_DELAY_MS } from "./utils.js"
import { logUsage } from "./logusage.js"
import "./lobby-session.js"
import "./topbar.js"
import "./solo-panel.js"
import "./info-panel.js"
import "./online-panel.js"
import "./online-users.js"
import "./active-arenas.js"
import "./arena-panel.js"
import "./name-hint.js"

// One page view per load, recorded from the module's top level the way the map and
// reveal pages do, so every way into the lobby (a bare visit, a reload, a tournament
// deep link) counts once for "lobby". This replaces the server-side increment that
// used to sit in /api/summary, where a cached response skipped the count entirely.
logUsage("lobby")

class LobbyApp extends I18nElement {
  static properties = {
    _theme: { type: String, reflect: true, attribute: "theme" },
    _sidebarOpen: { type: Boolean },
    _activeArenaId: { state: true },
    _lobby: { state: true },
  }
  static styles = LOBBY_APP_STYLES

  constructor() {
    super()
    console.log("URL:", window.location.href)
    console.log(
      "Search params:",
      Object.fromEntries(new URLSearchParams(window.location.search))
    )
    this._theme = document.documentElement.getAttribute("theme") || "light"
    this._sidebarOpen = false
    const params = new URLSearchParams(window.location.search)
    this._activeArenaId =
      params.get("tournamentId") ||
      params.get("arenaId") ||
      params.get("arena") ||
      null
    this._lobby = null
    this._gameLaunchScheduled = false
    this.addEventListener("user-list-toggle", (e) => {
      this._sidebarOpen = e.detail.expanded
    })
    this.addEventListener("arena-select", (e) => {
      this._activeArenaId = e.detail.arenaId
      const url = new URL(window.location.href)
      url.searchParams.set("tournamentId", e.detail.arenaId)
      window.history.replaceState({}, "", url.pathname + url.search)
      this._scrollToArenaPanel("nearest")
    })
    this.addEventListener("lobby-ready", (e) => {
      this._lobby = e.detail?.lobby ?? null
    })
    window.addEventListener("popstate", () => {
      const p = new URLSearchParams(window.location.search)
      const id =
        p.get("tournamentId") || p.get("arenaId") || p.get("arena") || null
      if (id !== this._activeArenaId) {
        this._activeArenaId = id
      }
    })
  }

  firstUpdated() {
    super.firstUpdated()
    if (this._activeArenaId) {
      this._scrollToArenaPanel("start")
    }
  }

  _scrollToArenaPanel(block) {
    // Defer to the next frame so the browser has finished laying out the
    // new DOM before we query geometry — avoids a forced reflow.
    requestAnimationFrame(() => {
      this.shadowRoot
        .querySelector(".arenas-row")
        ?.scrollIntoView({ behavior: "smooth", block })
    })
  }

  _closeArenaPanel = () => {
    this._activeArenaId = null
    const url = new URL(window.location.href)
    if (
      url.searchParams.has("tournamentId") ||
      url.searchParams.has("arenaId") ||
      url.searchParams.has("arena")
    ) {
      url.searchParams.delete("tournamentId")
      url.searchParams.delete("arenaId")
      url.searchParams.delete("arena")
      // Drop the accept-in-game handoff params too (an active regular-challenge
      // redirect never coexists with an arena param — lobby-session consumes and
      // strips those immediately), so a later reload cannot be misread as a
      // fresh non-arena challenge.
      url.searchParams.delete("opponent.userId")
      url.searchParams.delete("opponent.userName")
      url.searchParams.delete("ruletype")
      url.searchParams.delete("nextTurnId")
      window.history.replaceState(
        {},
        "",
        url.pathname + (url.search ? url.search : "")
      )
    }
  }

  get _session() {
    return this.shadowRoot.querySelector("lobby-session")
  }

  _launchMatch = (e) => {
    if (this._gameLaunchScheduled) return
    const { match, userId, userName, custom } = e.detail
    if (!match?.tableId) return
    this._gameLaunchScheduled = true
    const url = gameUrl({
      tableId: match.tableId,
      userId,
      userName,
      ruleType: match.ruleType || "standard",
      isFirst: !!match.isFirst,
      options: match.options,
      lod: userStore.lod,
      flip: userStore.flip,
      custom,
      opponent: match.opponentId
        ? {
            userId: match.opponentId,
            userName: match.opponentName,
            custom: match.opponentCustom,
          }
        : undefined,
    })
    setTimeout(() => {
      window.location.href = url
    }, GAME_LAUNCH_DELAY_MS)
  }

  _launchBot = (e) => {
    const { user, ruleType, options, userId, userName, custom } = e.detail
    if (!user) return
    const tableId = "bot-" + Math.random().toString(36).slice(2, 4)
    window.location.href = gameUrl({
      tableId,
      userId,
      userName,
      ruleType,
      isFirst: true,
      options,
      bot: user.userName,
      lod: userStore.lod,
      flip: userStore.flip,
      custom,
    })
  }

  render() {
    return html`
      <lobby-session
        @match-ready=${this._launchMatch}
        @bot-challenge=${this._launchBot}
      >
        <app-topbar
          no-lobby-link
          name-hint
          @theme-changed=${(e) => {
            this._theme = e.detail
          }}
        ></app-topbar>
        <div class="container">
          <main class="${this._sidebarOpen ? "has-sidebar" : ""}">
            <div class="solo">
              <div class="panel">
                <div class="panel-title">${i18n.t("Solo Practice")}</div>
                <solo-panel></solo-panel>
              </div>
            </div>
            <online-panel class="panel">
              <online-users ?sidebar=${this._sidebarOpen}></online-users>
            </online-panel>
            <div class="arenas-row">
              <div class="arena-col panel">
                ${
                  this._activeArenaId
                    ? html`<arena-panel
                        .arenaId=${this._activeArenaId}
                        .lobby=${this._lobby || this._session?.lobby}
                        .theme=${this._theme}
                        @close=${this._closeArenaPanel}
                      ></arena-panel>`
                    : html`<active-arenas selectable></active-arenas>`
                }
              </div>
            </div>
            <div class="info-row"><info-panel></info-panel></div>
          </main>
        </div>
      </lobby-session>
    `
  }
}

customElements.define("lobby-app", LobbyApp)
