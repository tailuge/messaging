// <won-counter> — running total of Korean won earned by the hall, with a
// breakdown for anonymous entries, named entries and noodles eaten. Each live
// arrival (a `hall-avatar-enter` event from <snes-hall>) adds `amount` to the
// anonymous line or `named-amount` to the named line; each `hall-avatar-eat`
// adds `food-amount` to the food line. Totals are kept in localStorage for
// this browser.
//
// Attributes:
//   amount       — won added per anonymous arrival (default 3600)
//   named-amount — won added per named arrival (default 24000)
//   food-amount  — won added when an avatar starts eating (default 1800)
//   storage-key  — localStorage key (default "billiards:hall-won:v1")
//   cooldown     — ms before the same userId counts again (default 60000)
//   label        — heading above the breakdown (default: translated
//                  "Billiard hall manager")
//
// Costs (no timers; checked lazily on hall events):
//   wifi — charged on the first hall event after 45 seconds, 64 × users²
//   cat  — charged when the cat is clicked, fixed 400
//
// Text comes from i18n.js (English keys, Korean and Japanese translations),
// and money is shown in won or yen to match the current locale.
import { html, css } from "lit";
import { I18nElement, i18n } from "../i18n.js";
import { userStore } from "../user-store.js";

const WIFI_BASE = 64;
const WIFI_INTERVAL_MS = 45000;
const CAT_AMOUNT = 400;

const CURRENCY = {
  ja: {
    money: (value) => `¥${value.toLocaleString("ja-JP")}`,
    pop: (value) => `¥${value.toLocaleString("ja-JP")}`,
  },
  ko: {
    money: (value) => `₩${value.toLocaleString("ko-KR")}`,
    pop: (value) => `${value.toLocaleString("ko-KR")}원`,
  },
};

function currency() {
  return CURRENCY[i18n.lang] ?? CURRENCY.ko;
}

class WonCounter extends I18nElement {
  static properties = {
    amount: { type: Number },
    namedAmount: { type: Number, attribute: "named-amount" },
    foodAmount: { type: Number, attribute: "food-amount" },
    storageKey: { type: String, attribute: "storage-key" },
    cooldown: { type: Number },
    label: { type: String },
    userName: { state: true },
    anon: { state: true },
    named: { state: true },
    food: { state: true },
    wifi: { state: true },
    cat: { state: true },
  };

  static styles = css`
    :host {
      display: block;
      min-width: 100px;
      color: #f4ebd8;
      font-family:
        "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", "Courier New",
        sans-serif;
      color-scheme: dark;
    }

    .box {
      position: relative;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: 2px;
      height: 100%;
      padding: 7px 12px;
      background: #1f2427;
      border: 1px solid #343b3f;
      border-radius: var(--won-radius, 12px);
      box-shadow: 0 18px 36px -30px #000;
      line-height: 1.3;
      white-space: nowrap;
    }

    .label {
      font-size: 11px;
      color: #c9d6c5;
      letter-spacing: 0.5px;
    }

    .rows {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 1rem;
      font-size: 13px;
    }

    .row .name {
      color: #c9d6c5;
    }

    .row .value {
      font-weight: bold;
      color: #f2c94c;
    }

    .row.food .value {
      color: #ffb36b;
    }

    .row.cost .value {
      color: #ff8a8a;
    }

    .row.total {
      margin-top: 1px;
      padding-top: 4px;
      border-top: 1px solid #6e5a44;
      font-size: 15px;
    }

    .row.total .name {
      color: #f4ebd8;
    }

    /* Page note slotted into the panel: it wraps like normal text, unlike
       the nowrap total rows above it. */
    ::slotted(*) {
      white-space: normal;
    }

    /* Pops sit inside .rows and start at its bottom edge, on the total
       line, then rise up through the rows. */
    .pop {
      position: absolute;
      right: 0;
      bottom: 0;
      color: #f2c94c;
      font-size: 13px;
      font-weight: bold;
      pointer-events: none;
      animation: rise 3600ms ease-out forwards;
    }

    .pop.food {
      color: #ffb36b;
    }

    /* Costs fall downward from the top of the rows, the mirror of income
       rising from the total line. */
    .pop.wifi,
    .pop.cat {
      top: 0;
      bottom: auto;
      font-weight: normal;
      animation-name: fall;
    }

    .pop.wifi {
      color: #9fc2ff;
    }

    .pop.cat {
      color: #ffd27a;
    }

    @keyframes rise {
      from {
        opacity: 1;
        transform: translateY(0);
      }
      to {
        opacity: 0;
        transform: translateY(-90px);
      }
    }

    @keyframes fall {
      from {
        opacity: 1;
        transform: translateY(0);
      }
      to {
        opacity: 0;
        transform: translateY(45px);
      }
    }
  `;

