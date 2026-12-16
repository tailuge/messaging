import { html } from "lit"
import { I18nElement, i18n } from "./i18n.js"
import {
  SHARED_STYLES,
  CHALLENGE_MODAL_STYLES,
  BADGE_STYLES,
} from "./styles.js"
import { badgeText } from "./utils.js"

const emit = (el, type, detail) =>
  el.dispatchEvent(
    new CustomEvent(type, { detail, bubbles: true, composed: true })
  )

class ChallengeModal extends I18nElement {
  static properties = {
    userId: { type: String },
    userName: { type: String },
    _expanded: { state: true },
    _handicap: { state: true },
  }
  static styles = [SHARED_STYLES, CHALLENGE_MODAL_STYLES, BADGE_STYLES]

  static SECTIONS = [
    {
      key: "eightball",
      label: "Eight Ball",
      img: "assets/eightball.png",
      rules: [
        { id: "eightball", label: "Eight Ball", img: "assets/eightball.png" },
        {
          id: "eightball",
          label: "Eight Ball (Free Aim)",
          img: "assets/eightball.png",
          options: { freeaim: "true" },
        },
        {
          id: "eightball",
          label: "Eight Ball Mini (Free Aim)",
          img: "assets/baby.png",
          options: { freeaim: "true", tableSize: "6" },
        },
      ],
    },
    {
      key: "nineball",
      label: "Nine Ball",
      img: "assets/nineball.png",
      rules: [
        { id: "nineball", label: "Nine Ball", img: "assets/nineball.png" },
        {
          id: "nineball",
          label: "Nine Ball (Free Aim)",
          img: "assets/nineball.png",
          options: { freeaim: "true" },
        },
        {
          id: "nineball",
          label: "Nine Ball Mini (Free Aim)",
          img: "assets/baby.png",
          options: { freeaim: "true", tableSize: "6" },
        },
      ],
    },
    {
      key: "snooker",
      label: "Snooker",
      img: "assets/snooker.png",
      rules: [
        {
          id: "snooker",
          label: "3 reds",
          img: "assets/baby.png",
          options: { reds: "3", tableSize: "6" },
        },
        {
          id: "snooker",
          label: "6 reds",
          img: "assets/snooker.png",
          options: { reds: "6", tableSize: "12" },
        },
        {
          id: "snooker",
          label: "10 reds",
          img: "assets/snooker.png",
          options: { reds: "10", tableSize: "12" },
        },
        {
          id: "snooker",
          label: "15 reds",
          img: "assets/snooker.png",
          options: { reds: "15", tableSize: "12" },
        },
        {
          id: "snooker",
          label: "6 reds (Free Aim)",
          img: "assets/snooker.png",
          options: { freeaim: "true", reds: "6", tableSize: "12" },
        },
      ],
    },
    {
      key: "threecushion",
      label: "Three Cushion",
      img: "assets/threecushion.png",
      rules: [
        {
          id: "threecushion",
          label: "Small Table (15)",
          img: "assets/baby.png",
          options: {
            raceTo: "15",
            collaboration: true,
            shotClock: "60",
            tableSize: "5",
          },
        },
        {
          id: "threecushion",
          label: "Race to 7",
          img: "assets/threecushion.png",
          options: { raceTo: "7" },
        },
        {
          id: "threecushion",
          label: "Race to 25",
          img: "assets/threecushion.png",
          options: { raceTo: "25" },
        },
        {
          id: "threecushion",
          label: "Collaboration (15)",
          img: "assets/threecushion.png",
          options: { raceTo: "15", collaboration: true, shotClock: "60" },
        },
        {
          id: "threecushion",
          label: "Race to 15 (Free Aim)",
          img: "assets/threecushion.png",
          options: {
            freeaim: "true",
            raceTo: "15",
            collaboration: true,
            shotClock: "60",
          },
        },
        {
          id: "threecushion",
          label: "Traditional (10)",
          img: "assets/threecushion.png",
          options: { raceTo: "10", practice: false, shotClock: "45" },
        },
        {
          id: "threecushion",
          label: "Handicap",
          img: "assets/threecushion.png",
          options: { handicap: true },
        },
      ],
    },
    {
      key: "sagu",
      label: "Sagu",
      img: "assets/sagu.png",
      rules: [
        {
          id: "sagu",
          label: "Small Table (5)",
          img: "assets/baby.png",
          options: { raceTo: "5", tableSize: "5" },
        },
        {
          id: "sagu",
          label: "Race to 5",
          img: "assets/sagu.png",
          options: { raceTo: "5" },
        },
        {
          id: "sagu",
          label: "Race to 11",
          img: "assets/sagu.png",
          options: { raceTo: "11" },
        },	  
        {
          id: "sagu",
          label: "Handicap",
          img: "assets/sagu.png",
          options: { handicap: true },
        },
      ],
    },
    {
      key: "libre",
      label: "Libre",
      img: "assets/libre.png",
      rules: [
        {
          id: "libre",
          label: "Small Table (11)",
          img: "assets/baby.png",
          options: { raceTo: "11", tableSize: "5" },
        },
        {
          id: "libre",
          label: "Race to 11",
          img: "assets/libre.png",
          options: { raceTo: "11", shotClock: "30" },
        },
        {
          id: "libre",
          label: "Race to 25",
          img: "assets/libre.png",
          options: { raceTo: "25", shotClock: "30" },
        },
        {
          id: "libre",
          label: "Free Aim (5)",
          img: "assets/baby.png",
          options: {
            freeaim: "true",
            raceTo: "5",
            tableSize: "5",
            shotClock: "20",
          },
        },
        {
          id: "libre",
          label: "Handicap",
          img: "assets/libre.png",
            options: { handicap: true, shotClock: "30" },
        },	  
      ],
    },
  ]

