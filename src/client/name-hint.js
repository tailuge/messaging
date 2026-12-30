import { html, css } from "lit"
import { isAnonymousName, userStore } from "./user-store.js"
import { I18nElement, i18n } from "./i18n.js"
import { isVercel } from "./utils.js"

// The server counter that logUsage sends keeps daily totals only and returns no
// value to the page, so the every-third-visit schedule counts here instead.
const VISITS = "visits"

export const HINT_MS = 10000

// Count a page load by a player who has not picked a name. A named player
// counts nothing. A blocked storage throws, and 0 never passes the test. Both
// the lobby and the challenge page share the one counter.
export const noteVisit = (name) => {
  if (!isAnonymousName(name)) return 0
  try {
    const visits = Number(localStorage.getItem(VISITS) || 0) + 1
    localStorage.setItem(VISITS, String(visits))
    return visits
  } catch {
    return 0
  }
}

// Show on the 3rd, 6th, 9th counted visit. The count comes from noteVisit,
// which stays at 0 for a named player.
export const shouldShowNameHint = (visits) => visits > 2 && visits % 3 === 0

// The reminder bubble for players who have not picked a name. It counts the
// page load when it connects and hangs off the `.badge-wrap` around the user
// badge in the page's top bar. The lobby and the challenge page both use it.
class NameHint extends I18nElement {
  static properties = { _hint: { state: true } }

  static styles = css`
    :host {
      display: contents;
    }
    .name-hint {
      position: absolute;
      top: calc(100% + 10px);
      /* The panel is 16rem wide and its point sits 75% across it, so the 4rem
         right of the point is where the badge's bottom-left corner lands. */
      right: calc(100% - 4rem);
      z-index: 3;
      width: min(16rem, calc(100vw - 1rem));
      padding: 0.5rem 0.7rem;
      background: #000;
      border: 1px solid #000;
      border-radius: 6px;
      color: #fff;
      font-size: 0.95rem;
      line-height: 1.35;
      pointer-events: none;
      /* The same green glow the anonymous badge carries, so the hint and the
         button read as one thing. */
      box-shadow:
        0 0 3px rgba(100, 255, 131, 0.45),
        0 0 7px rgba(100, 255, 131, 0.2);
    }
    /* The point: a black square turned 45 degrees, 75% across the panel, so it
       rises at the badge's bottom-left corner. It overlaps the panel by 4px,
       which hides the seam where the two shapes meet. */
    .name-hint::after {
      content: "";
      position: absolute;
      top: -5px;
      right: 25%;
      width: 8px;
      height: 8px;
      margin-right: -4px;
      background: #000;
      transform: rotate(45deg);
    }
    /* The same border glint the online count sweeps: the gradient is drawn as a
       1px ring by masking out the content box. ::after is the bubble's point,
       so the ring uses ::before. */
    .name-hint::before {
      content: "";
      position: absolute;
      inset: -1px;
      padding: 1px;
      border-radius: inherit;
      background-image: linear-gradient(
        135deg,
        rgb(255 255 255 / 0%) 46%,
        rgb(255 255 255 / 90%) 50%,
        rgb(255 255 255 / 0%) 54%
      );
      background-size: 200% 200%;
      background-position: 100% 100%;
      mask:
        linear-gradient(#000 0 0) content-box,
        linear-gradient(#000 0 0);
      mask-composite: exclude;
      opacity: 0;
      pointer-events: none;
      animation: name-hint-glint 1.5s ease-out 1;
    }
    @keyframes name-hint-glint {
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
    @media (prefers-reduced-motion: reduce) {
      .name-hint::before {
        animation: none;
      }
    }
  `

  constructor() {
    super()
    this._hint = false
  }

  connectedCallback() {
    super.connectedCallback()
    if (!this._counted) {
      this._counted = true
      const params = new URLSearchParams(window.location.search)
      this._hint =
        !isVercel &&
        !params.has("nohint") &&
        shouldShowNameHint(noteVisit(userStore.userName))
      if (this._hint) {
        this._timer = setTimeout(() => (this._hint = false), HINT_MS)
      }
      // The badge dispatches a composed event, so the hint hears a name pick
      // from its sibling even across the shadow root.
      this._onNameChanged = () => (this._hint = false)
      window.addEventListener("user-name-changed", this._onNameChanged)
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    clearTimeout(this._timer)
    if (this._onNameChanged) {
      window.removeEventListener("user-name-changed", this._onNameChanged)
    }
  }

  render() {
    if (!this._hint) return html``
    return html`<div class="name-hint" role="status">
      ${i18n.t("Click to pick a nickname")}
    </div>`
  }
}

customElements.define("name-hint", NameHint)
