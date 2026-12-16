import { LitElement, html, css } from "lit"
import { MessagingClient } from "../index.ts"
import { THEME_VARS, SHARED_STYLES } from "./styles.js"
import { userStore } from "./user-store.js"
import { formatVersion, CLIENTVERSION, NCHANBASE } from "./utils.js"
import "./user-badge.js"
import "./name-hint.js"
import "./trophy.js"
import "./settings-modal.js"

// The pages that use this top bar (reveal, map) are served one level below the site root
// (`/reveal/`, `/map/`), so the logo and the lobby link are written for that depth. The
// lobby link uses the canonical extensionless URL, which Cloudflare Workers and GitHub
// Pages serve; the local Docker nginx has no extensionless fallback and serves only
// `lobby.html`.
const LOBBY_HREF = "../lobby"
const LOGO_SRC = "../assets/threecushion.png"

const storedTheme = () => {
  try {
    return localStorage.getItem("theme") || "dark"
  } catch {
    return "dark"
  }
}

/**
 * `<app-topbar>` — the site header used by the standalone game pages (reveal, map).
 *
 * It owns everything the header needs and nothing page-specific: the brand/logo, the version,
 * the centred link back to the lobby (which carries the live online count on the pages that
 * ask for it), the trophy cabinet, the user badge and the settings modal. It also establishes
 * lobby presence, then announces the joined lobby with a `lobby-ready` event so that
 * `<remote-inbox>` can show chat on these pages with the lobby's own message window — which
 * is where an incoming challenge is answered, so the button itself never flags one.
 * A host page that hands chat and challenges to another document for a while (the
 * game iframe) pauses them with `pauseMessages()` and restores them with
 * `resumeMessages()`.
 *
 * The component is the theme owner: it is the only element carrying the switch, so it applies
 * the chosen theme to the document element and to itself, then re-emits `theme-changed`
 * (bubbling, composed) so the host page can restyle its own themed tokens.
 */
class AppTopbar extends LitElement {
  static properties = {
    theme: { type: String, reflect: true, attribute: "theme" },
    ruleType: { type: String, attribute: "rule-type" },
    // Opt-in live user count in the lobby button (the Korean pages use it).
    onlineCount: { type: Boolean, attribute: "online-count" },
    // Opt-in nickname reminder bubble, counted once per page load.
    nameHint: { type: Boolean, attribute: "name-hint" },
    // Omit the build version from published presence/messages (challenge page).
    noVersion: { type: Boolean, attribute: "no-version" },
    _onlineUsers: { state: true },
    _glinting: { state: true },
  }

