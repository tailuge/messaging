// <snes-hall> — the SNES billiards hall scene: a pixel-art room of avatars
// that mirror the lobby presence list. The panel is self-contained (its own
// styles and canvas setup) and can sit on any page that has a <lobby-session>
// (an ancestor or elsewhere in the document) publishing presence.
//
// Attributes:
//   fill — the page gives the host a fixed height from CSS (for example
//          height: 50vh). Without it the host shrinks to the canvas, and the
//          canvas sizes itself to the space left in the window below the host.
import { LitElement, html, css } from "lit";
import { getEmoji, flag } from "../utils.js";

class SnesHall extends LitElement {
  static properties = {
    fill: { type: Boolean, reflect: true },
    club: { type: String },
  };

  static styles = css`
    :host {
      box-sizing: border-box;
      --snes-bg: #120d0a;
      --snes-ui-bg: rgb(20 14 18 / 92%);
      --snes-ui-border: #d8c8a8;
      --snes-ui-border-inner: #6e5a44;
      --snes-text: #f4ebd8;
      --snes-accent: #f2c94c;
      position: relative;
      display: block;
      overflow: hidden;
      border: 1px solid #343b3f;
      border-radius: 12px;
      background: var(--snes-bg);
      box-shadow: 0 18px 36px -30px #000;
      color: var(--snes-text);
      font-family:
        "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", "Courier New",
        sans-serif;
      color-scheme: dark;
    }

    #viewport {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
      background: radial-gradient(circle at center, #231812 0%, #100b08 100%);
    }

    canvas {
      display: block;
      max-width: 100%;
      max-height: 100%;
      image-rendering: pixelated;
      image-rendering: crisp-edges;
      box-shadow:
        0 12px 40px rgb(0 0 0 / 85%),
        0 0 0 2px #3b2a1e;
      cursor: pointer;
      touch-action: none;
    }

    /* Fullscreen viewport: fill the screen, keep the 16:10 picture centred
       with black bars. The overlay layers stay inside the viewport so names,
       flags and the dialog boxes remain visible. Other page elements are
       hidden by the browser. */
    #viewport:fullscreen {
      background: #000;
    }

    #viewport:fullscreen canvas {
      max-width: none;
      max-height: none;
      object-fit: contain;
      background: #000;
      cursor: default;
    }

    /* Crisp native-resolution overlay layer for floating NPC names */
    #name-layer {
      position: absolute;
      top: 50%;
      left: 50%;
      pointer-events: none;
      overflow: hidden;
      z-index: 5;
      transform: translate(-50%, -50%);
    }

    /* Crisp overlay for the light of active (spectatable) tables */
    #light-layer {
      position: absolute;
      top: 50%;
      left: 50%;
      pointer-events: none;
      overflow: visible;
      z-index: 4;
      transform: translate(-50%, -50%);
    }

    .table-light {
      position: absolute;
      transform: translate(-50%, -50%);
      pointer-events: none;
      mix-blend-mode: screen;
      background: radial-gradient(
        ellipse at center,
        rgba(255, 232, 175, 0.24) 0%,
        rgba(255, 232, 175, 0.24) 24%,
        rgba(255, 214, 138, 0.16) 24%,
        rgba(255, 214, 138, 0.16) 46%,
        rgba(255, 196, 108, 0.09) 46%,
        rgba(255, 196, 108, 0.09) 70%,
        rgba(255, 180, 90, 0.04) 70%,
        rgba(255, 180, 90, 0.04) 88%,
        rgba(255, 180, 90, 0) 88%
      );
    }

    .npc-tag {
      position: absolute;
      left: 0;
      top: 0;
      display: none;
      transform: translate(-50%, -100%);
      padding: 2px 4px 0;
      font-size: 11px;
      font-weight: bold;
      line-height: 1.2;
      white-space: nowrap;
      color: var(--snes-text);
      background: rgb(18 12 16 / 90%);
      border: 1px solid var(--snes-ui-border);
      border-radius: 2px;
      will-change: transform;
    }

    .npc-tag.me {
      color: var(--snes-accent);
    }

    .npc-tag.selected {
      border-color: var(--snes-accent);
      color: var(--snes-accent);
      z-index: 6;
    }

    .speech-bubble {
      position: absolute;
      left: 0;
      top: 0;
      display: none;
      opacity: 0.5;
      transform: translate(-50%, -100%);
      padding: 2px 6px;
      font-size: 11px;
      line-height: 1.2;
      white-space: nowrap;
      color: #f5e6d0;
      background: rgb(34 24 18 / 90%);
      border: 1px solid rgb(232 142 162 / 70%);
      border-radius: 4px;
      text-shadow: 0 1px 1px rgb(0 0 0 / 85%);
      box-shadow: 0 2px 5px rgb(0 0 0 / 35%);
      will-change: transform;
      z-index: 7;
    }

    .speech-bubble::after {
      content: "";
      position: absolute;
      bottom: -4px;
      left: 50%;
      transform: translateX(-50%);
      border-width: 4px 4px 0;
      border-style: solid;
      border-color: rgb(34 24 18 / 90%) transparent transparent;
    }

    .snes-box {
      pointer-events: auto;
      background: var(--snes-ui-bg);
      border: 2px solid var(--snes-ui-border);
      box-shadow:
        inset 0 0 0 2px var(--snes-ui-border-inner),
        0 4px 0 rgb(0 0 0 / 55%);
      border-radius: 3px;
      padding: 4px 8px;
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      line-height: 1.2;
      letter-spacing: 0.5px;
    }

    /* Compact corner readout for selected avatar */
    #inspector {
      position: absolute;
      bottom: 8px;
      left: 50%;
      transform: translateX(-50%);
      pointer-events: auto;
      z-index: 10;
      min-width: 210px;
      max-width: 92%;
      display: none;
      flex-direction: column;
      gap: 2px;
      padding: 6px 10px;
    }

    #inspector.visible {
      display: flex;
    }

    .inspector-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }

    #insp-name {
      color: var(--snes-accent);
      font-weight: bold;
      font-size: 13px;
    }

    #insp-status {
      color: #c9d6c5;
      font-size: 11px;
      text-transform: uppercase;
    }

    #insp-link {
      color: var(--snes-accent);
      font-size: 12px;
      text-decoration: underline;
    }

    #insp-link[hidden],
    #insp-status[hidden] {
      display: none;
    }

    #insp-place {
      color: var(--snes-text);
      font-size: 11px;
    }

    #insp-place[hidden] {
      display: none;
    }

    #insp-close {
      background: none;
      border: none;
      color: var(--snes-ui-border);
      font-family: inherit;
      font-size: 12px;
      cursor: pointer;
      padding: 0 2px;
    }

    /* Choice overlay when several games share the same table */
    #spectate-overlay {
      position: absolute;
      z-index: 11;
      display: none;
      flex-direction: column;
      gap: 4px;
      min-width: 170px;
      max-width: 260px;
      transform: translate(-50%, -50%);
    }

    #spectate-overlay.visible {
      display: flex;
    }

    .spectate-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      color: var(--snes-accent);
      font-weight: bold;
      font-size: 12px;
    }

    #spectate-close {
      background: none;
      border: none;
      color: var(--snes-ui-border);
      font-family: inherit;
      font-size: 12px;
      cursor: pointer;
      padding: 0 2px;
    }

    .spectate-choice {
      background: rgb(46 34 26 / 90%);
      border: 1px solid var(--snes-ui-border-inner);
      border-radius: 2px;
      color: var(--snes-text);
      font-family: inherit;
      font-size: 12px;
      text-align: left;
      padding: 4px 6px;
      cursor: pointer;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .spectate-choice:hover,
    .spectate-choice:focus-visible {
      border-color: var(--snes-accent);
      color: var(--snes-accent);
    }

    /* Compact row of player flags seen since page load, inside the floor's
       bottom-left corner. The layer matches the canvas box; padding keeps
       the flags off the wall border. */
    #flags-layer {
      position: absolute;
      top: 50%;
      left: 50%;
      box-sizing: border-box;
      z-index: 5;
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: 1px;
      padding: 0 0 3% 3.5%;
      font-size: min(11px, 2.2vw);
      line-height: 1;
      pointer-events: none;
      overflow: hidden;
      transform: translate(-50%, -50%);
    }

    @media (width <= 520px) {
      .snes-box {
        font-size: 11px;
        padding: 3px 6px;
      }
    }
  `;