  #seen = new Map();
  #countries = new Set();
  #userCount = 0;
  #lastWifiAt = 0;
  #onEnter = (e) => this.#handleEnter(e.detail);
  #onEat = (e) => this.#handleEat(e.detail);
  #onCatFeed = () => {
    this.#add("cat", CAT_AMOUNT);
    this.#showPop(CAT_AMOUNT, "cat");
  };
  #onStorage = (e) => {
    if (e.key === this.storageKey) this.#load();
  };
  #onUserStore = () => {
    this.userName = userStore.userName || "";
  };

  constructor() {
    super();
    this.amount = 3600;
    this.namedAmount = 24000;
    this.foodAmount = 1800;
    this.storageKey = "billiards:hall-won:v1";
    this.cooldown = 60000;
    this.label = "";
    this.userName = userStore.userName || "";
    this.anon = 0;
    this.named = 0;
    this.food = 0;
    this.wifi = 0;
    this.cat = 0;
  }

  connectedCallback() {
    super.connectedCallback();
    this.#load();
    if (!this.#lastWifiAt) this.#lastWifiAt = Date.now();
    document.addEventListener("hall-avatar-enter", this.#onEnter);
    document.addEventListener("hall-avatar-eat", this.#onEat);
    document.addEventListener("hall-cat-feed", this.#onCatFeed);
    window.addEventListener("storage", this.#onStorage);
    userStore.addEventListener("change", this.#onUserStore);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener("hall-avatar-enter", this.#onEnter);
    document.removeEventListener("hall-avatar-eat", this.#onEat);
    document.removeEventListener("hall-cat-feed", this.#onCatFeed);
    window.removeEventListener("storage", this.#onStorage);
    userStore.removeEventListener("change", this.#onUserStore);
  }

  #load() {
    const { anon, named, food, wifi, cat } = readTotals(this.storageKey);
    this.anon = anon;
    this.named = named;
    this.food = food;
    this.wifi = wifi;
    this.cat = cat;
  }

  #handleEnter(detail) {
    this.#noteUsers(detail);
    if (detail?.country) {
      this.#countries.add(String(detail.country).toUpperCase());
    }
    this.#maybeChargeWifi();
    const userId = detail?.userId;
    if (!userId) return;
    const now = Date.now();
    const last = this.#seen.get(userId);
    if (last !== undefined && now - last < this.cooldown) return;
    this.#seen.set(userId, now);

    const isNamed = Boolean(detail?.named);
    const won = isNamed ? this.namedAmount : this.amount;
    this.#add(isNamed ? "named" : "anon", won);
    this.#showPop(won);
  }

  #handleEat(detail) {
    this.#noteUsers(detail);
    this.#maybeChargeWifi();
    this.#add("food", this.foodAmount);
    this.#showPop(this.foodAmount, "food");
  }

  #noteUsers(detail) {
    if (Number.isFinite(detail?.users)) this.#userCount = detail.users;
  }

  #maybeChargeWifi() {
    const now = Date.now();
    if (now - this.#lastWifiAt < WIFI_INTERVAL_MS) return;
    this.#lastWifiAt = now;
    if (this.#userCount <= 0) return;
    const discount = this.#countries.size + 1;
    const won = Math.round(
      (WIFI_BASE * this.#userCount * this.#userCount) / discount,
    );
    this.#add("wifi", won);
    this.#showPop(won, "wifi");
  }

  #add(kind, won) {
    const prev = readTotals(this.storageKey);
    const next = {
      anon: prev.anon + (kind === "anon" ? won : 0),
      named: prev.named + (kind === "named" ? won : 0),
      food: prev.food + (kind === "food" ? won : 0),
      wifi: prev.wifi + (kind === "wifi" ? won : 0),
      cat: prev.cat + (kind === "cat" ? won : 0),
    };
    writeTotals(this.storageKey, next);
    this.anon = next.anon;
    this.named = next.named;
    this.food = next.food;
    this.wifi = next.wifi;
    this.cat = next.cat;
  }

  #showPop(won, kind = "") {
    const pop = document.createElement("span");
    pop.className = kind ? `pop ${kind}` : "pop";
    const amount = currency().pop(won);
    const text = {
      food: i18n.t("Ramen +{amount}", { amount }),
      wifi: i18n.t("Wi-Fi -{amount}", { amount }),
      cat: i18n.t("Cat treats -{amount}", { amount }),
    };
    pop.textContent = text[kind] ?? `+${amount}`;
    this.renderRoot.querySelector(".rows")?.appendChild(pop);
    pop.addEventListener("animationend", () => pop.remove());
    setTimeout(() => pop.remove(), 4800);
  }

  render() {
    const total = this.anon + this.named + this.food - this.wifi - this.cat;
    const money = currency().money;
    const label = this.label || i18n.t("Billiard hall manager");
    return html`
      <div class="box" role="status" aria-live="polite">
        <span class="label">${label} : ${this.userName}</span>
        <div class="rows">
          <div class="row">
            <span class="name">👥 ${i18n.t("Anonymous guest")}</span>
            <span class="value">${money(this.anon)}</span>
          </div>
          <div class="row">
            <span class="name">👧 ${i18n.t("Regular guest")}</span>
            <span class="value">${money(this.named)}</span>
          </div>
          <div class="row food">
            <span class="name">🍜 ${i18n.t("Ramen sales")}</span>
            <span class="value">${money(this.food)}</span>
          </div>
          <div class="row cost">
            <span class="name">📡 ${i18n.t("Wi-Fi fee")}</span>
            <span class="value">-${money(this.wifi)}</span>
          </div>
          <div class="row cost">
            <span class="name">🐈 ${i18n.t("Cat treats")}</span>
            <span class="value">-${money(this.cat)}</span>
          </div>
          <div class="row total">
            <span class="name">${i18n.t("Total revenue")}</span>
            <span class="value">${money(total)}</span>
          </div>
        </div>
        <slot></slot>
      </div>
    `;
  }
}

function readTotals(key) {
  const zero = { anon: 0, named: 0, food: 0, wifi: 0, cat: 0 };
  try {
    const data = JSON.parse(localStorage.getItem(key) || "null");
    if (!data || typeof data !== "object") return zero;
    const num = (v) => (Number.isFinite(v) ? v : 0);
    if (
      Number.isFinite(data.anon) ||
      Number.isFinite(data.named) ||
      Number.isFinite(data.food) ||
      Number.isFinite(data.wifi) ||
      Number.isFinite(data.cat)
    ) {
      return {
        anon: num(data.anon),
        named: num(data.named),
        food: num(data.food),
        wifi: num(data.wifi),
        cat: num(data.cat),
      };
    }
    // Old shape without a named line: all entries count as anonymous.
    return {
      anon: num(data.enter ?? data.total),
      named: 0,
      food: 0,
      wifi: 0,
      cat: 0,
    };
  } catch {
    return zero;
  }
}

function writeTotals(key, { anon, named, food, wifi, cat }) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify({
        total: anon + named + food - wifi - cat,
        anon,
        named,
        food,
        wifi,
        cat,
        updatedAt: Date.now(),
      }),
    );
  } catch {
    // Storage blocked: keep the in-memory totals for this page only.
  }
}

customElements.define("won-counter", WonCounter);
