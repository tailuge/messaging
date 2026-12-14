import { html } from "lit"
import { I18nElement, i18n } from "./i18n.js"
import { LOBBY_APP_STYLES } from "./styles.js"
import "./solo-panel.js"
import "./info-panel.js"
import "./online-panel.js"
import "./user-badge.js"
import "./trophy.js"
import "./settings-modal.js"
import "./active-arenas.js"
import "./arena-panel.js"
import { userStore } from "./user-store.js"
import { CLIENTVERSION, formatVersion, isVercel } from "./utils.js"
import { logUsage } from "./logusage.js"
import { HINT_MS, noteVisit, shouldShowNameHint } from "./name-hint.js"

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
    _hint: { state: true },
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
    // A reminder for players who have not picked a name, every tenth visit.
    // Only their visits count, so named players never use up the schedule.
    const name = userStore.userName
    this._hint =
      !isVercel && !params.has("nohint") && shouldShowNameHint(noteVisit(name))
    if (this._hint) setTimeout(() => (this._hint = false), HINT_MS)
    this.addEventListener("user-name-changed", () => (this._hint = false))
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
      this._lobby = e.detail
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
      // redirect never coexists with an arena param — online-panel consumes and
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

  get _ctrl() {
    return this.shadowRoot.querySelector("online-panel")
  }

  render() {
    return html`
      <div class="container">
        <header class="topbar">
          <a
            href="https://billiards.tailuge.workers.dev/lobby"
            class="topbrand"
            aria-label="Billiards lobby"
            ><img src="assets/threecushion.png" class="logo" alt=""
          /></a>
          <h1>
            <a href="https://billiards.tailuge.workers.dev/lobby">Billiards</a
            ><a
              href="https://github.com/tailuge/billiards"
              target="_blank"
              rel="noopener"
              class="version"
              >${formatVersion(CLIENTVERSION)}</a
            >
          </h1>
          <trophy-item></trophy-item>
          <div class="badge-wrap">
            <user-badge></user-badge>
            ${
              this._hint
                ? html`<div class="name-hint" role="status">
                    ${i18n.t("Choose your nickname by clicking")}
                  </div>`
                : ""
            }
          </div>
          <settings-modal
            @theme-changed=${(e) => {
              this._theme = e.detail
            }}
          ></settings-modal>
        </header>
        <main class="${this._sidebarOpen ? "has-sidebar" : ""}">
          <div class="solo">
            <div class="panel">
              <div class="panel-title">${i18n.t("Solo Practice")}</div>
              <solo-panel></solo-panel>
            </div>
          </div>
          <online-panel class="panel"></online-panel>
          <div class="arenas-row">
            <div class="arena-col panel">
              ${
                this._activeArenaId
                  ? html`<arena-panel
                      .arenaId=${this._activeArenaId}
                      .lobby=${this._lobby || this._ctrl?.lobby}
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
    `
  }
}

customElements.define("lobby-app", LobbyApp)