  constructor() {
    super()
    this._expanded = null
    this._handicap = 15
  }

  _loadHandicap(key) {
    const stored = localStorage.getItem(`handicap_${key}`)
    if (stored !== null) {
      const n = parseInt(stored, 10)
      if (!isNaN(n) && n >= 5 && n <= 30) {
        this._handicap = n
        return
      }
    }
    this._handicap = 15
  }

  _onHandicapChange(e) {
    const val = parseInt(e.target.value, 10)
    this._handicap = val
    if (this._expanded)
      localStorage.setItem(`handicap_${this._expanded}`, String(val))
  }

  _toggle(key) {
    const wasExpanded = this._expanded === key
    this._expanded = wasExpanded ? null : key
    if (!wasExpanded) {
      const section = ChallengeModal.SECTIONS.find((s) => s.key === key)
      if (section?.rules.some((r) => r.options?.handicap === true)) {
        this._loadHandicap(key)
      }
    }
  }

  render() {
    if (!this.userId) return html``
    return html` <div
      class="backdrop"
      @click=${(e) => e.target === e.currentTarget && emit(this, "cancel")}
    >
      <div
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-label=${i18n.t("Select game type")}
      >
        <h3>${i18n.t("Challenge {name}", { name: this.userName })}</h3>
        <div class="sections">
          ${ChallengeModal.SECTIONS.map(
            (s) =>
              html` <div class="section">
                <button
                  type="button"
                  class="section-header${this._expanded === s.key ? " active" : ""}"
                  @click=${() => this._toggle(s.key)}
                  aria-label=${s.key}
                  aria-expanded=${this._expanded === s.key}
                >
                  <img src=${s.img} alt=${s.key} />
                  <span class="section-label">${i18n.t(s.label)}</span>
                </button>
                <div
                  class="section-body${this._expanded === s.key ? " expanded" : ""}"
                >
                  ${s.rules.map(
                    (r) =>
                      html` <button
                        class="rule btn-challenge"
                        @click=${() => {
                          const opts = r.options ? { ...r.options } : {}
                          if (opts.handicap === true)
                            opts.handicap = String(this._handicap)
                          emit(this, "confirm", {
                            ruleType: r.id,
                            options: opts,
                          })
                        }}
                      >
                        <span class="icon-wrap">
                          <img src=${r.img} alt=${i18n.t(r.label)} />
                          ${r.options && r.options.handicap !== true ? html`<span class="badge">${badgeText(r.options)}</span>` : ""}
                        </span>
                        ${
                          r.options?.handicap === true
                            ? html`
                                <span class="handicap-label"
                                  >${i18n.t("Handicap")}
                                  (${this._handicap})</span
                                >
                                <input
                                  type="range"
                                  min="5"
                                  max="30"
                                  step="1"
                                  .value=${String(this._handicap)}
                                  @input=${this._onHandicapChange}
                                  @click=${(e) => e.stopPropagation()}
                                  class="handicap-inline-slider"
                                  aria-label="Handicap level"
                                />
                              `
                            : html`${i18n.t(r.label)}`
                        }
                      </button>`
                  )}
                </div>
              </div>`
          )}
        </div>
        <button
          class="msg-btn"
          type="button"
          aria-label=${i18n.t("Send message")}
          @click=${() => emit(this, "message")}
        >
          💬
        </button>
        <button class="cancel" @click=${() => emit(this, "cancel")}>
          ${i18n.t("Cancel")}
        </button>
      </div>
    </div>`
  }
}

customElements.define("challenge-modal", ChallengeModal)
