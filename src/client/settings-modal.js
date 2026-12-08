import { html, css } from "lit"
import { userStore } from "./user-store.js"
import { I18nElement, i18n } from "./i18n.js"
import { SHARED_STYLES, CHALLENGE_MODAL_STYLES } from "./styles.js"
import { PING_URL } from "./utils.js"
import "./stats-panel.js"

class SettingsModal extends I18nElement {
  static properties = {
    _open: { state: true },
    _notifEnabled: { state: true },
    _copied: { state: true },
    _picker: { state: true },
    _ping: { state: true },
  }
  static LOD_LABELS = [
    "pixelated",
    "polygons",
    "high poly",
    "shaders",
    "antialiased",
  ]
  static styles = [
    SHARED_STYLES,
    CHALLENGE_MODAL_STYLES,
    css`
      .modal {
        padding: 0.7rem 1rem;
        gap: 0.3rem;
      }
      h3 {
        margin: 0 0 0.1rem;
        font-size: 0.9rem;
      }
      .burger {
        background: none;
        border: none;
        font-size: 1.2rem;
        cursor: pointer;
        padding: 0rem 0.1rem;
        color: var(--text-muted);
        line-height: 1;
        min-width: 28px;
        min-height: 32px;
      }
      .burger:hover {
        color: var(--text);
        background: none;
      }
      .row {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-size: 0.82rem;
        color: var(--text);
        line-height: 1.3;
      }
      .section-title {
        font-size: 0.7rem;
        font-weight: bold;
        color: var(--text-muted);
        text-transform: uppercase;
        margin-top: 0.3rem;
        margin-bottom: 0.1rem;
        border-bottom: 1px solid var(--border-light);
        padding-bottom: 1px;
      }
      label {
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 0.3rem;
      }
      a {
        color: var(--link);
        text-decoration: none;
        font-size: 0.82rem;
        display: flex;
        align-items: center;
        gap: 0.4rem;
      }
      a:hover {
        text-decoration: underline;
      }
      .copied-badge {
        background: #198754;
        color: white;
        font-size: 0.65rem;
        padding: 1px 4px;
        border-radius: 4px;
        margin-left: 4px;
        animation: fadein 0.2s;
      }
      @keyframes fadein {
        from {
          opacity: 0;
          transform: translateY(5px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
      .lod-label {
        font-weight: bold;
        color: var(--link);
      }
      .ping {
        margin-left: auto;
        font-variant-numeric: tabular-nums;
      }

      /* Toggle Switch CSS */
      .switch {
        position: relative;
        display: inline-block !important;
        width: 30px;
        height: 16px;
        margin-left: auto;
      }
      .switch input {
        opacity: 0;
        width: 0;
        height: 0;
      }
      /* The input is zero-sized, so the focus ring is drawn on the track. */
      .switch input:focus-visible + .slider {
        outline: 2px solid var(--link);
        outline-offset: 2px;
      }
      .slider {
        position: absolute;
        cursor: pointer;
        inset: 0;
        background-color: var(--btn-border);
        transition: 0.2s;
        border-radius: 16px;
      }
      .slider:before {
        position: absolute;
        content: "";
        height: 10px;
        width: 10px;
        left: 3px;
        bottom: 3px;
        background-color: var(--surface);
        transition: 0.2s;
        border-radius: 50%;
      }
      input:checked + .slider {
        background-color: #0d6efd;
      }
      input:checked + .slider:before {
        transform: translateX(14px);
      }

      /* Styled Quality Range Slider */
      input[type="range"] {
        -webkit-appearance: none;
        appearance: none;
        width: 100%;
        height: 4px;
        background: var(--border);
        border-radius: 2px;
        outline: none;
        margin: 0.15rem 0;
      }
      input[type="range"]::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        background: #0d6efd;
        cursor: pointer;
        transition: transform 0.1s;
      }
      input[type="range"]::-webkit-slider-thumb:hover {
        transform: scale(1.2);
      }
      input[type="range"]::-moz-range-thumb {
        width: 14px;
        height: 14px;
        border: none;
        border-radius: 50%;
        background: #0d6efd;
        cursor: pointer;
        transition: transform 0.1s;
      }
      input[type="range"]::-moz-range-thumb:hover {
        transform: scale(1.2);
      }

      /* Customisation picker iframe overlay (80% of screen) */
      .picker-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.5);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 200;
      }
      .picker-frame {
        width: 80vw;
        height: 80vh;
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 12px;
        overflow: hidden;
        box-shadow: 0 10px 40px rgba(0, 0, 0, 0.4);
      }
      .picker-frame iframe {
        width: 100%;
        height: 100%;
        border: none;
        display: block;
      }
      .customise-btn {
        width: 4.5rem;
      }
    `,
  ]

