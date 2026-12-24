// <won-counter> — running total of Korean won earned by the hall, with a
// breakdown for anonymous entries, named entries and noodles eaten. Each live
// arrival (a `hall-avatar-enter` event from <snes-hall>) adds `amount` to the
// anonymous line or `named-amount` to the named line; each `hall-avatar-eat`
// adds `food-amount` to the food line. Totals are kept in localStorage for
// this browser.
//
// Attributes:
//   amount       — won added per anonymous arrival (default 1800)
//   named-amount — won added per named arrival (default 3000)
//   food-amount  — won added when an avatar starts eating (default 2800)
//   storage-key  — localStorage key (default "billiards:hall-won:v1")
//   cooldown     — ms before the same userId counts again (default 60000)
//   label        — heading above the breakdown (default "당구장 매니저")
import { LitElement, html, css } from "lit";

class WonCounter extends LitElement {
  static properties = {
    amount: { type: Number },
    namedAmount: { type: Number, attribute: "named-amount" },
    foodAmount: { type: Number, attribute: "food-amount" },
    storageKey: { type: String, attribute: "storage-key" },
    cooldown: { type: Number },
    label: { type: String },
    anon: { state: true },
    named: { state: true },
    food: { state: true },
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
      gap: 4px;
      height: 100%;
      padding: 10px 14px;
      background: #1f2427;
      border: 1px solid #343b3f;
      border-radius: var(--won-radius, 12px);
      box-shadow: 0 18px 36px -30px #000;
      line-height: 1.3;
      white-space: nowrap;
    }

    .label {
      font-size: 12px;
      color: #c9d6c5;
      letter-spacing: 0.5px;
    }

    .rows {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 1rem;
      font-size: 14px;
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

    .row.total {
      margin-top: 2px;
      padding-top: 6px;
      border-top: 1px solid #6e5a44;
      font-size: 18px;
    }

    .row.total .name {
      color: #f4ebd8;
    }

    /* Pops sit inside .rows so top: 0 lines them up with the first
       category row on the left. */
    .pop {
      position: absolute;
      right: 0;
      top: 0;
      color: #f2c94c;
      font-size: 13px;
      font-weight: bold;
      pointer-events: none;
      animation: rise 3600ms ease-out forwards;
    }

    .pop.food {
      color: #ffb36b;
    }

    @keyframes rise {
      from {
        opacity: 1;
        transform: translateY(0);
      }
      to {
        opacity: 0;
        transform: translateY(-20px);
      }
    }
  `;

  #seen = new Map();
  #onEnter = (e) => this.#handleEnter(e.detail);
  #onEat = () => this.#handleEat();
  #onStorage = (e) => {
    if (e.key === this.storageKey) this.#load();
  };

  constructor() {
    super();
    this.amount = 1800;
    this.namedAmount = 3000;
    this.foodAmount = 2800;
    this.storageKey = "billiards:hall-won:v1";
    this.cooldown = 60000;
    this.label = "당구장 매니저";
    this.anon = 0;
    this.named = 0;
    this.food = 0;
  }

  connectedCallback() {
    super.connectedCallback();
    this.#load();
    document.addEventListener("hall-avatar-enter", this.#onEnter);
    document.addEventListener("hall-avatar-eat", this.#onEat);
    window.addEventListener("storage", this.#onStorage);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener("hall-avatar-enter", this.#onEnter);
    document.removeEventListener("hall-avatar-eat", this.#onEat);
    window.removeEventListener("storage", this.#onStorage);
  }

  #load() {
    const { anon, named, food } = readTotals(this.storageKey);
    this.anon = anon;
    this.named = named;
    this.food = food;
  }

  #handleEnter(detail) {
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

  #handleEat() {
    this.#add("food", this.foodAmount);
    this.#showPop(this.foodAmount, true);
  }

  #add(kind, won) {
    const prev = readTotals(this.storageKey);
    const next = {
      anon: prev.anon + (kind === "anon" ? won : 0),
      named: prev.named + (kind === "named" ? won : 0),
      food: prev.food + (kind === "food" ? won : 0),
    };
    writeTotals(this.storageKey, next);
    this.anon = next.anon;
    this.named = next.named;
    this.food = next.food;
  }

  #showPop(won, food = false) {
    const pop = document.createElement("span");
    pop.className = food ? "pop food" : "pop";
    pop.textContent = food ? `🍜 라면 +${won}원` : `+${won}원`;
    this.renderRoot.querySelector(".rows")?.appendChild(pop);
    pop.addEventListener("animationend", () => pop.remove());
    setTimeout(() => pop.remove(), 4800);
  }

  render() {
    const total = this.anon + this.named + this.food;
    return html`
      <div class="box" role="status" aria-live="polite">
        <span class="label">${this.label}</span>
        <div class="rows">
          <div class="row">
            <span class="name">👥 익명 손님</span>
            <span class="value">₩${this.anon.toLocaleString("ko-KR")}</span>
          </div>
          <div class="row">
            <span class="name">👧 단골 손님</span>
            <span class="value">₩${this.named.toLocaleString("ko-KR")}</span>
          </div>
          <div class="row food">
            <span class="name">🍜 라면 판매</span>
            <span class="value">₩${this.food.toLocaleString("ko-KR")}</span>
          </div>
          <div class="row total">
            <span class="name">오늘의 매출</span>
            <span class="value">₩${total.toLocaleString("ko-KR")}</span>
          </div>
        </div>
      </div>
    `;
  }
}

function readTotals(key) {
  const zero = { anon: 0, named: 0, food: 0 };
  try {
    const data = JSON.parse(localStorage.getItem(key) || "null");
    if (!data || typeof data !== "object") return zero;
    const num = (v) => (Number.isFinite(v) ? v : 0);
    if (
      Number.isFinite(data.anon) ||
      Number.isFinite(data.named) ||
      Number.isFinite(data.food)
    ) {
      return {
        anon: num(data.anon),
        named: num(data.named),
        food: num(data.food),
      };
    }
    // Old shape without a named line: all entries count as anonymous.
    return { anon: num(data.enter ?? data.total), named: 0, food: 0 };
  } catch {
    return zero;
  }
}

function writeTotals(key, { anon, named, food }) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify({
        total: anon + named + food,
        anon,
        named,
        food,
        updatedAt: Date.now(),
      }),
    );
  } catch {
    // Storage blocked: keep the in-memory totals for this page only.
  }
}

customElements.define("won-counter", WonCounter);
