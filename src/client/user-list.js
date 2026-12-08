import { html, css } from "lit"
import { repeat } from "lit/directives/repeat.js"
import { I18nElement, i18n } from "./i18n.js"
import { userStatus, activeGames, canChallenge, canSpectate } from "../index.ts"
import { flag, getEmoji, isVercel } from "./utils.js"
import { SHARED_STYLES, USER_LIST_STYLES } from "./styles.js"

const emit = (el, type, detail) =>
  el.dispatchEvent(
    new CustomEvent(type, { detail, bubbles: true, composed: true })
  )

/**
 * Tooltip for a player: the city on the first line, the reduced user agent on the second,
 * and the version string on the third, e.g. "London" over "Win Chr" over "v14.35".
 * Each part is its own line so a long city cannot push the user agent off to the side.
 */
const locTip = (u) =>
  html` <span class="loc-city">${u.meta?.city}</span>
    <span class="loc-ua">${u.meta?.ua}</span>
    <span class="loc-ver">${u.meta?.version}</span>`

export class UserList extends I18nElement {
  static properties = {
    slots: { type: Array },
    users: { type: Array },
    myId: { type: String },
    myName: { type: String },
    tableId: { type: String },
    isChallengePending: { type: Boolean },
    challenges: { type: Object },
    pendingChats: { type: Object },
  }

  #expanded = false
  static styles = [
    SHARED_STYLES,
    USER_LIST_STYLES,
    css`
      @keyframes throb {
        0%,
        100% {
          opacity: 1;
        }
        50% {
          opacity: 0.35;
        }
      }
      @keyframes fadeIn {
        from {
          opacity: 0;
        }
        to {
          opacity: 1;
        }
      }
      li {
        animation: fadeIn 0.2s ease-out;
        anchor-scope: --user-name;
      }
      .btn-chat {
        animation: throb 2s ease-in-out infinite;
        font-size: 1rem;
        border: none;
        background: none;
        padding: 0 0.2rem;
      }
      .name-wrap {
        position: relative;
        display: inline-block;
        anchor-name: --user-name;
      }
      .user-name {
        overflow: visible;
      }
      .loc-tip {
        position: absolute;
        bottom: calc(100% + 4px);
        left: 50%;
        transform: translateX(-50%);
        background: #222;
        color: #fff;
        padding: 4px 8px;
        border-radius: 4px;
        font-size: 0.75rem;
        text-align: center;
        pointer-events: none;
        opacity: 0;
        transition: opacity 0.2s ease;
        z-index: 100;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
      }
      @supports (anchor-name: --user-name) {
        .loc-tip {
          position: fixed;
          position-anchor: --user-name;
          position-area: left center;
          position-try-fallbacks: flip-inline, flip-block;
          margin-right: 6px;
          bottom: auto;
          left: auto;
          transform: none;
        }
      }
      /* nowrap moved off the tooltip and onto its lines: the two parts stack, but neither
           wraps mid-word on a long city or a long user agent. */
      .loc-city,
      .loc-ua,
      .loc-ver {
        display: block;
        white-space: nowrap;
      }
      .loc-ua {
        opacity: 0.75;
      }
      .name-wrap:hover .loc-tip {
        opacity: 1;
        transition: opacity 0.2s ease 4s;
      }
      .status-link {
        text-decoration: none;
        color: inherit;
      }
    `,
  ]

  _renderStatus(status) {
    return html`<span aria-label="${status.title}" role="img"
      >${status.emoji}</span
    >`
  }