  constructor() {
    super()
    this._open = false
    this._copied = false
    this._picker = null
    this._theme = document.documentElement.getAttribute("theme") || "light"
    this._notifEnabled =
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    this._ping = null
    this._pingTimer = null
    this._pingSamples = 0
    this._onKeydown = this._onKeydown.bind(this)
    this._onMessage = this._onMessage.bind(this)
  }

  connectedCallback() {
    super.connectedCallback()
    window.addEventListener("keydown", this._onKeydown)
    window.addEventListener("message", this._onMessage)
  }

  disconnectedCallback() {
    this._stopPing()
    super.disconnectedCallback()
    window.removeEventListener("keydown", this._onKeydown)
    window.removeEventListener("message", this._onMessage)
  }

  _onMessage(e) {
    if (e.data?.type === "done") this._picker = null
  }

  _onKeydown(e) {
    if (e.key === "Escape") {
      if (this._picker) {
        this._picker = null
      } else if (this._open) {
        this._close()
      }
    }
  }

  _toggle(e) {
    e.stopPropagation()
    this._open = !this._open
    if (this._open) this._startPing()
    else this._stopPing()
  }
  _close() {
    this._open = false
    this._picker = null
    this._stopPing()
  }

  // Latency readout in Preferences: probes /health on the Nchan host every 2s
  // for at most 20 samples and shows only the latest one, so a transient spike
  // stays visible instead of being averaged away. Stops when the panel closes.
  _startPing() {
    this._stopPing()
    this._ping = null
    this._samplePing()
  }

  _stopPing() {
    if (this._pingTimer) {
      clearTimeout(this._pingTimer)
      this._pingTimer = null
    }
    this._pingSamples = 0
  }