  #cleanup = null;
  // The first presence list is always the snapshot, not live arrivals: it
  // can come from the seed in #start or from the first users-change after
  // joinLobby. Only later updates dispatch entry events.
  #onUsers = (e) => {
    if (!this.__sync) return;
    this.__sync(e.detail, !this.__seeded);
    this.__seeded = true;
  };

  connectedCallback() {
    super.connectedCallback();
    // users-change bubbles and is composed, so the document sees the
    // <lobby-session> event wherever the session lives in the page.
    document.addEventListener("users-change", this.#onUsers);
    if (this.__ready) this.#cleanup = this.#start();
  }

  firstUpdated() {
    this.__ready = true;
    this.#cleanup = this.#start();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener("users-change", this.#onUsers);
    this.#cleanup?.();
    this.#cleanup = null;
  }

  render() {
    return html`
      <div id="viewport">
        <canvas id="gameCanvas"></canvas>
        <div id="light-layer" aria-hidden="true"></div>
        <div id="name-layer" aria-hidden="true"></div>
        <div id="flags-layer" aria-hidden="true"></div>

        <!-- Compact bottom dialog box when an avatar is selected -->
        <div
          id="spectate-overlay"
          class="snes-box"
          role="dialog"
          aria-label="관찰할 게임 선택"
        >
          <div class="spectate-head">
            <span>관찰할 게임 선택</span>
            <button id="spectate-close" type="button" title="닫기">[x]</button>
          </div>
          <div id="spectate-choices"></div>
        </div>

        <div id="inspector" class="snes-box" role="status" aria-live="polite">
          <div class="inspector-row">
            <span id="insp-name">이름</span>
            <button id="insp-close" type="button" title="닫기">[x]</button>
          </div>
          <div class="inspector-row">
            <span id="insp-status">돌아다니는 중</span>
            <span id="insp-place" hidden></span>
          </div>
          <div class="inspector-row">
            <a
              id="insp-link"
              href="https://billiards.tailuge.workers.dev/lobby"
              hidden
              >플레이하려면 로비로 가세요</a
            >
          </div>
        </div>
      </div>
    `;
  }

  #start() {
    const host = this;
    const root = this.renderRoot;
    // Presence may be an ancestor (snes.html), elsewhere in the page (kmap),
    // or in the same shadow root (reveal). The lookup only finds the existing
    // <lobby-session>; it never creates a second subscription.
    const sessionEl =
      host.closest("lobby-session") ||
      host.getRootNode().querySelector?.("lobby-session") ||
      document.querySelector("lobby-session");

    // ============================================================
    // 1. CONSTANTS & CONFIGURATION
    // ============================================================
    // Low-res virtual SNES-style canvas (3:2 / 16:10 feel)
    const WORLD_W = 480;
    const WORLD_H = 300;

    const WALL_TOP = 54; // Top playable floor edge
    const WALL_LEFT = 14;
    const WALL_RIGHT = WORLD_W - 14;
    const WALL_BOTTOM = WORLD_H - 12;
    // Right-wall doorway just above the desk, where avatars enter and leave
    // Must stay inside the walkable floor (x <= WALL_RIGHT - 6).
    const EXIT_X = WALL_RIGHT - 6;
    const EXIT_Y = 242;

    const canvas = root.getElementById("gameCanvas");
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.imageSmoothingEnabled = false;
    const nameLayer = root.getElementById("name-layer");
    const lightLayer = root.getElementById("light-layer");
    const flagsLayer = root.getElementById("flags-layer");
    const seenFlags = new Set();

    // Add a flag once per country, when a player enters. Accumulates only.
    function addFlag(country) {
      if (!country) return;
      const key = String(country).toUpperCase();
      if (seenFlags.has(key)) return;
      seenFlags.add(key);
      const f = flag(key);
      const el = document.createElement("span");
      el.textContent = f.emoji;
      if (f.title) el.title = f.title;
      flagsLayer.appendChild(el);
    }

    const inspector = root.getElementById("inspector");
    const inspName = root.getElementById("insp-name");
    const inspStatus = root.getElementById("insp-status");
    const inspPlace = root.getElementById("insp-place");
    const inspLink = root.getElementById("insp-link");
    const inspClose = root.getElementById("insp-close");
    const spectateOverlay = root.getElementById("spectate-overlay");
    const spectateChoices = root.getElementById("spectate-choices");
    const spectateClose = root.getElementById("spectate-close");

    let lastInspStatus = "";
    let spectateOverlayTable = null;
    // ============================================================

    const SKIN_TONES = ["#f2cbb0", "#e2b28f", "#c9926b", "#9e6a47", "#f6d7c1"];
    const HAIR_COLORS = [
      "#3b2618",
      "#5c3a21",
      "#8c5828",
      "#b88a44",
      "#221e26",
      "#6e2c22",
      "#4a4e59",
      "#a34a36",
    ];
    const SHIRT_COLORS = [
      "#4c7a57",
      "#42678a",
      "#9e4742",
      "#b3843c",
      "#6c527a",
      "#3d7a78",
      "#8f593f",
      "#66707a",
      "#b05c72",
      "#59733d",
    ];
    const PANTS_COLORS = [
      "#2e3440",
      "#3d332c",
      "#2d4035",
      "#3b3545",
      "#4a3f33",
      "#2b3847",
    ];

    const BALL_COLORS = [
      "#e8e4d8", // cue
      "#e0b83a",
      "#3a6bb0",
      "#c24438",
      "#6d458a",
      "#d46f31",
      "#3a7d4e",
      "#7a2c2c",
      "#1e1e22",
    ];

    // ============================================================
    // 3. NOODLE COUNTERS, STOOLS & TABLES LAYOUT
    // ============================================================
    // Wooden noodle ledges along the side edges + top counter
    const counters = [
      // Left wall noodle ledge
      { id: "left", x: WALL_LEFT, y: 112, w: 16, h: 120, side: "left" },
      // Right wall noodle ledge
      {
        id: "right",
        x: WALL_RIGHT - 16,
        y: 112,
        w: 16,
        h: 120,
        side: "right",
      },
    ];

    // Reception payment counter flush against the bottom-right wall edges
    const receptionDesk = {
      x: WALL_RIGHT - 56,
      y: WALL_BOTTOM - 22,
      w: 56,
      h: 22,
    };

    // Round bar stools along the top bar counter and side noodle ledges
    const stools = [
      // Along top center bar counter (y=52 is bottom of bar)
      {
        id: 0,
        x: 196,
        y: 60,
        face: "up",
        occupant: null,
        bowlX: 196,
        bowlY: 36,
        steamOffset: 0.4,
      },
      {
        id: 1,
        x: 218,
        y: 60,
        face: "up",
        occupant: null,
        bowlX: 218,
        bowlY: 36,
        steamOffset: 1.7,
      },
      {
        id: 2,
        x: 240,
        y: 60,
        face: "up",
        occupant: null,
        bowlX: 240,
        bowlY: 36,
        steamOffset: 2.9,
      },
      {
        id: 3,
        x: 262,
        y: 60,
        face: "up",
        occupant: null,
        bowlX: 262,
        bowlY: 36,
        steamOffset: 0.9,
      },
      {
        id: 4,
        x: 284,
        y: 60,
        face: "up",
        occupant: null,
        bowlX: 284,
        bowlY: 36,
        steamOffset: 3.4,
      },
      // Along left noodle ledge
      {
        id: 5,
        x: 37,
        y: 132,
        face: "left",
        occupant: null,
        bowlX: 22,
        bowlY: 130,
        steamOffset: 1.1,
      },
      {
        id: 6,
        x: 37,
        y: 168,
        face: "left",
        occupant: null,
        bowlX: 22,
        bowlY: 166,
        steamOffset: 2.3,
      },
      {
        id: 7,
        x: 37,
        y: 204,
        face: "left",
        occupant: null,
        bowlX: 22,
        bowlY: 202,
        steamOffset: 3.8,
      },
      // Along right noodle ledge
      {
        id: 8,
        x: 443,
        y: 132,
        face: "right",
        occupant: null,
        bowlX: 458,
        bowlY: 130,
        steamOffset: 0.6,
      },
      {
        id: 9,
        x: 443,
        y: 168,
        face: "right",
        occupant: null,
        bowlX: 458,
        bowlY: 166,
        steamOffset: 2.0,
      },
      {
        id: 10,
        x: 443,
        y: 204,
        face: "right",
        occupant: null,
        bowlX: 458,
        bowlY: 202,
        steamOffset: 3.1,
      },
    ];

    // 6 billiard tables arranged cleanly in 3x2 grid
    const TABLE_W = 84;
    const TABLE_H = 44;
    const tables = [
      {
        id: 0,
        x: 58,
        y: 96,
        w: TABLE_W,
        h: TABLE_H,
        felt: "#2e5e7a",
        feltDark: "#234a61",
        sagu: true,
        threeBall: true,
        balls: [],
      },
      {
        id: 1,
        x: 198,
        y: 96,
        w: TABLE_W,
        h: TABLE_H,
        felt: "#2e5e7a",
        feltDark: "#234a61",
        sagu: true,
        balls: [],
      },
      {
        id: 2,
        x: 338,
        y: 96,
        w: TABLE_W,
        h: TABLE_H,
        felt: "#2c6b48",
        feltDark: "#225438",
        sagu: false,
        snooker: true,
        balls: [],
      },
      {
        id: 3,
        x: 58,
        y: 194,
        w: TABLE_W,
        h: TABLE_H,
        felt: "#2e5e7a",
        feltDark: "#234a61",
        sagu: true,
        balls: [],
      },
      {
        id: 4,
        x: 198,
        y: 194,
        w: TABLE_W,
        h: TABLE_H,
        felt: "#2c6b48",
        feltDark: "#225438",
        sagu: false,
        balls: [],
      },
      {
        id: 5,
        x: 338,
        y: 194,
        w: TABLE_W,
        h: TABLE_H,
        felt: "#2e5e7a",
        feltDark: "#234a61",
        sagu: true,
        balls: [],
      },
    ];

    // Populate tiny colored billiard balls on each table
    tables.forEach((t) => {
      const innerX = t.x + 12;
      const innerY = t.y + 10;
      const innerW = t.w - 24;
      const innerH = t.h - 20;
      if (t.sagu) {
        // Korean 4-ball (sagu): 1 yellow, 1 white, and 2 red balls.
        // The top-left table uses the 3-ball set: white, red, yellow.
        const saguColors = t.threeBall
          ? ["#e8e4d8", "#c93b32", "#e0b83a"]
          : ["#e8e4d8", "#e0b83a", "#c93b32", "#c93b32"];
        const spots = t.threeBall
          ? [
              [12, Math.floor(innerH * 0.3)],
              [innerW - 14, Math.floor(innerH * 0.3)],
              [innerW - 22, Math.floor(innerH * 0.68)],
            ]
          : [
              [12, Math.floor(innerH * 0.3)],
              [18, Math.floor(innerH * 0.72)],
              [innerW - 14, Math.floor(innerH * 0.28)],
              [innerW - 22, Math.floor(innerH * 0.68)],
            ];
        saguColors.forEach((c, i) => {
          t.balls.push({
            rx: spots[i][0] + Math.floor(Math.random() * 5) - 2,
            ry: spots[i][1] + Math.floor(Math.random() * 3) - 1,
            c,
          });
        });
      } else if (t.snooker) {
        // Snooker table: white cue ball, one red, then the colours in order:
        // yellow, green, brown, blue, pink, black. The colours sit on their
        // usual spots (baulk line, centre, and the top end).
        const midY = Math.floor(innerH * 0.5);
        const spots = [
          [Math.floor(innerW * 0.32), Math.floor(innerH * 0.7), "#e8e4d8"], // cue
          [Math.floor(innerW * 0.58), Math.floor(innerH * 0.3), "#c93b32"], // red
          [10, Math.floor(innerH * 0.28), "#e0b83a"], // yellow
          [10, Math.floor(innerH * 0.72), "#4fbf6a"], // green
          [10, midY, "#8a5a2b"], // brown
          [Math.floor(innerW * 0.5), midY, "#2f6fd0"], // blue
          [Math.floor(innerW * 0.7), midY, "#e88ab0"], // pink
          [innerW - 12, midY, "#1e1e22"], // black
        ];
        spots.forEach(([rx, ry, c]) => {
          t.balls.push({
            rx: rx + Math.floor(Math.random() * 3) - 1,
            ry: ry + Math.floor(Math.random() * 3) - 1,
            c,
          });
        });
      } else {
        // Fresh rack triangle + cue ball
        t.balls.push({ rx: 14, ry: innerH / 2, c: BALL_COLORS[0] });
        const startX = innerW - 22;
        const startY = innerH / 2;
        let b = 1;
        for (let col = 0; col < 3; col++) {
          for (let row = 0; row <= col; row++) {
            t.balls.push({
              rx: startX + col * 4,
              ry: startY + (row - col / 2) * 4,
              c: BALL_COLORS[b % BALL_COLORS.length],
            });
            b++;
          }
        }
      }
      // Keep references for drawing
      t.innerX = innerX;
      t.innerY = innerY;
    });

    // ============================================================
    // 4. PROCEDURAL BACKGROUND BAKE (OFFSCREEN CANVAS)
    //    Wooden plank floor, brick/wood-paneled walls, bar & cue rack
    // ============================================================
    const bgCanvas = document.createElement("canvas");
    bgCanvas.width = WORLD_W;
    bgCanvas.height = WORLD_H;
    const bctx = bgCanvas.getContext("2d");
    bctx.imageSmoothingEnabled = false;

    function bakeBackground() {
      // Outer dark border
      bctx.fillStyle = "#18100c";
      bctx.fillRect(0, 0, WORLD_W, WORLD_H);

      // Warm wooden plank floor
      const plankH = 12;
      const woodTones = ["#6e472c", "#664128", "#754c30", "#5f3c24"];
      for (let y = WALL_TOP; y < WALL_BOTTOM; y += plankH) {
        let x = WALL_LEFT;
        let rowOffset = ((y / plankH) % 2) * 24;
        let first = true;
        while (x < WALL_RIGHT) {
          const w = first ? 32 + rowOffset : 40 + ((x * 13 + y * 7) % 28);
          first = false;
          const tone = woodTones[Math.abs((x + y * 3) >> 4) % woodTones.length];
          bctx.fillStyle = tone;
          bctx.fillRect(x, y, Math.min(w, WALL_RIGHT - x), plankH);

          // Top subtle highlight on plank
          bctx.fillStyle = "rgba(255, 220, 175, 0.08)";
          bctx.fillRect(x, y, Math.min(w, WALL_RIGHT - x), 1);

          // Bottom plank seam
          bctx.fillStyle = "#3d2415";
          bctx.fillRect(x, y + plankH - 1, Math.min(w, WALL_RIGHT - x), 1);

          // Vertical seam
          bctx.fillStyle = "#422717";
          bctx.fillRect(x, y, 1, plankH);

          // Occasional nail dot
          bctx.fillStyle = "#2b190f";
          if ((x + y) % 3 === 0) {
            bctx.fillRect(x + 3, y + 3, 1, 1);
            bctx.fillRect(x + 3, y + plankH - 4, 1, 1);
          }
          x += w;
        }
      }

      // Top wall: muted brick + dark wood wainscoting
      // Upper brick section
      bctx.fillStyle = "#4d2f28";
      bctx.fillRect(WALL_LEFT, 8, WALL_RIGHT - WALL_LEFT, 26);
      for (let by = 8; by < 34; by += 6) {
        const off = ((by - 8) / 6) % 2 === 0 ? 0 : 7;
        for (let bx = WALL_LEFT - off; bx < WALL_RIGHT; bx += 14) {
          const shade = (bx + by) % 28 === 0 ? "#5e3a31" : "#4a2c25";
          bctx.fillStyle = shade;
          const dx = Math.max(bx + 1, WALL_LEFT);
          const dw = Math.min(12, WALL_RIGHT - dx);
          if (dw > 0) bctx.fillRect(dx, by + 1, dw, 4);
        }
      }

      // Wood wainscoting lower wall
      bctx.fillStyle = "#3c2619";
      bctx.fillRect(WALL_LEFT, 34, WALL_RIGHT - WALL_LEFT, 20);
      // Wainscoting vertical panels
      for (let px = WALL_LEFT + 6; px < WALL_RIGHT - 6; px += 22) {
        bctx.fillStyle = "#4e3221";
        bctx.fillRect(px, 37, 16, 13);
        bctx.fillStyle = "#2b1a10";
        bctx.fillRect(px, 50, 16, 1);
      }
      // Brass/wood top rail trim
      bctx.fillStyle = "#8a6240";
      bctx.fillRect(WALL_LEFT, 33, WALL_RIGHT - WALL_LEFT, 2);
      // Baseboard shadow onto floor
      bctx.fillStyle = "rgba(0,0,0,0.38)";
      bctx.fillRect(WALL_LEFT, WALL_TOP, WALL_RIGHT - WALL_LEFT, 5);

      // Side & bottom walls (frame)
      bctx.fillStyle = "#2e1c12";
      bctx.fillRect(0, 0, WALL_LEFT, WORLD_H);
      bctx.fillRect(WALL_RIGHT, 0, WORLD_W - WALL_RIGHT, WORLD_H);
      bctx.fillRect(0, 0, WORLD_W, 8);
      bctx.fillRect(0, WALL_BOTTOM, WORLD_W, WORLD_H - WALL_BOTTOM);

      // Inner wall bevel trim
      bctx.fillStyle = "#6e4b32";
      bctx.fillRect(WALL_LEFT - 2, 6, 2, WALL_BOTTOM - 4);
      bctx.fillRect(WALL_RIGHT, 6, 2, WALL_BOTTOM - 4);
      bctx.fillRect(WALL_LEFT - 2, 6, WALL_RIGHT - WALL_LEFT + 4, 2);
      bctx.fillRect(WALL_LEFT - 2, WALL_BOTTOM, WALL_RIGHT - WALL_LEFT + 4, 2);

      // ---- Props along top wall ----
      // Center: Cozy Snack/Drink Counter
      drawBarCounter(182, 28, 116, 24);
      // Right: Chalkboard & Drink Vending Machine
      drawWallBoard(356, 14, 46, 22);
      drawVendingMachine(418, 16);

      // Small doorway mat at bottom center
      bctx.fillStyle = "#4d2b24";
      bctx.fillRect(WORLD_W / 2 - 22, WALL_BOTTOM - 6, 44, 6);
      bctx.fillStyle = "#7a4438";
      bctx.fillRect(WORLD_W / 2 - 19, WALL_BOTTOM - 5, 38, 4);

      // Pre-bake static wooden side counters onto background canvas
      for (let i = 0; i < counters.length; i++) {
        const c = counters[i];
        const x = Math.round(c.x);
        const y = Math.round(c.y);
        bctx.fillStyle = "rgba(0,0,0,0.34)";
        if (c.side === "left") {
          bctx.fillRect(x + c.w, y + 2, 4, c.h);
        } else {
          bctx.fillRect(x - 4, y + 2, 4, c.h);
        }
        bctx.fillStyle = "#382114";
        bctx.fillRect(x, y, c.w, c.h);
        bctx.fillStyle = "#91633e";
        bctx.fillRect(x, y, c.w, c.h - 4);
        bctx.fillStyle = "#b38156";
        bctx.fillRect(x + 1, y + 1, c.w - 2, 2);
        bctx.fillRect(x + (c.side === "left" ? c.w - 2 : 1), y + 1, 2, c.h - 6);
        bctx.fillStyle = "#26150c";
        bctx.fillRect(x, y + c.h - 2, c.w, 2);
      }
    }

    // Pre-bake static overhead pendant light overlay onto an offscreen canvas
    const lightCanvas = document.createElement("canvas");
    lightCanvas.width = WORLD_W;
    lightCanvas.height = WORLD_H;
    const lctx = lightCanvas.getContext("2d");
    lctx.imageSmoothingEnabled = false;
    function bakeLights() {
      for (let i = 0; i < tables.length; i++) {
        const t = tables[i];
        const cx = t.x + t.w / 2;
        const cy = t.y + t.h / 2;
        // Keep the pool tight: radius is half the table width.
        const r = t.w / 2;
        const grad = lctx.createRadialGradient(cx, cy, 8, cx, cy, r);
        grad.addColorStop(0, "rgba(255, 224, 150, 0.24)");
        grad.addColorStop(0.6, "rgba(255, 195, 110, 0.08)");
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        // Clip the pool to the table rectangle so it does not spill onto the floor.
        // Raise the bottom edge by 2px so the light stops above the dark apron.
        lctx.save();
        lctx.beginPath();
        lctx.rect(t.x, t.y, t.w, t.h - 2);
        lctx.clip();
        lctx.fillStyle = grad;
        lctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        lctx.restore();
      }
    }
    bakeLights();

    function drawVendingMachine(x, y) {
      const w = 28;
      const h = 38;
      // Shadow onto floor/wall
      bctx.fillStyle = "rgba(0, 0, 0, 0.36)";
      bctx.fillRect(x + 2, y + h, w - 2, 3);
      // Outer metallic cabinet (retro red/white drink machine)
      bctx.fillStyle = "#1c181a";
      bctx.fillRect(x, y, w, h);
      bctx.fillStyle = "#b83b32";
      bctx.fillRect(x + 1, y + 1, w - 2, h - 2);
      // Top highlight edge
      bctx.fillStyle = "#d95b52";
      bctx.fillRect(x + 1, y + 1, w - 2, 2);
      // Dimmed display window backlight
      bctx.fillStyle = "#8ea8b5";
      bctx.fillRect(x + 3, y + 4, w - 6, 16);
      bctx.fillStyle = "#68818e";
      bctx.fillRect(x + 3, y + 10, w - 6, 1);
      bctx.fillRect(x + 3, y + 15, w - 6, 1);
      // Tiny colorful drink cans/bottles inside
      const cans = [
        "#e0463c",
        "#3b82c4",
        "#5cb85c",
        "#f0c24b",
        "#8e5ea2",
        "#e67e22",
      ];
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 5; c++) {
          bctx.fillStyle = cans[(r * 5 + c) % cans.length];
          bctx.fillRect(x + 4 + c * 4, y + 6 + r * 5, 3, 4);
          bctx.fillStyle = "rgba(255,255,255,0.45)";
          bctx.fillRect(x + 4 + c * 4, y + 6 + r * 5, 1, 2);
        }
      }
      // Selection buttons & coin slot panel
      bctx.fillStyle = "#2b2528";
      bctx.fillRect(x + 3, y + 22, w - 6, 5);
      bctx.fillStyle = "#f2c94c";
      bctx.fillRect(x + 5, y + 24, 2, 1);
      bctx.fillRect(x + 9, y + 24, 2, 1);
      bctx.fillRect(x + 13, y + 24, 2, 1);
      bctx.fillStyle = "#95a5a6";
      bctx.fillRect(x + 20, y + 23, 3, 3);
      // Bottom pickup chute
      bctx.fillStyle = "#181416";
      bctx.fillRect(x + 4, y + 29, w - 8, 7);
      bctx.fillStyle = "#3a3336";
      bctx.fillRect(x + 5, y + 30, w - 10, 2);
    }

    function drawBarCounter(x, y, w, h) {
      // Counter body
      bctx.fillStyle = "#382114";
      bctx.fillRect(x, y, w, h);
      // Wooden countertop
      bctx.fillStyle = "#91633e";
      bctx.fillRect(x, y, w, 10);
      bctx.fillStyle = "#b38156";
      bctx.fillRect(x + 1, y + 1, w - 2, 2);
      // Front vertical trim panels
      bctx.fillStyle = "#4e3221";
      for (let px = x + 4; px < x + w - 4; px += 18) {
        bctx.fillRect(px, y + 12, 14, h - 14);
      }
      // Bottom baseboard
      bctx.fillStyle = "#26150c";
      bctx.fillRect(x, y + h - 2, w, 2);
    }

    function drawWallBoard(x, y, w, h) {
      bctx.fillStyle = "#755032";
      bctx.fillRect(x, y, w, h);
      bctx.fillStyle = "#203328";
      bctx.fillRect(x + 2, y + 2, w - 4, h - 4);
      // Tiny chalk scores
      bctx.fillStyle = "#c9d4cc";
      bctx.fillRect(x + 5, y + 6, 12, 1);
      bctx.fillRect(x + 5, y + 10, 8, 1);
      bctx.fillRect(x + 5, y + 14, 15, 1);
      bctx.fillRect(x + 28, y + 6, 10, 1);
      bctx.fillRect(x + 30, y + 10, 8, 1);
    }

    bakeBackground();

    // ============================================================
    // 5. COLLISION & NAVIGATION HELPERS
    // ============================================================
    function isBlocked(x, y, pad = 6) {
      if (x < WALL_LEFT + pad || x > WALL_RIGHT - pad) return true;
      if (y < WALL_TOP + 6 || y > WALL_BOTTOM - 3) return true;
      // Reception desk at bottom right
      if (
        x > receptionDesk.x - pad &&
        x < receptionDesk.x + receptionDesk.w + pad &&
        y > receptionDesk.y - 2 &&
        y < WALL_BOTTOM
      ) {
        return true;
      }
      // Side noodle counters
      for (let i = 0; i < counters.length; i++) {
        const c = counters[i];
        if (
          x > c.x - pad &&
          x < c.x + c.w + pad &&
          y > c.y - 2 &&
          y < c.y + c.h + 2
        ) {
          return true;
        }
      }
      // Billiards tables
      for (let i = 0; i < tables.length; i++) {
        const t = tables[i];
        if (
          x > t.x - pad &&
          x < t.x + t.w + pad &&
          y > t.y - 2 &&
          y < t.y + t.h + 4
        ) {
          return true;
        }
      }
      return false;
    }

    // Returns the table that blocks the point, or null.
    function blockingTable(x, y, pad = 6) {
      for (let i = 0; i < tables.length; i++) {
        const t = tables[i];
        if (
          x > t.x - pad &&
          x < t.x + t.w + pad &&
          y > t.y - 2 &&
          y < t.y + t.h + 4
        ) {
          return t;
        }
      }
      return null;
    }

    function getFreeStool() {
      const free = stools.filter((s) => s.occupant === null);
      if (free.length === 0) return null;
      return free[Math.floor(Math.random() * free.length)];
    }

    function releaseStool(a) {
      if (a.targetStool && a.targetStool.occupant === a.id) {
        a.targetStool.occupant = null;
      }
      a.targetStool = null;
    }

    function getRandomSpotAroundTable(t) {
      const side = Math.floor(Math.random() * 4);
      let tx = t.x + t.w / 2;
      let ty = t.y + t.h / 2;
      let dir = "down";
      const margin = 10;
      if (side === 0) {
        tx = t.x + 12 + Math.random() * (t.w - 24);
        ty = t.y - margin;
        dir = "down";
      } else if (side === 1) {
        tx = t.x + 12 + Math.random() * (t.w - 24);
        ty = t.y + t.h + margin;
        dir = "up";
      } else if (side === 2) {
        tx = t.x - margin - 2;
        ty = t.y + 8 + Math.random() * (t.h - 16);
        dir = "right";
      } else {
        tx = t.x + t.w + margin + 2;
        ty = t.y + 8 + Math.random() * (t.h - 16);
        dir = "left";
      }
      return { x: tx, y: ty, face: dir };
    }

    function getRandomOpenSpot() {
      for (let tries = 0; tries < 40; tries++) {
        const x =
          WALL_LEFT + 14 + Math.random() * (WALL_RIGHT - WALL_LEFT - 28);
        const y = WALL_TOP + 12 + Math.random() * (WALL_BOTTOM - WALL_TOP - 22);
        if (!isBlocked(x, y, 8)) return { x, y, face: "down" };
      }
      return { x: WORLD_W / 2, y: WORLD_H - 30, face: "up" };
    }

    // ============================================================
    // 6. AVATAR SYSTEM (Zelda-style top-down pixel sprites)
    // ============================================================
    const avatars = [];
    let nextId = 1;
    let selectedAvatarId = null;

    // Hide placeholder names that start with "Anon" (case sensitive).
    function displayName(name) {
      return name.startsWith("Anon") ? "" : name;
    }

    function createAvatar(user) {
      // New avatars enter from the right-wall doorway, just above the desk.
      const spot = {
        x: EXIT_X - Math.random() * 4,
        y: EXIT_Y,
        face: "left",
      };

      const avatarName = user.userName || user.userId || "";
      const tagEl = document.createElement("div");
      tagEl.className = "npc-tag";
      tagEl.textContent = displayName(avatarName);
      nameLayer.appendChild(tagEl);

      const avatar = {
        id: nextId++,
        userId: user.userId,
        name: avatarName,
        ruleType: user.ruleType,
        origin: user.meta?.origin ?? "",
        country: user.meta?.country ?? "",
        city: user.meta?.city ?? "",
        tableId: user.tableId,
        options: user.options,
        isSpectator: user.isSpectator,
        tagEl,
        x: spot.x,
        y: spot.y,
        tx: spot.x,
        ty: spot.y,
        desiredFace: spot.face,
        dir: spot.face,
        speed: 22 + Math.random() * 14,
        state: "idle", // "idle" | "walk" | "to_stool" | "eating"
        targetStool: null,
        statusText: "구경 중",
        timer: 1 + Math.random() * 3,
        animTime: Math.random() * 10,
        skin: SKIN_TONES[Math.floor(Math.random() * SKIN_TONES.length)],
        hair: HAIR_COLORS[Math.floor(Math.random() * HAIR_COLORS.length)],
        shirt: SHIRT_COLORS[Math.floor(Math.random() * SHIRT_COLORS.length)],
        pants: PANTS_COLORS[Math.floor(Math.random() * PANTS_COLORS.length)],
      };
      return avatar;
    }

    // Carom rules (sagu, libre, three-cushion) use the pockeless tables.
    // Every other rule (snooker, eightball, nineball, blank) uses the pocket
    // tables. "sagu-eat" is a dining avatar, not a game, so it stays pocket.
    function tableClassForRule(ruleType) {
      const r = String(ruleType || "").toLowerCase();
      if (r.includes("eat")) return "pocket";
      if (
        r.includes("threecushion") ||
        r.includes("libre") ||
        r.includes("sagu")
      )
        return "carom";
      return "pocket";
    }

    // Tables for a rule, preferred first: the snooker table for snooker, the
    // pool table for the other pocket games.
    function candidateTables(ruleType) {
      const r = String(ruleType || "").toLowerCase();
      if (tableClassForRule(r) === "carom") {
        return tables.filter((t) => t.sagu);
      }
      const wantSnooker = r.includes("snooker");
      return tables
        .filter((t) => !t.sagu)
        .sort((a, b) => {
          const pa = Boolean(a.snooker) === wantSnooker ? 0 : 1;
          const pb = Boolean(b.snooker) === wantSnooker ? 0 : 1;
          return pa - pb;
        });
    }

    function isThreeCushion(ruleType) {
      return String(ruleType || "")
        .toLowerCase()
        .includes("threecushion");
    }

    // The top-left carom table (3-ball set) is the home of three-cushion.
    function threeCushionTable() {
      return tables.find((t) => t.sagu && t.threeBall) || tables[0];
    }

    // One shared table for every game in the hall. Each tableId gets one
    // table of its rule's class: a free table if there is one, else the
    // least-loaded table (several games can share a table). Sorted by tableId
    // so every browser gets the same result, and players of the same game
    // meet at the same table. Three-cushion games always prefer the top-left
    // table and can share it.
    function gameTableMap() {
      const rules = new Map();
      for (const a of avatars) {
        if (!a.tableId || a.state === "leaving") continue;
        const key = String(a.tableId);
        if (!rules.has(key)) rules.set(key, a.ruleType);
      }
      const assigned = new Map();
      const loads = new Map();
      for (const key of [...rules.keys()].sort()) {
        const rule = rules.get(key);
        const t = isThreeCushion(rule)
          ? threeCushionTable()
          : pickLeastLoaded(candidateTables(rule), loads);
        assigned.set(key, t);
        loads.set(t.id, (loads.get(t.id) || 0) + 1);
      }
      return assigned;
    }

    function pickLeastLoaded(candidates, loads) {
      let best = candidates[0];
      let bestLoad = Infinity;
      for (const t of candidates) {
        const load = loads.get(t.id) || 0;
        if (load < bestLoad) {
          best = t;
          bestLoad = load;
        }
      }
      return best;
    }

    function tableForGame(tableId, ruleType) {
      return (
        gameTableMap().get(String(tableId)) || candidateTables(ruleType)[0]
      );
    }

    // Table for a player with no tableId: the least-loaded table of the
    // rule's class. Three-cushion players prefer the top-left table.
    function leastLoadedTable(ruleType) {
      if (isThreeCushion(ruleType)) return threeCushionTable();
      const loads = new Map();
      for (const t of gameTableMap().values()) {
        loads.set(t.id, (loads.get(t.id) || 0) + 1);
      }
      return pickLeastLoaded(candidateTables(ruleType), loads);
    }

    function chooseNextGoal(a) {
      a.commanded = false;
      releaseStool(a);
      // Avatars in a game always go to their table, on any side of it.
      if (a.tableId) {
        const t = tableForGame(a.tableId, a.ruleType);
        const s = getRandomSpotAroundTable(t);
        a.tx = s.x;
        a.ty = s.y;
        a.desiredFace = s.face;
        a.statusText = Math.random() < 0.5 ? "각도 잡는 중" : "게임 구경 중";
        a.state = "walk";
        a.timer = 4 + Math.random() * 4;
        return;
      }
      const rule = String(a.ruleType || "").toLowerCase();
      // Carom players stand around a pockeless table, even with no tableId.
      if (!rule.includes("eat") && tableClassForRule(rule) === "carom") {
        const t = leastLoadedTable(rule);
        const s = getRandomSpotAroundTable(t);
        a.tx = s.x;
        a.ty = s.y;
        a.desiredFace = s.face;
        a.statusText = Math.random() < 0.5 ? "각도 잡는 중" : "게임 구경 중";
        a.state = "walk";
        a.timer = 4 + Math.random() * 4;
        return;
      }
      // Snooker players stand around the snooker table.
      if (rule.includes("snooker")) {
        const t = leastLoadedTable(rule);
        const s = getRandomSpotAroundTable(t);
        a.tx = s.x;
        a.ty = s.y;
        a.desiredFace = s.face;
        a.statusText = Math.random() < 0.5 ? "각도 잡는 중" : "게임 구경 중";
        a.state = "walk";
        a.timer = 4 + Math.random() * 4;
        return;
      }
      const roll = Math.random();
      // ~28% chance to go sit on an open stool and eat noodles;
      // sagu-eat avatars are much more likely to head for a stool
      if (roll < (a.ruleType === "sagu-eat" ? 0.85 : 0.28)) {
        const stool = getFreeStool();
        if (stool) {
          stool.occupant = a.id;
          a.targetStool = stool;
          a.tx = stool.x;
          a.ty = stool.y;
          a.desiredFace = stool.face;
          a.statusText = "국수 먹으러 가는 중";
          a.state = "to_stool";
          a.timer = 7 + Math.random() * 3;
          return;
        }
      }
      // Avatars not in a game are more likely to stand near a random table.
      if (roll < 0.78) {
        const t = tables[Math.floor(Math.random() * tables.length)];
        const s = getRandomSpotAroundTable(t);
        a.tx = s.x;
        a.ty = s.y;
        a.desiredFace = s.face;
        a.statusText = Math.random() < 0.5 ? "각도 잡는 중" : "게임 구경 중";
      } else {
        const s = getRandomOpenSpot();
        a.tx = s.x;
        a.ty = s.y;
        a.desiredFace = null;
        a.statusText = "돌아다니는 중";
      }
      a.state = "walk";
      a.timer = 4 + Math.random() * 4;
    }

    function syncAvatars(users, initial = false) {
      const list = Array.isArray(users) ? users : [];
      const byId = new Map(list.map((u) => [u.userId, u]));

      // Walk avatars whose user is no longer online to the exit; the update
      // loop removes them there.
      for (let i = avatars.length - 1; i >= 0; i--) {
        const a = avatars[i];
        if (!byId.has(a.userId)) {
          if (a.state === "leaving") continue;
          releaseStool(a);
          a.commanded = false;
          a.state = "leaving";
          a.tx = EXIT_X;
          a.ty = EXIT_Y;
          a.desiredFace = null;
          a.timer = 20;
          if (a.id === selectedAvatarId) {
            selectAvatar(null);
          }
        }
      }

      // Add avatars for new users and refresh names for existing ones.
      const present = new Set(
        avatars.filter((a) => a.state !== "leaving").map((a) => a.userId),
      );
      for (const user of list) {
        if (present.has(user.userId)) continue;
        addFlag(user.meta?.country);
        const avatar = createAvatar(user);
        avatars.push(avatar);
        // Pick the goal after the push so the table map sees this avatar too.
        chooseNextGoal(avatar);
        present.add(user.userId);
        // Live arrival: tell listeners (e.g. <won-counter>). The initial
        // presence snapshot is seeded separately and stays silent.
        if (!initial) {
          document.dispatchEvent(
            new CustomEvent("hall-avatar-enter", {
              detail: {
                userId: user.userId,
                name: avatar.name,
                named: displayName(avatar.name) !== "",
                country: user.meta?.country,
                users: present.size,
              },
              bubbles: true,
              composed: true,
            }),
          );
        }
      }
      if (spectateOverlayTable) refreshSpectateOverlay();
      const byAvatarId = new Map(
        avatars.filter((a) => a.state !== "leaving").map((a) => [a.userId, a]),
      );
      for (const [userId, user] of byId) {
        const a = byAvatarId.get(userId);
        if (!a) continue;
        const ruleChanged = a.ruleType !== user.ruleType;
        a.ruleType = user.ruleType;
        const tableChanged = a.tableId !== user.tableId;
        a.tableId = user.tableId;
        // A new or cleared tableId changes the goal right away.
        // A ruleType change also re-picks the goal (for threecushion players).
        if (
          (tableChanged || ruleChanged) &&
          a.state !== "leaving" &&
          !a.commanded
        ) {
          chooseNextGoal(a);
        }
        a.options = user.options;
        a.isSpectator = user.isSpectator;
        const country = user.meta?.country ?? "";
        const city = user.meta?.city ?? "";
        if (a.country !== country || a.city !== city) {
          a.country = country;
          a.city = city;
          if (a.id === selectedAvatarId) updateInspPlace(a);
        }
        const name = user.userName || user.userId || "";
        if (a.name !== name) {
          a.name = name;
          a.tagEl.textContent = displayName(name);
          if (a.id === selectedAvatarId) {
            inspName.textContent = displayName(name);
          }
        }
      }
    }

    // A small ginger cat that wanders the hall and naps a lot.
    const cat = {
      x: WORLD_W / 2,
      y: WALL_BOTTOM - 28,
      tx: WORLD_W / 2,
      ty: WALL_BOTTOM - 28,
      dir: "right",
      speed: 16,
      state: "walk", // "walk" | "idle" | "nap"
      timer: 3,
      animTime: 0,
    };

    function chooseCatGoal() {
      const roll = Math.random();
      // Mostly naps, with short walks in between.
      if (roll < 0.45) {
        cat.state = "nap";
        cat.timer = 6 + Math.random() * 8;
        return;
      }
      if (roll < 0.6) {
        cat.state = "idle";
        cat.timer = 2 + Math.random() * 2.5;
        return;
      }
      const spot = getRandomOpenSpot();
      cat.tx = spot.x;
      cat.ty = spot.y;
      cat.state = "walk";
      cat.timer = 4 + Math.random() * 5;
    }

    function updateCat(dt) {
      cat.timer -= dt;
      if (cat.state === "walk") {
        const dx = cat.tx - cat.x;
        const dy = cat.ty - cat.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 2.5 || cat.timer <= 0) {
          chooseCatGoal();
        } else {
          const stepX = (dx / dist) * cat.speed * dt;
          const stepY = (dy / dist) * cat.speed * dt;
          if (Math.abs(dx) > 0.1) cat.dir = dx > 0 ? "right" : "left";
          if (!isBlocked(cat.x + stepX, cat.y, 3)) cat.x += stepX;
          else cat.timer -= 0.4;
          if (!isBlocked(cat.x, cat.y + stepY, 3)) cat.y += stepY;
          else cat.timer -= 0.4;
          cat.animTime += dt * 8;
        }
      } else {
        cat.animTime += dt * 2.5;
        if (cat.timer <= 0) chooseCatGoal();
      }
    }

    chooseCatGoal();

    // Female assistant at the entrance desk. She bows and says welcome when
    // an avatar enters by the doorway or walks close to the desk.
    const staffBubble = document.createElement("div");
    staffBubble.className = "speech-bubble";
    staffBubble.textContent = "어서오세요!";
    nameLayer.appendChild(staffBubble);

    const staff = {
      name: "유키 (직원)",
      x: receptionDesk.x - 10,
      y: receptionDesk.y + 16,
      bowTimer: 0,
      cooldown: 0,
      status: "입구 인사 대기 중",
      bubbleEl: staffBubble,
    };

    function greet() {
      staff.bowTimer = 2.2;
      staff.cooldown = 4.5;
      staff.status = "인사 중 (어서오세요!)";
    }

    function updateStaff(dt) {
      if (staff.cooldown > 0) staff.cooldown -= dt;
      if (staff.bowTimer > 0) {
        staff.bowTimer -= dt;
        if (staff.bowTimer <= 0) staff.status = "입구 인사 대기 중";
        return;
      }
      if (staff.cooldown <= 0) {
        for (let i = 0; i < avatars.length; i++) {
          const a = avatars[i];
          if (a.state === "leaving") continue;
          // Greet near the desk or near the entrance doorway.
          if (
            Math.hypot(a.x - staff.x, a.y - staff.y) < 34 ||
            Math.hypot(a.x - EXIT_X, a.y - EXIT_Y) < 20
          ) {
            greet();
            break;
          }
        }
      }
    }

    function selectAvatar(avatar) {
      if (!avatar) {
        selectedAvatarId = null;
        lastInspStatus = "";
        inspLink.hidden = true;
        inspStatus.hidden = false;
        inspPlace.hidden = true;
        inspector.classList.remove("visible");
        return;
      }
      selectedAvatarId = avatar.id;
      inspLink.hidden = true;
      inspStatus.hidden = false;
      inspName.textContent = displayName(avatar.name);
      updateInspPlace(avatar);
      const nextStatus =
        (avatar.state === "walk" ? "돌아다니는 중" : avatar.statusText) +
        (avatar.ruleType
          ? " " +
            getEmoji(avatar.origin, avatar.ruleType, "", avatar.options).emoji
          : "");
      lastInspStatus = nextStatus;
      inspStatus.textContent = nextStatus;
      inspector.classList.add("visible");
    }

    // Flag and city of the selected avatar, when presence carries them.
    function updateInspPlace(avatar) {
      const country = avatar.country || "";
      const city = avatar.city || "";
      inspPlace.textContent = "";
      if (!country && !city) {
        inspPlace.hidden = true;
        return;
      }
      if (country) {
        const f = flag(country);
        const flagEl = document.createElement("span");
        flagEl.textContent = f.emoji;
        if (f.title) flagEl.title = f.title;
        inspPlace.appendChild(flagEl);
      }
      if (city) {
        if (country) inspPlace.appendChild(document.createTextNode(" "));
        const cityEl = document.createElement("span");
        cityEl.textContent = city;
        inspPlace.appendChild(cityEl);
      }
      inspPlace.hidden = false;
    }

    // Avatars mirror the presence list owned by <lobby-session>; the
    // component forwards users-change events here and seeds the snapshot.
    host.__sync = syncAvatars;
    host.__seeded = false;
    if (Array.isArray(sessionEl?.users) && sessionEl.users.length > 0) {
      syncAvatars(sessionEl.users, true);
      host.__seeded = true;
    }
    const onInspClose = () => selectAvatar(null);
    inspClose.addEventListener("click", onInspClose);

    // ============================================================
    // 7. UPDATE LOOP
    // ============================================================
    function update(dt) {
      updateCat(dt);
      updateStaff(dt);

      for (let i = 0; i < avatars.length; i++) {
        const a = avatars[i];
        a.timer -= dt;

        if (
          a.state === "walk" ||
          a.state === "to_stool" ||
          a.state === "leaving"
        ) {
          const dx = a.tx - a.x;
          const dy = a.ty - a.y;
          const dist = Math.hypot(dx, dy);

          if (a.state === "leaving" && (dist < 3 || a.timer <= 0)) {
            releaseStool(a);
            avatars.splice(i, 1);
            i--;
            if (a.tagEl && a.tagEl.parentNode) {
              a.tagEl.parentNode.removeChild(a.tagEl);
            }
            if (a.id === selectedAvatarId) {
              selectAvatar(null);
            }
            continue;
          }
          if (dist < 2.5 || a.timer <= 0) {
            if (a.state === "to_stool" && a.targetStool) {
              if (dist < 5) {
                // Sit down and eat noodles!
                a.x = a.targetStool.x;
                a.y = a.targetStool.y;
                a.dir = a.targetStool.face;
                a.state = "eating";
                a.statusText =
                  Math.random() < 0.5 ? "국수 먹는 중" : "라면 후루룩";
                a.timer = 6 + Math.random() * 7;
                // Started eating: tell listeners (e.g. <won-counter>).
                document.dispatchEvent(
                  new CustomEvent("hall-avatar-eat", {
                    detail: {
                      userId: a.userId,
                      name: a.name,
                      named: displayName(a.name) !== "",
                      users: avatars.filter((av) => av.state !== "leaving")
                        .length,
                    },
                    bubbles: true,
                    composed: true,
                  }),
                );
              } else {
                releaseStool(a);
                a.state = "idle";
                a.timer = 1 + Math.random() * 2;
              }
            } else {
              a.state = "idle";
              a.timer = 1.6 + Math.random() * 3.8;
              if (a.desiredFace) a.dir = a.desiredFace;
            }
          } else {
            const stepX = (dx / dist) * a.speed * dt;
            const stepY = (dy / dist) * a.speed * dt;

            // Update facing direction
            if (Math.abs(dx) > Math.abs(dy)) {
              a.dir = dx > 0 ? "right" : "left";
            } else {
              a.dir = dy > 0 ? "down" : "up";
            }

            // Slide collision check separately on X and Y
            const pad = a.state === "to_stool" ? 4 : 6;
            if (a.commanded || a.state === "leaving") {
              // Slide along obstacles on each axis; stop only when both block.
              let moved = false;
              if (!isBlocked(a.x + stepX, a.y, pad)) {
                a.x += stepX;
                moved = true;
              }
              if (!isBlocked(a.x, a.y + stepY, pad)) {
                a.y += stepY;
                moved = true;
              }
              if (moved) {
                a.animTime += dt * 7;
              } else {
                a.timer = 0;
              }
            } else {
              // Slide on each axis. If a table face blocks the Y step, slide
              // along X toward the side of the table the target is on. If a
              // table face blocks the X step, slide along Y toward the
              // target's side. This walks the avatar around the table.
              const stepLen = a.speed * dt;
              const canX = !isBlocked(a.x + stepX, a.y, pad);
              const canY = !isBlocked(a.x, a.y + stepY, pad);
              let moveX = canX ? stepX : 0;
              let moveY = canY ? stepY : 0;
              // A table face blocks Y: slide along X toward the target's side
              // of the table (instead of the direct X step).
              if (!canY) {
                const t = blockingTable(a.x, a.y + stepY, pad);
                if (t) {
                  const dir = a.tx < t.x + t.w / 2 ? -1 : 1;
                  if (!isBlocked(a.x + dir * stepLen, a.y, pad)) {
                    moveX = dir * stepLen;
                  }
                }
              }
              // A table face blocks X: slide along Y toward the target's side
              // of the table (instead of the direct Y step).
              if (!canX) {
                const t = blockingTable(a.x + stepX, a.y, pad);
                if (t) {
                  const dir = a.ty < t.y + t.h / 2 ? -1 : 1;
                  if (!isBlocked(a.x, a.y + dir * stepLen, pad)) {
                    moveY = dir * stepLen;
                  }
                }
              }
              a.x += moveX;
              a.y += moveY;
              if (moveX === 0 && moveY === 0) a.timer -= 0.5;

              a.animTime += dt * 7;
            }
          }
        } else if (a.state === "eating") {
          a.animTime += dt * 4.5;
          if (a.timer <= 0) {
            chooseNextGoal(a);
          }
        } else {
          // Idle pause
          if (a.timer <= 0) {
            chooseNextGoal(a);
          }
        }

        // Keep inspector status synced (only touch DOM when text changes)
        if (a.id === selectedAvatarId) {
          const nextStatus =
            (a.state === "walk" ? "돌아다니는 중" : a.statusText) +
            (a.ruleType
              ? " " + getEmoji(a.origin, a.ruleType, "", a.options).emoji
              : "");
          if (nextStatus !== lastInspStatus) {
            lastInspStatus = nextStatus;
            inspStatus.textContent = nextStatus;
          }
        }
      }
    }

    // ============================================================
    // 8. DRAWING ROUTINES (Pixel-aligned SNES style)
    // ============================================================
    function drawStool(s) {
      const x = Math.round(s.x);
      const y = Math.round(s.y);
      // Ground shadow
      ctx.fillStyle = "rgba(0,0,0,0.34)";
      ctx.fillRect(x - 5, y - 1, 10, 4);
      // Iron/wood stool legs
      ctx.fillStyle = "#2b190f";
      ctx.fillRect(x - 3, y - 4, 2, 5);
      ctx.fillRect(x + 1, y - 4, 2, 5);
      ctx.fillRect(x - 1, y - 2, 2, 3);
      // Round cushioned wooden seat
      ctx.fillStyle = "#6e3428";
      ctx.fillRect(x - 5, y - 7, 10, 4);
      ctx.fillStyle = "#994b3b";
      ctx.fillRect(x - 4, y - 8, 8, 4);
      // Rim highlight
      ctx.fillStyle = "#c2745b";
      ctx.fillRect(x - 3, y - 8, 6, 1);
    }

    function drawNoodleBowl(s, timeSec) {
      const x = Math.round(s.bowlX);
      const y = Math.round(s.bowlY);

      // Bowl shadow
      ctx.fillStyle = "rgba(0,0,0,0.32)";
      ctx.fillRect(x - 3, y + 1, 7, 2);

      // Ceramic bowl (red/white ramen style)
      ctx.fillStyle = "#b83b32";
      ctx.fillRect(x - 4, y - 2, 8, 3);
      ctx.fillStyle = "#8a2720";
      ctx.fillRect(x - 3, y + 1, 6, 1);
      // White rim
      ctx.fillStyle = "#f2ebd9";
      ctx.fillRect(x - 4, y - 3, 8, 1);
      // Broth & golden noodles
      ctx.fillStyle = "#d99d43";
      ctx.fillRect(x - 3, y - 3, 6, 1);
      ctx.fillStyle = "#f0d378";
      ctx.fillRect(x - 2, y - 3, 3, 1);
      // Tiny green scallion speck
      ctx.fillStyle = "#5c9e47";
      ctx.fillRect(x + 1, y - 3, 1, 1);

      // Chopsticks resting diagonally
      ctx.fillStyle = "#e3cca1";
      ctx.fillRect(x + 1, y - 4, 4, 1);
      ctx.fillRect(x + 2, y - 5, 3, 1);

      // Animated rising steam wisps
      const phase = (timeSec * 1.8 + s.steamOffset) % 3;
      const sy1 = Math.round(y - 5 - phase * 2.2);
      const sx1 = x - 1 + Math.round(Math.sin(timeSec * 3 + s.steamOffset));
      const alpha = Math.max(0, 0.55 - phase * 0.18);
      ctx.fillStyle = `rgba(255, 250, 240, ${alpha.toFixed(2)})`;
      ctx.fillRect(sx1, sy1, 1, 2);
      if (phase > 0.8) {
        ctx.fillRect(sx1 + 2, sy1 + 1, 1, 1);
      }
    }

    function drawTable(t) {
      const x = Math.round(t.x);
      const y = Math.round(t.y);
      const w = t.w;
      const h = t.h;

      // Ground shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
      ctx.fillRect(x + 2, y + h - 1, w - 4, 7);

      // Wooden legs (slightly visible underneath)
      ctx.fillStyle = "#2b190f";
      ctx.fillRect(x + 6, y + h - 2, 7, 6);
      ctx.fillRect(x + w - 13, y + h - 2, 7, 6);

      // Outer mahogany wooden rail
      ctx.fillStyle = "#4d2c1b";
      ctx.fillRect(x, y, w, h);
      // Top highlight bevel
      ctx.fillStyle = "#7a492e";
      ctx.fillRect(x + 1, y + 1, w - 2, 3);
      ctx.fillStyle = "#663c24";
      ctx.fillRect(x + 1, y + 1, 3, h - 2);
      // Bottom dark apron
      ctx.fillStyle = "#331c10";
      ctx.fillRect(x, y + h - 4, w, 4);

      // Felt interior
      const fx = x + 6;
      const fy = y + 6;
      const fw = w - 12;
      const fh = h - 12;
      ctx.fillStyle = t.felt;
      ctx.fillRect(fx, fy, fw, fh);
      // Cushion inner shadow
      ctx.fillStyle = t.feltDark;
      ctx.fillRect(fx, fy, fw, 2);
      ctx.fillRect(fx, fy, 2, fh);

      // Headstring line (subtle)
      ctx.fillStyle = "rgba(255,255,255,0.14)";
      ctx.fillRect(fx + 14, fy + 2, 1, fh - 4);

      // Brass corner plates + pockets (only on pool tables, omitted on Korean sagu carom tables)
      if (!t.sagu) {
        const pockets = [
          [fx - 2, fy - 2],
          [fx + fw / 2 - 2, fy - 3],
          [fx + fw - 3, fy - 2],
          [fx - 2, fy + fh - 3],
          [fx + fw / 2 - 2, fy + fh - 2],
          [fx + fw - 3, fy + fh - 3],
        ];
        pockets.forEach(([px, py]) => {
          ctx.fillStyle = "#1b452d"; // dark green rim
          ctx.fillRect(px - 1, py - 1, 7, 7);
          ctx.fillStyle = "#120c09"; // pocket hole
          ctx.fillRect(px, py, 5, 5);
        });
      }

      // Tiny billiard balls on felt
      for (let i = 0; i < t.balls.length; i++) {
        const b = t.balls[i];
        const bx = Math.round(t.innerX + b.rx);
        const by = Math.round(t.innerY + b.ry);
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.fillRect(bx, by + 1, 3, 2);
        ctx.fillStyle = b.c;
        ctx.fillRect(bx, by, 3, 2);
        ctx.fillStyle = "rgba(255,255,255,0.5)";
        ctx.fillRect(bx, by, 1, 1);
      }

      // Active (spectatable) tables get a CSS .table-light overlay instead
      // of a canvas glow; see updateTableLights().
    }

    function drawReceptionDesk(d) {
      const x = Math.round(d.x);
      const y = Math.round(d.y);
      // Subtle floor shadow along the open left side
      ctx.fillStyle = "rgba(0, 0, 0, 0.34)";
      ctx.fillRect(x - 3, y + 2, 3, d.h - 2);
      // Dark wood counter body (matches other counters)
      ctx.fillStyle = "#382114";
      ctx.fillRect(x, y, d.w, d.h);
      // Wooden countertop
      ctx.fillStyle = "#91633e";
      ctx.fillRect(x, y, d.w, 10);
      // Top highlight bevel
      ctx.fillStyle = "#b38156";
      ctx.fillRect(x + 1, y + 1, d.w - 2, 2);
      ctx.fillStyle = "#6b472b";
      ctx.fillRect(x, y + 9, d.w, 1);
      // Front vertical trim panels
      ctx.fillStyle = "#4e3221";
      for (let px = x + 4; px < x + d.w - 4; px += 18) {
        ctx.fillRect(px, y + 12, 14, d.h - 14);
      }
      // Bottom baseboard
      ctx.fillStyle = "#26150c";
      ctx.fillRect(x, y + d.h - 2, d.w, 2);
      // Cash register
      ctx.fillStyle = "#2b2528";
      ctx.fillRect(x + 6, y + 2, 11, 6);
      ctx.fillStyle = "#8ab4c9";
      ctx.fillRect(x + 8, y + 3, 7, 2);
      // Card payment terminal
      ctx.fillStyle = "#1c2024";
      ctx.fillRect(x + 23, y + 3, 5, 5);
      ctx.fillStyle = "#5cb85c";
      ctx.fillRect(x + 24, y + 4, 3, 2);
      // Small receipt tray / ledger
      ctx.fillStyle = "#42678a";
      ctx.fillRect(x + d.w - 15, y + 3, 10, 5);
      ctx.fillStyle = "#e8dfc8";
      ctx.fillRect(x + d.w - 14, y + 4, 8, 3);
    }

    // Club shop sign on the top-left wall. Only pages that set `.club` (kmap)
    // show it; snes.html leaves it unset. Text is thresholded to 1-bit pixels
    // so the low-res Korean glyphs read as a painted wooden sign, not neon.
    const signCache = { name: "", canvas: null, w: 0, h: 0 };
    function drawShopSign(name) {
      const font =
        "bold 10px 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
      if (signCache.name !== name) {
        ctx.font = font;
        const tw = Math.ceil(ctx.measureText(name).width) + 4;
        const th = 13;
        const c = document.createElement("canvas");
        c.width = tw;
        c.height = th;
        const t = c.getContext("2d");
        t.font = font;
        t.textBaseline = "middle";
        t.fillStyle = "#bfb28f";
        t.fillText(name, 2, th / 2 + 1);
        const img = t.getImageData(0, 0, tw, th);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] > 100) {
            d[i] = 191;
            d[i + 1] = 178;
            d[i + 2] = 143;
            d[i + 3] = 255;
          } else {
            d[i + 3] = 0;
          }
        }
        t.putImageData(img, 0, 0);
        signCache.name = name;
        signCache.canvas = c;
        signCache.w = tw;
        signCache.h = th;
      }
      const w = signCache.w + 8;
      const h = signCache.h + 6;
      const x = 17;
      const y = 11;
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
      ctx.fillRect(x + 2, y + 2, w, h);
      ctx.fillStyle = "#2a1c13";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#8a6240";
      ctx.fillRect(x, y, w, 1);
      ctx.fillRect(x, y + h - 1, w, 1);
      ctx.fillRect(x, y, 1, h);
      ctx.fillRect(x + w - 1, y, 1, h);
      ctx.fillStyle = "#4e3221";
      ctx.fillRect(x + 1, y + 1, w - 2, 1);
      ctx.drawImage(signCache.canvas, x + 4, y + 3);
    }

    function drawCat(timeSec) {
      const px = Math.round(cat.x);
      const py = Math.round(cat.y);
      const facingRight = cat.dir === "right";
      const walking = cat.state === "walk";
      const napping = cat.state === "nap";
      const tailWag = Math.round(Math.sin(timeSec * 5) * 1);

      // Shadow
      ctx.fillStyle = "rgba(0,0,0,0.32)";
      ctx.fillRect(px - 5, py - 1, 10, 2);

      if (napping) {
        // Curled-up sleeping loaf
        ctx.fillStyle = "#d98236";
        ctx.fillRect(px - 4, py - 4, 8, 4);
        ctx.fillStyle = "#a85a1e";
        ctx.fillRect(px - 3, py - 4, 2, 1);
        ctx.fillRect(px + 1, py - 4, 2, 1);
        ctx.fillStyle = "#f4e1c1";
        ctx.fillRect(px - 1, py - 2, 3, 1);
        // Ears
        ctx.fillStyle = "#d98236";
        ctx.fillRect(px + (facingRight ? 2 : -4), py - 5, 1, 1);
        ctx.fillRect(px + (facingRight ? 4 : -2), py - 5, 1, 1);
        // Tiny rising Zzz
        const zPhase = Math.floor(timeSec * 1.5) % 3;
        ctx.fillStyle = "rgba(255,255,255,0.7)";
        ctx.fillRect(px + 3, py - 8 - zPhase * 2, 2, 1);
        ctx.fillRect(px + 5, py - 9 - zPhase * 2, 1, 1);
      } else {
        // Tail
        ctx.fillStyle = "#c46e27";
        const tx = facingRight ? px - 5 : px + 4;
        ctx.fillRect(tx, py - 4 + tailWag, 1, 3);
        ctx.fillRect(tx + (facingRight ? -1 : 1), py - 5 + tailWag, 1, 2);

        // Tiny paws
        const step = walking && Math.floor(cat.animTime) % 2 === 1 ? 1 : 0;
        ctx.fillStyle = "#f4e1c1";
        ctx.fillRect(px - 3, py - 2 + step, 1, 2);
        ctx.fillRect(px + 2, py - 2 - step, 1, 2);

        // Body
        ctx.fillStyle = "#d98236";
        ctx.fillRect(px - 4, py - 5, 8, 3);
        // Tabby stripes
        ctx.fillStyle = "#a85a1e";
        ctx.fillRect(px - 2, py - 5, 1, 2);
        ctx.fillRect(px + 1, py - 5, 1, 2);

        // Head
        const hx = facingRight ? px + 1 : px - 5;
        ctx.fillStyle = "#d98236";
        ctx.fillRect(hx, py - 7, 4, 3);
        // Ears
        ctx.fillRect(hx, py - 8, 1, 1);
        ctx.fillRect(hx + 3, py - 8, 1, 1);
        // Eye
        ctx.fillStyle = "#1c1614";
        ctx.fillRect(facingRight ? hx + 3 : hx, py - 6, 1, 1);
      }
    }

    function drawStaff() {
      const x = Math.round(staff.x);
      const y = Math.round(staff.y);
      const bowDrop = staff.bowTimer > 0 ? 3 : 0;

      // Shadow
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(x - 4, y, 8, 3);

      // Legs (slimmer, slightly closer together)
      ctx.fillStyle = "#f2cfb3";
      ctx.fillRect(x - 2, y - 3, 1, 2);
      ctx.fillRect(x + 1, y - 3, 1, 2);
      // Shoes
      ctx.fillStyle = "#3a232b";
      ctx.fillRect(x - 2, y - 1, 2, 1);
      ctx.fillRect(x + 1, y - 1, 2, 1);

      // Flared skirt
      ctx.fillStyle = "#7a2c40";
      ctx.fillRect(x - 4, y - 5 + bowDrop, 8, 3);
      ctx.fillStyle = "#91364d";
      ctx.fillRect(x - 3, y - 6 + bowDrop, 6, 1);

      // Fitted blouse + white apron
      ctx.fillStyle = "#b8546a";
      ctx.fillRect(x - 3, y - 10 + bowDrop, 6, 4);
      ctx.fillStyle = "#fff6f0";
      ctx.fillRect(x - 2, y - 9 + bowDrop, 4, 3);
      // Tiny pink neck ribbon
      ctx.fillStyle = "#f29cb0";
      ctx.fillRect(x - 1, y - 10 + bowDrop, 2, 1);

      // Head (dips forward while bowing)
      ctx.fillStyle = "#f5d8c1";
      ctx.fillRect(x - 3, y - 15 + bowDrop, 6, 5);
      // Subtle blush
      ctx.fillStyle = "#f0a6ab";
      ctx.fillRect(x - 2, y - 12 + bowDrop, 1, 1);
      ctx.fillRect(x + 1, y - 12 + bowDrop, 1, 1);

      // Longer dark hair flowing past shoulders
      ctx.fillStyle = "#2b1d1b";
      ctx.fillRect(x - 4, y - 16 + bowDrop, 8, 3);
      ctx.fillRect(x - 4, y - 13 + bowDrop, 1, 6);
      ctx.fillRect(x + 3, y - 13 + bowDrop, 1, 6);
      ctx.fillRect(x - 3, y - 15 + bowDrop, 1, 2);
      // Side hair ribbon
      ctx.fillStyle = "#f28da3";
      ctx.fillRect(x + 2, y - 16 + bowDrop, 2, 2);
    }

    function drawAvatar(a, timeSec) {
      const px = Math.round(a.x);
      const py = Math.round(a.y);
      const walking = a.state === "walk" || a.state === "to_stool";
      const eating = a.state === "eating";
      const frame = walking ? Math.floor(a.animTime) % 2 : 0;
      const bob = walking && frame === 1 ? -1 : 0;
      // Subtle head-bob when slurping noodles
      const eatBob = eating && Math.sin(a.animTime * 2) > 0.25 ? 1 : 0;

      // Ground shadow (smaller when seated on stool)
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.fillRect(px - 4, py - 1, 8, eating ? 2 : 3);

      // Feet / Legs (tucked if seated)
      ctx.fillStyle = a.pants;
      if (eating) {
        ctx.fillRect(px - 3, py - 3, 6, 2);
      } else if (walking && frame === 1) {
        ctx.fillRect(px - 3, py - 3, 2, 3);
        ctx.fillRect(px + 1, py - 2, 2, 2);
      } else {
        ctx.fillRect(px - 3, py - 2, 2, 2);
        ctx.fillRect(px + 1, py - 2, 2, 2);
      }

      const seatOffset = eating ? -2 : 0;

      // Torso / Shirt
      ctx.fillStyle = a.shirt;
      ctx.fillRect(px - 4, py - 8 + bob + seatOffset, 8, 6);
      // Subtle outline/arms
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(px - 4, py - 3 + bob + seatOffset, 8, 1);
      ctx.fillRect(px - 4, py - 8 + bob + seatOffset, 1, 5);
      ctx.fillRect(px + 3, py - 8 + bob + seatOffset, 1, 5);

      // Head
      ctx.fillStyle = a.skin;
      ctx.fillRect(px - 4, py - 14 + bob + seatOffset + eatBob, 8, 6);

      // Hair (Zelda-style top-down silhouette)
      ctx.fillStyle = a.hair;
      const hy = py - 15 + bob + seatOffset + eatBob;
      if (a.dir === "up") {
        ctx.fillRect(px - 4, hy, 8, 6);
      } else if (a.dir === "down") {
        ctx.fillRect(px - 4, hy, 8, 3);
        ctx.fillRect(px - 4, hy + 3, 1, 2);
        ctx.fillRect(px + 3, hy + 3, 1, 2);
        // Eyes
        ctx.fillStyle = "#1c1614";
        ctx.fillRect(px - 2, hy + 4, 1, 2);
        ctx.fillRect(px + 1, hy + 4, 1, 2);
      } else if (a.dir === "left") {
        ctx.fillRect(px - 4, hy, 8, 3);
        ctx.fillRect(px + 1, hy + 3, 3, 4);
        ctx.fillStyle = "#1c1614";
        ctx.fillRect(px - 3, hy + 4, 1, 2);
      } else {
        ctx.fillRect(px - 4, hy, 8, 3);
        ctx.fillRect(px - 4, hy + 3, 3, 4);
        ctx.fillStyle = "#1c1614";
        ctx.fillRect(px + 2, hy + 4, 1, 2);
      }

      // Selection reticle + floating pixel name badge
      const isSelected = a.id === selectedAvatarId;
      if (isSelected) {
        const arrowBob = Math.round(Math.sin(timeSec * 6) * 1.5);
        const ay = py - 21 + seatOffset + arrowBob;
        ctx.fillStyle = "#18100c";
        ctx.fillRect(px - 3, ay - 2, 6, 4);
        ctx.fillStyle = "#f2c94c";
        ctx.fillRect(px - 2, ay - 2, 4, 2);
        ctx.fillRect(px - 1, ay, 2, 1);
        ctx.fillRect(px, ay + 1, 1, 1);
      }
    }

    // Reusable draw list to avoid per-frame array allocations
    const drawList = [];

    function updateNameTags(timeSec) {
      for (let i = 0; i < avatars.length; i++) {
        const a = avatars[i];
        const isSelected = a.id === selectedAvatarId;
        const seatOffset = a.state === "eating" ? -2 : 0;
        const tagWorldY = isSelected
          ? a.y - 24 + seatOffset + Math.sin(timeSec * 6) * 1.5
          : a.y - 18 + seatOffset;

        const sx = (a.x / WORLD_W) * currentCssW;
        const sy = (tagWorldY / WORLD_H) * currentCssH;
        const isMe = Boolean(sessionEl?.myId && a.userId === sessionEl.myId);
        a.tagEl.style.display = a.tagEl.textContent ? "block" : "none";
        a.tagEl.className = isMe
          ? isSelected
            ? "npc-tag me selected"
            : "npc-tag me"
          : isSelected
            ? "npc-tag selected"
            : "npc-tag";
        a.tagEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      }

      // Speech bubble above the staff assistant while she greets.
      if (staff.bowTimer > 0) {
        const sx = (staff.x / WORLD_W) * currentCssW;
        const sy = ((staff.y - 20) / WORLD_H) * currentCssH;
        staff.bubbleEl.style.display = "block";
        staff.bubbleEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      } else {
        staff.bubbleEl.style.display = "none";
      }
    }

    function render(timeSec) {
      // 1. Baked wooden floor, walls & side counters
      ctx.drawImage(bgCanvas, 0, 0);
      if (host.club) drawShopSign(host.club);

      // 2. Collect stools, noodle bowls, tables, desk & avatars for Y-sorting
      drawList.length = 0;
      for (let i = 0; i < stools.length; i++) {
        const s = stools[i];
        drawList.push({ sortY: s.y - 1, type: "stool", obj: s });
        drawList.push({ sortY: s.bowlY + 220, type: "bowl", obj: s });
      }
      for (let i = 0; i < tables.length; i++) {
        const t = tables[i];
        drawList.push({ sortY: t.y + t.h - 2, type: "table", obj: t });
      }
      drawList.push({
        sortY: receptionDesk.y + receptionDesk.h,
        type: "desk",
        obj: receptionDesk,
      });
      for (let i = 0; i < avatars.length; i++) {
        const a = avatars[i];
        drawList.push({ sortY: a.y, type: "avatar", obj: a });
      }
      drawList.push({ sortY: cat.y, type: "cat", obj: cat });
      drawList.push({ sortY: staff.y, type: "staff", obj: staff });
      drawList.sort((a, b) => a.sortY - b.sortY);

      for (let i = 0; i < drawList.length; i++) {
        const item = drawList[i];
        if (item.type === "stool") {
          drawStool(item.obj);
        } else if (item.type === "bowl") {
          drawNoodleBowl(item.obj, timeSec);
        } else if (item.type === "table") {
          drawTable(item.obj);
        } else if (item.type === "desk") {
          drawReceptionDesk(item.obj);
        } else if (item.type === "cat") {
          drawCat(timeSec);
        } else if (item.type === "staff") {
          drawStaff();
        } else {
          drawAvatar(item.obj, timeSec);
        }
      }

      // 3. Single blit of pre-baked overhead pendant light pools
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.drawImage(lightCanvas, 0, 0);
      ctx.restore();

      // 4. Sync crisp HTML name tags over the canvas
      updateNameTags(timeSec);
      // 5. Position the .table-light overlay on each active (spectatable) table
      updateTableLights();
    }

    // One .table-light element for each table with a spectate target.
    const tableLights = new Map();
    function updateTableLights() {
      for (let i = 0; i < tables.length; i++) {
        const t = tables[i];
        const active = !!spectateTargetAt(t);
        let el = tableLights.get(t.id);
        if (active && !el) {
          el = document.createElement("div");
          el.className = "table-light";
          lightLayer.appendChild(el);
          tableLights.set(t.id, el);
        }
        if (!active) {
          if (el) {
            el.remove();
            tableLights.delete(t.id);
          }
          continue;
        }
        // Match the table rectangle so the glow is clipped to the table.
        // Raise the bottom edge by 2px so the light stops above the dark apron.
        const width = (t.w * currentCssW) / WORLD_W;
        const height = ((t.h - 2) * currentCssW) / WORLD_W;
        el.style.left = `${(((t.x + t.w / 2) / WORLD_W) * 100).toFixed(2)}%`;
        el.style.top = `${(((t.y + (t.h - 2) / 2) / WORLD_H) * 100).toFixed(2)}%`;
        el.style.width = `${width.toFixed(1)}px`;
        el.style.height = `${height.toFixed(1)}px`;
      }
    }

    // ============================================================
    // 9. RESPONSIVE CANVAS SCALING & POINTER INTERACTION
    // ============================================================
    const viewportEl = root.getElementById("viewport");
    let currentCssW = WORLD_W;
    let currentCssH = WORLD_H;

    // Inside a shadow root, document.fullscreenElement is the host, so check
    // the shadow root too. The viewport is the fullscreen element so the name,
    // flag and dialog overlays stay on screen with the canvas.
    function isCanvasFullscreen() {
      return (
        document.fullscreenElement === viewportEl ||
        root.fullscreenElement === viewportEl
      );
    }

    // The area of the canvas that holds the picture. In fullscreen the canvas
    // box is the whole screen and object-fit: contain centres the 480x300
    // picture between black bars.
    function canvasContentRect() {
      const rect = canvas.getBoundingClientRect();
      if (!isCanvasFullscreen()) return rect;
      const scale = Math.min(rect.width / WORLD_W, rect.height / WORLD_H);
      const width = WORLD_W * scale;
      const height = WORLD_H * scale;
      return {
        left: rect.left + (rect.width - width) / 2,
        top: rect.top + (rect.height - height) / 2,
        width,
        height,
      };
    }

    function resizeCanvas() {
      if (isCanvasFullscreen()) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        // The canvas box fills the screen and object-fit: contain centres the
        // picture; the overlay layers match the picture area.
        const scale = Math.min(vw / WORLD_W, vh / WORLD_H);
        const cssW = Math.floor(WORLD_W * scale);
        const cssH = Math.floor(WORLD_H * scale);
        currentCssW = cssW;
        currentCssH = cssH;
        canvas.width = WORLD_W;
        canvas.height = WORLD_H;
        canvas.style.width = `${vw}px`;
        canvas.style.height = `${vh}px`;
        nameLayer.style.width = `${cssW}px`;
        nameLayer.style.height = `${cssH}px`;
        lightLayer.style.width = `${cssW}px`;
        lightLayer.style.height = `${cssH}px`;
        flagsLayer.style.width = `${cssW}px`;
        flagsLayer.style.height = `${cssH}px`;
        ctx.imageSmoothingEnabled = false;
        if (spectateOverlayTable) positionSpectateOverlay(spectateOverlayTable);
        return;
      }
      const vw =
        viewportEl.clientWidth || host.clientWidth || window.innerWidth;
      let vh;
      if (host.hasAttribute("fill")) {
        // The page gives the host a fixed height; fit the canvas inside
        // that box.
        vh = viewportEl.clientHeight || host.clientHeight;
      } else {
        // No fixed height: the panel shrinks to the canvas, so measure the
        // room left in the window below the panel's top edge instead of
        // the panel's height.
        const top = host.getBoundingClientRect().top;
        const paddingBottom =
          parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
        vh = Math.max(0, window.innerHeight - top - paddingBottom);
      }
      // Scale to fit available panel space while preserving original aspect ratio
      const scale = Math.min(vw / WORLD_W, vh / WORLD_H);
      const cssW = Math.floor(WORLD_W * scale);
      const cssH = Math.floor(WORLD_H * scale);
      currentCssW = cssW;
      currentCssH = cssH;
      canvas.width = WORLD_W;
      canvas.height = WORLD_H;
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      nameLayer.style.width = `${cssW}px`;
      nameLayer.style.height = `${cssH}px`;
      lightLayer.style.width = `${cssW}px`;
      lightLayer.style.height = `${cssH}px`;
      flagsLayer.style.width = `${cssW}px`;
      flagsLayer.style.height = `${cssH}px`;
      ctx.imageSmoothingEnabled = false;
      if (spectateOverlayTable) positionSpectateOverlay(spectateOverlayTable);
    }

    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(host);
    window.addEventListener("resize", resizeCanvas);
    document.addEventListener("fullscreenchange", resizeCanvas);
    root.addEventListener("fullscreenchange", resizeCanvas);
    resizeCanvas();

    function handlePointer(clientX, clientY) {
      const rect = canvasContentRect();
      const wx = ((clientX - rect.left) / rect.width) * WORLD_W;
      const wy = ((clientY - rect.top) / rect.height) * WORLD_H;

      let best = null;
      let bestDist = 14; // generous touch radius in world pixels

      for (let i = 0; i < avatars.length; i++) {
        const a = avatars[i];
        // Target center of avatar body/head
        const dx = wx - a.x;
        const dy = wy - (a.y - 7);
        const d = Math.hypot(dx, dy);
        if (d < bestDist) {
          bestDist = d;
          best = a;
        }
      }
      if (best) {
        selectAvatar(best);
        return;
      }
      // Clicking the cat gives it a treat.
      if (Math.hypot(wx - cat.x, wy - (cat.y - 4)) < 10) {
        document.dispatchEvent(
          new CustomEvent("hall-cat-feed", { bubbles: true, composed: true }),
        );
        return;
      }
      // Clicking the staff assistant makes her greet again.
      if (Math.hypot(wx - staff.x, wy - (staff.y - 8)) < 12) {
        if (staff.cooldown <= 0) greet();
        return;
      }
      // Clicking the entrance desk opens the SNES billiards hall page.
      if (
        wx >= receptionDesk.x &&
        wx <= receptionDesk.x + receptionDesk.w &&
        wy >= receptionDesk.y &&
        wy <= receptionDesk.y + receptionDesk.h
      ) {
        const onSnesPage =
          window.location.pathname.endsWith("/snes.html") ||
          window.location.pathname.endsWith("/map/snes");
        if (!onSnesPage) {
          window.location.href = "/map/snes";
        }
        return;
      }
      // Clicking a table with players starts spectating, same as the lobby's
      // spectate button. A table with no live game shows the lobby prompt.
      // Otherwise the click walks the avatar.
      const table = tables.find(
        (t) => wx >= t.x && wx <= t.x + t.w && wy >= t.y && wy <= t.y + t.h,
      );
      if (table) {
        const targets = spectateTargetsAt(table);
        if (targets.length === 1) {
          hideSpectateOverlay();
          dispatchSpectate(targets[0]);
          return;
        }
        if (targets.length > 1) {
          // Several games hash to this table: let the user pick one.
          selectAvatar(null);
          showSpectateOverlay(table);
          return;
        }
        hideSpectateOverlay();
        selectAvatar(null);
        selectedAvatarId = null;
        inspName.textContent = "로비";
        inspStatus.hidden = true;
        inspLink.hidden = false;
        inspector.classList.add("visible");
        return;
      }
      hideSpectateOverlay();
      selectAvatar(null);
      commandCurrentAvatar(wx, wy);
    }

    function dispatchSpectate(target) {
      sessionEl.dispatchEvent(
        new CustomEvent("spectate", {
          detail: target,
          bubbles: true,
          composed: true,
        }),
      );
    }

    // Spectatable games at this table, matched by the same table assignment
    // used by chooseNextGoal. Each game needs more than one user, like the
    // lobby list's spectate button, and a non-spectator player to target.
    function spectateTargetsAt(table) {
      const myId = sessionEl?.myId;
      const currentTableId = sessionEl?.state?.currentMatch?.tableId;
      const assigned = gameTableMap();
      const byTable = new Map();
      for (const a of avatars) {
        if (!a.tableId || a.state === "leaving" || a.tableId === currentTableId)
          continue;
        const t = assigned.get(String(a.tableId));
        if (!t || t.id !== table.id) continue;
        if (!byTable.has(a.tableId)) byTable.set(a.tableId, []);
        byTable.get(a.tableId).push(a);
      }
      const targets = [];
      for (const [tableId, list] of byTable) {
        if (list.length <= 1) continue;
        const player = list.find((a) => !a.isSpectator && a.userId !== myId);
        if (!player) continue;
        const names = list
          .filter((a) => !a.isSpectator && a.userId !== myId)
          .map((a) => displayName(a.name) || a.userId || "?");
        targets.push({
          tableId,
          ruleType: player.ruleType,
          options: player.options,
          names,
        });
      }
      return targets;
    }

    function spectateTargetAt(table) {
      return spectateTargetsAt(table)[0] || null;
    }

    function showSpectateOverlay(table) {
      spectateOverlayTable = table;
      refreshSpectateOverlay();
    }

    function hideSpectateOverlay() {
      spectateOverlayTable = null;
      spectateOverlay.classList.remove("visible");
      spectateChoices.replaceChildren();
    }

    function positionSpectateOverlay(table) {
      const rect = canvas.getBoundingClientRect();
      const vrect = viewportEl.getBoundingClientRect();
      const left =
        rect.left -
        vrect.left +
        ((table.x + table.w / 2) / WORLD_W) * rect.width;
      const top =
        rect.top -
        vrect.top +
        ((table.y + table.h / 2) / WORLD_H) * rect.height;
      spectateOverlay.style.left = `${Math.round(left)}px`;
      spectateOverlay.style.top = `${Math.round(top)}px`;
    }

    function refreshSpectateOverlay() {
      const table = spectateOverlayTable;
      if (!table) return;
      const targets = spectateTargetsAt(table);
      if (targets.length === 0) {
        hideSpectateOverlay();
        return;
      }
      spectateChoices.replaceChildren();
      for (const target of targets) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "spectate-choice";
        btn.textContent = target.names.join(" vs ") || target.tableId;
        btn.addEventListener("click", () => {
          hideSpectateOverlay();
          dispatchSpectate(target);
        });
        spectateChoices.appendChild(btn);
      }
      positionSpectateOverlay(table);
      spectateOverlay.classList.add("visible");
    }

    // Walk the current user's avatar to a clicked canvas point. It slides
    // along obstacles and stops when both axes are blocked or at the point,
    // then resumes roaming after a pause.
    function commandCurrentAvatar(wx, wy) {
      const myId = sessionEl?.myId;
      const avatar = avatars.find((a) => a.userId === myId);
      if (!avatar) return;
      releaseStool(avatar);
      avatar.commanded = true;
      avatar.tx = Math.min(WALL_RIGHT - 8, Math.max(WALL_LEFT + 8, wx));
      avatar.ty = Math.min(WALL_BOTTOM - 6, Math.max(WALL_TOP + 8, wy));
      avatar.desiredFace = null;
      avatar.state = "walk";
      avatar.timer = 60;
    }

    const onPointerDown = (e) => {
      e.preventDefault();
      handlePointer(e.clientX, e.clientY);
    };
    canvas.addEventListener("pointerdown", onPointerDown);

    // Double-click the canvas to fill the screen with the hall, and
    // double-click again to leave. Esc also leaves fullscreen; the
    // fullscreenchange listener resizes back.
    function exitHallFullscreen() {
      const exit = root.exitFullscreen
        ? root.exitFullscreen()
        : document.exitFullscreen();
      Promise.resolve(exit).catch(() => {});
    }

    const onDblClick = () => {
      if (isCanvasFullscreen()) {
        exitHallFullscreen();
        return;
      }
      viewportEl.requestFullscreen().catch(() => {});
    };
    canvas.addEventListener("dblclick", onDblClick);

    const onKeyDown = (e) => {
      if (e.key === "Escape" && isCanvasFullscreen()) exitHallFullscreen();
    };
    document.addEventListener("keydown", onKeyDown);

    const onSpectateClose = () => hideSpectateOverlay();
    spectateClose.addEventListener("click", onSpectateClose);

    // ============================================================
    // 10. MAIN LOOP
    // ============================================================
    let lastTime = 0;
    let raf = 0;
    let stopped = false;
    function loop(now) {
      if (stopped) return;
      const dt = Math.min((now - lastTime) / 1000 || 0.016, 0.05);
      lastTime = now;
      update(dt);
      render(now / 1000);
      raf = requestAnimationFrame(loop);
    }

    lastTime = performance.now();
    raf = requestAnimationFrame(loop);

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", resizeCanvas);
      document.removeEventListener("fullscreenchange", resizeCanvas);
      root.removeEventListener("fullscreenchange", resizeCanvas);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("dblclick", onDblClick);
      document.removeEventListener("keydown", onKeyDown);
      inspClose.removeEventListener("click", onInspClose);
      spectateClose.removeEventListener("click", onSpectateClose);
      staffBubble.remove();
      hideSpectateOverlay();
    };
  }
}

customElements.define("snes-hall", SnesHall);