  async autoExpandIfSupported() {
    if (this.#expanded) return
    const onlineCount = (this.slots || []).filter(
      (s) => s.status === "online"
    ).length
    if (onlineCount > 4) {
      await this.updateComplete
      const toggle = this.renderRoot.querySelector(".expand-toggle")
      if (toggle && getComputedStyle(toggle).visibility !== "hidden") {
        this.#expanded = true
        emit(this, "user-list-toggle", { expanded: this.#expanded })
        this.requestUpdate()
      }
    }
  }

  updated() {
    if (!this.#expanded) return
    const ul = this.renderRoot.querySelector("ul")
    if (!ul) return
    const height = ul.scrollHeight
    if (height > 0) {
      ul.style.setProperty("--ul-expanded-height", height + "px")
    }
  }

  #toggleExpand() {
    this.#expanded = !this.#expanded
    emit(this, "user-list-toggle", { expanded: this.#expanded })
    this.requestUpdate()
  }

  render() {
    const slots = this.slots || []
    const onlineSlots = slots.filter((s) => s.status === "online")
    if (onlineSlots.length === 0)
      return html`<div class="empty">
        No other players online yet. Invite a friend!
      </div>`

    const activeGameIds = new Set(
      activeGames(this.users || [])
        .filter((g) => g.players.length > 1)
        .map((g) => g.tableId)
    )

    return html` <ul
        class="${this.#expanded ? "expanded" : ""}"
        role="list"
        aria-label="Online players"
      >
        ${repeat(
          slots,
          (_, i) => i,
          (slot, i) => this._rowSlot(slot, i, activeGameIds)
        )}
      </ul>
      <div class="expand-toggle" @click=${this.#toggleExpand}>
        ${this.#expanded ? "▲" : "▼"}
      </div>`
  }

  _rowSlot(slot, index, activeGameIds) {
    if (slot.status === "offline") {
      const u = slot.user
      const status = getEmoji(
        u.meta?.origin ?? "",
        u.ruleType ?? "",
        userStatus(u),
        u.options,
        u.arenaId
      )
      return html` <li class="is-offline" aria-label="${u.userName}">
        <div class="user-info">
          <span class="user-name">
            <span title="${flag(u.meta?.country).title}"
              >${flag(u.meta?.country).emoji}</span
            >
            <span class="name-wrap"
              >${u.userName}<span class="loc-tip">${locTip(u)}</span></span
            >
            ${this._renderStatus(status)}
          </span>
        </div>
      </li>`
    }
    return this._row(slot.user, activeGameIds)
  }

  _row(u, activeGameIds) {
    const unread = this.pendingChats?.get(u.userId) > 0
    const hasOffer = this.challenges?.[u.userId]?.challengerId === u.userId
    const challengeable = !hasOffer && (u.isBot || canChallenge(u, this.myId))

    const spectatable =
      !u.isBot &&
      userStatus(u) === "playing" &&
      canSpectate(u, this.tableId) &&
      activeGameIds.has(u.tableId)

    const status = getEmoji(
      u.meta?.origin ?? "",
      u.ruleType ?? "",
      userStatus(u),
      u.options,
      u.arenaId
    )
    const actions = unread
      ? html`<button
          class="btn-chat"
          aria-label="Unread message from ${u.userName}"
          @click=${() => emit(this, "open-chat", u.userId)}
        >
          💬
        </button>`
      : spectatable
        ? html`<button
            class="btn-spectate"
            aria-label="Spectate ${u.userName}'s game"
            @click=${() => emit(this, "spectate", u)}
          >
            ${i18n.t("Spectate")}
          </button>`
        : challengeable
          ? html`<button
              class="btn-challenge"
              aria-label=${i18n.t("Challenge {name}", { name: u.userName })}
              ?disabled=${this.isChallengePending}
              @click=${() => (isVercel ? (window.location.href = "https://billiards.tailuge.workers.dev/lobby") : emit(this, "challenge", u.userId))}
            >
              ${i18n.t("Challenge")}
            </button>`
          : html``
    return html` <li aria-label="${u.userName}">
      <div class="user-info">
        <span
          class="user-name"
          @click=${() => emit(this, "open-chat", u.userId)}
          style="cursor: pointer"
          ><span title="${flag(u.meta?.country).title}"
            >${flag(u.meta?.country).emoji}</span
          >
          <span class="name-wrap"
            >${u.userName}<span class="loc-tip">${locTip(u)}</span></span
          >
          ${this._renderStatus(status)}</span
        >
      </div>
      <div class="actions">${actions}</div>
    </li>`
  }
}

customElements.define("user-list", UserList)