  async _samplePing() {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2000)
    const started = performance.now()
    try {
      const response = await fetch(PING_URL, {
        cache: "no-store",
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(`Ping failed: ${response.status}`)
      this._ping = `${((performance.now() - started) / 1000).toFixed(2)} sec`
    } catch {
      // A failed sample shows a dash and the next tick tries again; a
      // latency readout must never surface an error of its own.
      this._ping = "—"
    } finally {
      clearTimeout(timer)
    }
    this._pingSamples++
    if (this._open && this._pingSamples < 20) {
      // Schedule from the sample's start so the cadence stays at 2s; a
      // sample slower than that starts the next one immediately.
      const delay = Math.max(0, 2000 - (performance.now() - started))
      this._pingTimer = setTimeout(() => this._samplePing(), delay)
    } else {
      this._pingTimer = null
    }
  }

  _setTheme(e) {
    const theme = e.target.checked ? "dark" : "light"
    this._theme = theme
    document.documentElement.setAttribute("theme", theme)
    localStorage.setItem("theme", theme)
    this.dispatchEvent(
      new CustomEvent("theme-changed", {
        detail: theme,
        bubbles: true,
        composed: true,
      })
    )
  }

  _share() {
    if (
      navigator.share &&
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    ) {
      navigator.share({ title: document.title, url: location.href })
    } else {
      navigator.clipboard.writeText(location.href).then(() => {
        this._copied = true
        setTimeout(() => {
          this._copied = false
        }, 2000)
      })
    }
  }

  async _toggleNotifications(e) {
    if (e.target.checked && typeof Notification !== "undefined") {
      const result = await Notification.requestPermission()
      this._notifEnabled = result === "granted"
    } else {
      this._notifEnabled = false
    }
    this.requestUpdate()
  }

  render() {
    return html`
      <button
        class="burger"
        aria-label=${i18n.t("Customise settings")}
        title=${i18n.t("Customise settings")}
        aria-expanded="${this._open}"
        @click=${this._toggle}
      >
        &#9776;
      </button>
      ${
        this._open
          ? html` <div
                class="backdrop"
                @click=${(e) => e.target === e.currentTarget && this._close()}
              >
                <div
                  class="modal"
                  role="dialog"
                  aria-modal="true"
                  aria-label=${i18n.t("Settings")}
                >
                  <h3>${i18n.t("Settings")}</h3>

                  <div class="section-title">${i18n.t("Preferences")}</div>
                  <div class="row">
                    <label for="pref-dark-mode">Dark mode</label>
                    <label class="switch">
                      <input
                        id="pref-dark-mode"
                        type="checkbox"
                        .checked=${this._theme === "dark"}
                        @change=${this._setTheme}
                      />
                      <span class="slider"></span>
                    </label>
                  </div>
                  <div class="row">
                    <label for="pref-notifications">Enable notifications</label>
                    <label class="switch">
                      <input
                        id="pref-notifications"
                        type="checkbox"
                        .checked=${this._notifEnabled}
                        @change=${this._toggleNotifications}
                      />
                      <span class="slider"></span>
                    </label>
                  </div>
                  <div class="row">
                    <label for="pref-flip-x">Flip X Axis</label>
                    <label class="switch">
                      <input
                        id="pref-flip-x"
                        type="checkbox"
                        .checked=${userStore.flip}
                        @change=${(e) => userStore.setFlip(e.target.checked)}
                      />
                      <span class="slider"></span>
                    </label>
                  </div>
                  <div class="row">
                    <label for="pref-proxy">Use proxy to connect</label>
                    <label class="switch">
                      <input
                        id="pref-proxy"
                        type="checkbox"
                        .checked=${userStore.useProxy}
                        @change=${(e) => userStore.setUseProxy(e.target.checked)}
                      />
                      <span class="slider"></span>
                    </label>
                  </div>
                  <div class="row">
                    <span>Ping</span>
                    <span class="ping">${this._ping ?? "—"}</span>
                  </div>

                  <div class="section-title">${i18n.t("Graphics")}</div>
                  <div
                    class="row"
                    style="flex-direction: column; align-items: flex-start; gap: 2px;"
                  >
                    <label for="quality-range" style="font-size: 0.75rem;"
                      >Quality:
                      <span class="lod-label"
                        >${SettingsModal.LOD_LABELS[userStore.lod] || userStore.lod}</span
                      ></label
                    >
                    <input
                      id="quality-range"
                      type="range"
                      min="0"
                      max="4"
                      step="1"
                      .value=${userStore.lod}
                      @input=${(e) => userStore.setLod(e.target.value)}
                    />
                  </div>

                  <div class="section-title">${i18n.t("Customise")}</div>
                  <div class="row">
                    <button
                      class="customise-btn"
                      @click=${() => (this._picker = "cue")}
                    >
                      Cue
                    </button>
                    <button
                      class="customise-btn"
                      @click=${() => (this._picker = "wall")}
                    >
                      Wall
                    </button>
                  </div>

                  <div class="section-title">${i18n.t("Links")}</div>
                  <div class="row">
                    <a
                      href="https://github.com/tailuge/wbilliards/releases/latest"
                      target="_blank"
                      rel="noopener"
                      >Download for Android</a
                    >
                  </div>
                  <div class="row">
                    <a
                      href="https://github.com/tailuge/tbilliards/releases/latest"
                      target="_blank"
                      rel="noopener"
                      >Download for Mac / Windows / Linux</a
                    >
                  </div>
                  <div class="row">
                    <a
                      href="#"
                      @click=${(e) => {
                        e.preventDefault()
                        this._share()
                      }}
                    >
                      Share
                      ${this._copied ? html`<span class="copied-badge">Copied!</span>` : ""}
                    </a>
                  </div>
                  <div class="row"><a href="./arena">Arenas</a></div>
                  <div class="row">
                    <a
                      href="https://github.com/tailuge/billiards/issues"
                      target="_blank"
                      rel="noopener"
                      >Support</a
                    >
                  </div>
                  <div class="row">
                    <a
                      href="https://github.com/tailuge/billiards"
                      target="_blank"
                      rel="noopener"
                      >Contribute</a
                    >
                  </div>
                  <div class="row">
                    <a
                      href="https://billiards-network.onrender.com/usage.html"
                      target="_blank"
                      rel="noopener"
                      >Usage</a
                    >
                  </div>

                  <div>
                    <strong style="font-size:0.82rem"
                      >${i18n.t("Recent visitors")}</strong
                    ><stats-panel></stats-panel>
                  </div>

                  <button
                    class="cancel"
                    @click=${this._close}
                    style="margin-top: 0.4rem;"
                  >
                    Close
                  </button>
                </div>
              </div>
              ${
                this._picker
                  ? html`
                      <div
                        class="picker-backdrop"
                        @click=${(e) => e.target === e.currentTarget && (this._picker = null)}
                      >
                        <div class="picker-frame">
                          ${
                            this._picker === "cue"
                              ? html`<iframe src="./cue" title="Cue"></iframe>`
                              : html`<iframe
                                  src="./wall?userName=${encodeURIComponent(userStore.userName)}"
                                  title="Wall"
                                ></iframe>`
                          }
                        </div>
                      </div>
                    `
                  : ""
              }`
          : ""
      }
    `
  }
}

customElements.define("settings-modal", SettingsModal)