  static styles = [
    THEME_VARS,
    SHARED_STYLES,
    css`
      :host {
        display: block;
        background: var(--bg);
        color: var(--text);
        font-family: Exo, "Exo Fallback", sans-serif;
        font-weight: 200;
        font-size: 0.85rem;
      }
      .topbar {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        flex-shrink: 0;
        position: sticky;
        top: 0;
        z-index: 2;
        padding: 0.25rem 0;
        background: var(--bg);
      }
      .topbar .logo {
        width: 32px;
        height: 32px;
        flex-shrink: 0;
        filter: grayscale(100%);
        opacity: 0.7;
      }
      .topbrand {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        text-decoration: none;
        color: inherit;
        flex-shrink: 0;
      }
      .topbrand:hover {
        opacity: 0.85;
      }
      .topbrand .logo {
        opacity: 1;
        transition: opacity 0.2s;
      }
      h1.title {
        flex: 1;
        min-width: 0;
        margin: 0;
        font-size: 1rem;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--text-dim);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      h1.title a {
        color: inherit;
        text-decoration: none;
      }
      h1.title a:hover {
        text-decoration: underline;
      }
      h1.title .version {
        font-size: 0.65rem;
        color: var(--text-dim);
        margin-left: 0.25rem;
        vertical-align: super;
        font-weight: 200;
      }
      .topbar user-badge {
        min-width: 0;
      }
      /* The name hint hangs off the badge. It is absolute inside this wrapper,
         so it needs no measurement: the wrap is exactly as wide as the badge. */
      .badge-wrap {
        position: relative;
        display: flex;
        min-width: 0;
      }
      .topbar settings-modal {
        flex-shrink: 0;
      }
      /* Always shown, centred over the top bar (absolute, out of the flex flow) so it never
         shoves or overlaps the trophy cups and other header controls. It is just a link to
         the lobby (which owns the challenge banner); the online count it shows on pages that
         opt in is the only thing that varies, and it glints when the figure moves. */
      .top-link {
        position: absolute;
        left: 50%;
        top: 50%;
        transform: translate(-50%, -50%);
        z-index: 1;
        flex-shrink: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 26px;
        height: 26px;
        padding: 0 4px;
        background: var(--bg);
        font-size: 12px;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        line-height: 1;
        text-decoration: none;
        border: 1px solid var(--border);
        border-radius: 3px;
        color: inherit;
        /* The glint sweep's colour: white on the dark theme, a dark sheen on
           the light one, where a white gradient would vanish into the page. */
        --glint-bg: linear-gradient(
          135deg,
          rgb(255 255 255 / 0%) 46%,
          rgb(255 255 255 / 90%) 50%,
          rgb(255 255 255 / 0%) 54%
        );
      }

      /* A live count that moved: the lobby's challenge glint, swept once along
         the button's border. The gradient is drawn as a 1px ring by masking out
         the content box, so it highlights the edge rather than the label. */
      .top-link::after {
        content: "";
        position: absolute;
        inset: -1px;
        padding: 1px;
        border-radius: inherit;
        background-image: var(--glint-bg);
        background-size: 200% 200%;
        background-position: 100% 100%;
        mask:
          linear-gradient(#000 0 0) content-box,
          linear-gradient(#000 0 0);
        mask-composite: exclude;
        opacity: 0;
        pointer-events: none;
      }

      :host([theme="light"]) .top-link {
        --glint-bg: linear-gradient(
          135deg,
          rgb(0 0 0 / 0%) 46%,
          rgb(0 0 0 / 45%) 50%,
          rgb(0 0 0 / 0%) 54%
        );
      }

      .top-link--glint::after {
        animation: online-glint 0.5s ease-out 1;
      }

      @keyframes online-glint {
        0% {
          opacity: 0;
          background-position: 100% 100%;
        }
        12% {
          opacity: 1;
        }
        85% {
          opacity: 1;
        }
        100% {
          opacity: 0;
          background-position: 0% 0%;
        }
      }
      .top-link:hover {
        border-color: var(--text-dim);
      }
      .top-link:focus-visible {
        outline: 2px solid #007bff;
        outline-offset: 1px;
      }
      /* The live count is Hangul plus digits: no uppercase and no tracking, so
         the phrase stays compact between the brand and the trophy rail. */
      .top-link--online {
        letter-spacing: 0;
        text-transform: none;
        white-space: nowrap;
      }
      /* The figure is the part that moves with presence, so it carries both the
         emphasis and the throb: 600 is the heaviest weight the page's Exo faces
         ship, and only the number breathes, so the surrounding 온라인 … 명 stays
         steady while the figure draws the eye. */
      .top-link--online strong {
        font-weight: 600;
        animation: online-pulse 2s ease-in-out infinite;
      }
      @keyframes online-pulse {
        0%,
        100% {
          opacity: 1;
        }
        50% {
          opacity: 0.45;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .top-link--online strong {
          animation: none;
        }
        .top-link--glint::after {
          animation: none;
        }
      }
    `,
  ]

  constructor() {
    super()
    this.theme = storedTheme()
    this._onlineUsers = 0
    this._glinting = false
    this._countKnown = false
    this._lobby = null
    this._client = null
  }

  connectedCallback() {
    super.connectedCallback()
    this._applyTheme(this.theme)
    // Keep presence fresh when the player renames themselves in the badge
    this._onNameChanged = (e) => this._updatePresence(e)
    document.addEventListener("user-name-changed", this._onNameChanged)
    // Presence — same path as lobby
    this._connectPresence().catch((e) =>
      console.error("topbar presence failed", e)
    )
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    document.removeEventListener("user-name-changed", this._onNameChanged)
    try {
      this._lobby?.leave()
    } catch {}
    try {
      this._client?.stop()
    } catch {}
  }

  // Apply a theme to the document and to this host; the host is where THEME_VARS resolves the
  // --* tokens that this component (and the islands inside it) draw with.
  _applyTheme(theme) {
    const t = theme || "dark"
    this.theme = t
    document.documentElement.setAttribute("theme", t)
    document.documentElement.style.colorScheme = t
  }

  // The settings modal toggled the theme: apply it and tell the host page, which re-renders its
  // own themed tokens from the event.
  _onThemeChanged(e) {
    this._applyTheme(e.detail)
    this.dispatchEvent(
      new CustomEvent("theme-changed", {
        detail: this.theme,
        bubbles: true,
        composed: true,
      })
    )
  }

  async _connectPresence() {
    const baseHost =
      typeof NCHANBASE !== "undefined" && NCHANBASE
        ? NCHANBASE
        : "billiards-network.onrender.com"
    let baseUrl = `https://${baseHost}`
    if (
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1"
    ) {
      const protocol = location.protocol === "https:" ? "https:" : "http:"
      baseUrl = `${protocol}//${location.host}`
    }
    const client = new MessagingClient({ baseUrl, slimPresence: true })
    if (!this.noVersion) client.setVersion(formatVersion(CLIENTVERSION))
    this._client = client
    const lobby = await client.joinLobby({
      messageType: "presence",
      type: "join",
      userId: userStore.clientId,
      userName: userStore.userName,
      // Lets a host page declare what it is (e.g. `rule-type="map"` shows the torii gate in
      // the lobby). Omitted when unset, so reveal's presence is unchanged.
      ...(this.ruleType ? { ruleType: this.ruleType } : {}),
    })
    this._lobby = lobby
    // Live presence, for the lobby button's online count. The callback fires at
    // once with the current list, then on every meaningful presence change.
    lobby.onUsersChange((users) => {
      const count = users.length
      // That first call is the current snapshot, not a change, so only a later
      // count that differs gets the glint.
      const changed = this._countKnown && count !== this._onlineUsers
      this._countKnown = true
      this._onlineUsers = count
      if (changed && this.onlineCount) this._glint()
    })
    // Hand the joined lobby to <remote-inbox>, which opens the lobby's own chat window for
    // messages that arrive while the player is on this page.
    this.dispatchEvent(
      new CustomEvent("lobby-ready", {
        detail: { lobby },
        bubbles: true,
        composed: true,
      })
    )
  }

  // The joined Lobby (null until presence is up). <remote-inbox> reads this when it connects
  // after the `lobby-ready` event has already fired.
  get lobby() {
    return this._lobby
  }

  // Re-assert this page's presence while it is still open. A second document
  // sharing the same userId (the challenge page's game iframe) publishes its
  // own leave when it unloads, which drops the single `u:<userId>` presence
  // record; this puts ours back without waiting for the next heartbeat.
  // A heartbeat re-creates a missing record and republishes only on a change,
  // where a join would broadcast the whole frame to every lobby subscriber.
  refreshPresence() {
    this._lobby
      ?.syncPresence({ type: "heartbeat" })
      .catch((err) => console.error("topbar: refreshPresence failed", err))
  }

  // Stop this page's heartbeat while another document owns the shared `u:<userId>`
  // presence record (the challenge page's game iframe), so the two do not overwrite
  // each other. The subscription stays open, so chat and challenges still arrive.
  pausePresence() {
    this._lobby?.pauseHeartbeat()
  }

  // Hand presence back after the other document has closed: restart the heartbeat
  // (it would otherwise lapse on the server's TTL) and republish at once.
  resumePresence() {
    this._lobby?.resumeHeartbeat()
    this.refreshPresence()
  }

  // Chat and challenges belong to the game document while it is open on this page
  // (the challenge page's game iframe): the inbox drops them instead of opening
  // its own chat window or challenge card for them.
  pauseMessages() {
    const inbox = document.querySelector("remote-inbox")
    if (inbox) inbox.paused = true
  }

  // Hand chat and challenges back once the game document has closed.
  resumeMessages() {
    const inbox = document.querySelector("remote-inbox")
    if (inbox) inbox.paused = false
  }

  // Keep presence fresh on name change via updatePresence
  _updatePresence(e) {
    if (!this._lobby) return
    const detail = e.detail || {}
    const userName = detail.userName || userStore.userName
    const userId = detail.userId || userStore.clientId
    this._lobby
      .updatePresence({ userId, userName })
      .catch((err) => console.error("topbar: updatePresence failed", err))
  }

  // Sweep the glint once along the count button. Removing the class and letting
  // Lit paint without it first is what restarts a sweep that is already running,
  // so two quick presence changes read as two sweeps rather than one long one.
  async _glint() {
    if (this._glinting) {
      this._glinting = false
      await this.updateComplete
    }
    this._glinting = true
  }

  render() {
    // With `online-count`, the lobby button reads as the live population
    // ("온라인 21명") instead of a bare "Lobby"; before the presence snapshot
    // lands it keeps the plain Korean label.
    const showCount = this.onlineCount && this._onlineUsers > 0
    // An odd table is one player short of a pair, so the count gives way to the
    // invitation to join; an even one keeps reading as the live population.
    const oddCount = showCount && this._onlineUsers % 2 === 1
    const countText = `온라인 ${this._onlineUsers}명`
    // The button lays its label out as an inline-flex row, so the trailing space in a
    // plain "온라인 " text node is dropped at the end of the line box and the figure
    // butts against the word; the nbsp keeps the gap between them.
    const countLabel = html`온라인&nbsp;<strong>${this._onlineUsers}</strong>명`
    const label = oddCount
      ? "혼자 먹지 말고 같이 먹어요!"
      : showCount
        ? countLabel
        : this.onlineCount
          ? "로비"
          : "Lobby"
    const lobbyLabel = oddCount
      ? "혼자 먹지 말고 같이 먹어요! — 로비 열기"
      : showCount
        ? `${countText} — 로비 열기`
        : this.onlineCount
          ? "로비 열기"
          : "Back to the lobby"
    const linkClass = showCount ? "top-link--online" : ""
    return html`
      <header class="topbar">
        <a href=${LOBBY_HREF} class="topbrand" aria-label="Billiards lobby"
          ><img src=${LOGO_SRC} class="logo" alt=""
        /></a>
        <h1 class="title">
          <a href=${LOBBY_HREF}>Billiards</a
          ><a
            href="https://github.com/tailuge/billiards"
            target="_blank"
            rel="noopener"
            class="version"
            >${formatVersion(CLIENTVERSION)}</a
          >
        </h1>
        <a
          class="top-link ${linkClass} ${
            this._glinting ? "top-link--glint" : ""
          }"
          href=${LOBBY_HREF}
          aria-label=${lobbyLabel}
          title=${lobbyLabel}
          @animationend=${() => {
            this._glinting = false
          }}
          >${label}</a
        >
        <trophy-item></trophy-item>
        <div class="badge-wrap">
          <user-badge></user-badge>
          ${this.nameHint ? html`<name-hint></name-hint>` : ""}
        </div>
        <settings-modal
          @theme-changed=${(e) => this._onThemeChanged(e)}
        ></settings-modal>
      </header>
    `
  }
}

customElements.define("app-topbar", AppTopbar)
