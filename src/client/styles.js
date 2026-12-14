import { css } from "lit"

// One breakpoint for every narrow-screen layout in the lobby. CSS media
// queries cannot read custom properties, so the value lives here as a JS
// constant. The query is a css`` result because lit's css tag only accepts
// other css`` values (or unsafeCSS) as interpolation.
const NARROW_BREAKPOINT = 670
const NARROW_MEDIA = css`(max-width: ${NARROW_BREAKPOINT}px)`

// CSS custom property tokens — defined on :host of lobby-app (root),
// inherited by all child shadow roots since custom props pierce shadow DOM.
export const THEME_VARS = css`
  :host,
  :host([theme="light"]) {
    --bg: #f5f5f5;
    --surface: #ffffff;
    --border: #dddddd;
    --border-light: #f0f0f0;
    --text: #212121;
    --text-muted: #757575;
    --text-dim: #555555;
    --text-faint: #bbbbbb;
    --btn-bg: #ffffff;
    --btn-border: #cccccc;
    --btn-hover: #f0f0f0;
    --btn-active: #e0e0e0;
    /* Solid-action ramps: fill, hover (one step toward the edge) and edge
           (the border and the 1 px base). Each ramp stays in the same tonal
           family, so blue, green, red, purple and grey read as siblings
           rather than as five swatches borrowed from different frameworks. */
    --btn-primary: #1a63d1;
    --btn-primary-hover: #1554b3;
    --btn-primary-edge: #0e3f86;
    --btn-success: #1e7a45;
    --btn-success-hover: #176137;
    --btn-success-edge: #104a2a;
    --btn-danger: #b03c46;
    --btn-danger-hover: #932f38;
    --btn-danger-edge: #6f2229;
    --btn-muted: #69717a;
    --btn-muted-hover: #575e66;
    --btn-muted-edge: #414850;
    --btn-watch: #6b4cc0;
    --btn-watch-hover: #5a3ca6;
    --btn-watch-edge: #452c7f;
    --table-head: #f5f5f5;
    --banner-warn-bg: #fff3cd;
    --banner-warn-border: #ffc107;
    --banner-warn-text: #595959;
    --banner-decline-bg: #f8d7da;
    --banner-decline-border: #f5c6cb;
    --banner-decline-text: #721c24;
    --modal-bg: #ffffff;
    --modal-cancel: #f8f9fa;
    --link: #0055cc;
    --btn-replay-bg: #4a90d9;
    --btn-replay-border: rgba(255, 255, 255, 0.1);
  }
  :host([theme="dark"]) {
    --bg: #1a1a1a;
    --surface: #2a2a2a;
    --border: #444444;
    --border-light: #333333;
    --text: #e0e0e0;
    --text-muted: #aaaaaa;
    --text-dim: #aaaaaa;
    --text-faint: #555555;
    --btn-bg: #3a3a3a;
    --btn-border: #555555;
    --btn-hover: #444444;
    --btn-active: #505050;
    /* Same ramps lifted a step: on a dark page the fills can sit lighter
           without losing the white text, while the edges stay dark enough to
           draw the key's outline against #2a2a2a. */
    --btn-primary: #2f6fd6;
    --btn-primary-hover: #2a61bc;
    --btn-primary-edge: #1b417c;
    --btn-success: #23824c;
    --btn-success-hover: #1e7041;
    --btn-success-edge: #14502f;
    --btn-danger: #bd424c;
    --btn-danger-hover: #a5363f;
    --btn-danger-edge: #7a262e;
    --btn-muted: #70787f;
    --btn-muted-hover: #646c73;
    --btn-muted-edge: #4a5158;
    --btn-watch: #7a5ad2;
    --btn-watch-hover: #6949ba;
    --btn-watch-edge: #4c3487;
    --table-head: #333333;
    --banner-warn-bg: #3a2e00;
    --banner-warn-border: #ffc107;
    --banner-warn-text: #cccccc;
    --banner-decline-bg: #3a0a0e;
    --banner-decline-border: #7a3a3e;
    --banner-decline-text: #f5c6cb;
    --modal-bg: #2a2a2a;
    --modal-cancel: #3a3a3a;
    --link: #6ba3f5;
    --btn-replay-bg: #3a3a3a;
    --btn-replay-border: rgba(255, 255, 255, 0.2);
  }
`

export const FONT_STYLES = css`
  :host {
    font-family: "Exo", "Exo Fallback", sans-serif;
    font-weight: 200;
  }
`

export const SHARED_STYLES = css`
  :host {
    font-family: "Exo", "Exo Fallback", sans-serif;
    font-weight: 200;
  }
  button {
    cursor: pointer;
    padding: 0.15rem 0.2rem;
    border: 1px solid var(--btn-border);
    border-radius: 4px;
    background: var(--btn-bg);
    color: var(--text);
    font: inherit;
    font-size: 0.75rem;
    transition:
      background-color 0.2s,
      opacity 0.2s;
    min-width: 24px;
    min-height: 24px;
  }
  button:hover {
    background-color: var(--btn-hover);
  }
  button:active {
    background-color: var(--btn-active);
  }
  button:focus-visible {
    outline: 2px solid #007bff;
    outline-offset: 2px;
  }
  /* A challenge is blocked while one is already pending; dimming the button
       is what says so, since the label and shape stay the same. */
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }

  /* Solid actions: challenge, accept, decline, leave, spectate.
       Each is a lit key, not a flat swatch. One vertical ramp runs from a
       14% highlight at the top to a 12% shadow at the bottom, and a 1 px
       darker edge plus a 1 px base of the same edge colour give it a bottom.
       The old version paired a weak 12%->6% wash with a coloured outer glow:
       the light had no direction and the halo bled onto the rows behind the
       button, which is what read as decoration instead of depth. Here the
       light falls one way and stops at the edge, so the button is crisp at
       24 px in a list and still has relief at full width. */
  .btn-challenge,
  .btn-accept,
  .btn-decline,
  .btn-leave,
  .btn-spectate {
    background-color: var(--btn-fill);
    background-image: linear-gradient(
      180deg,
      rgb(255 255 255 / 14%) 0%,
      rgb(255 255 255 / 3%) 48%,
      rgb(0 0 0 / 12%) 100%
    );
    border: 1px solid var(--btn-fill-edge);
    color: #fff;
    box-shadow: 0 1px 0 var(--btn-fill-edge);
    transition:
      background-color 0.12s ease,
      box-shadow 0.08s ease,
      transform 0.06s ease;
  }
  .btn-challenge:hover,
  .btn-accept:hover,
  .btn-decline:hover,
  .btn-leave:hover,
  .btn-spectate:hover {
    background-color: var(--btn-fill-hover);
  }
  /* Pressed: the key sits down onto its base and the ramp is removed, so the
       button reads as pushed in rather than as a smaller raised key. */
  .btn-challenge:active,
  .btn-accept:active,
  .btn-decline:active,
  .btn-leave:active,
  .btn-spectate:active {
    background-color: var(--btn-fill-hover);
    background-image: none;
    box-shadow:
      0 0 0 var(--btn-fill-edge),
      inset 0 1px 3px rgb(0 0 0 / 20%);
    transform: translateY(1px);
  }

  .btn-challenge {
    --btn-fill: var(--btn-primary);
    --btn-fill-hover: var(--btn-primary-hover);
    --btn-fill-edge: var(--btn-primary-edge);
  }
  .btn-accept {
    --btn-fill: var(--btn-success);
    --btn-fill-hover: var(--btn-success-hover);
    --btn-fill-edge: var(--btn-success-edge);
  }
  .btn-decline {
    --btn-fill: var(--btn-danger);
    --btn-fill-hover: var(--btn-danger-hover);
    --btn-fill-edge: var(--btn-danger-edge);
  }
  .btn-leave {
    --btn-fill: var(--btn-muted);
    --btn-fill-hover: var(--btn-muted-hover);
    --btn-fill-edge: var(--btn-muted-edge);
  }
  .btn-spectate {
    --btn-fill: var(--btn-watch);
    --btn-fill-hover: var(--btn-watch-hover);
    --btn-fill-edge: var(--btn-watch-edge);
  }

  @media (prefers-reduced-motion: reduce) {
    button {
      transition: none;
    }
  }
`

export const USER_LIST_STYLES = css`
  :host {
    display: block;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 1px;
    max-height: 148px;
    display: flex;
    flex-direction: column;
    row-gap: 2px;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: thin;
    scrollbar-color: var(--border) transparent;
    transition: max-height 0.3s ease;
  }
  ul::-webkit-scrollbar {
    width: 6px;
  }
  ul::-webkit-scrollbar-track {
    background: transparent;
  }
  ul::-webkit-scrollbar-thumb {
    background: var(--border);
    border-radius: 3px;
  }
  ul.expanded {
    max-height: var(--ul-expanded-height);
    overflow: hidden;
  }
  li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 1px 1px;
    width: 100%;
    box-sizing: border-box;
    border: 0.25px solid var(--border-light);
    border-radius: 4px;
    min-height: 28px;
  }
  li:not(.is-offline):hover {
    background: var(--btn-hover);
  }
  .user-info {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .user-name {
    font-weight: 500;
    font-size: 0.8rem;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .user-status {
    font-size: 0.7rem;
    color: var(--text-muted);
  }
  .actions {
    display: flex;
    gap: 0.2rem;
    flex-shrink: 0;
  }
  .empty {
    padding: 1rem;
    text-align: center;
    color: var(--text-muted);
    font-style: italic;
    font-size: 0.8rem;
  }
  .is-leaving {
    filter: grayscale(1);
    opacity: 0.6;
    pointer-events: none;
  }
  .is-offline {
    filter: grayscale(1);
    opacity: 0.35;
    transition: opacity 0.3s ease-out;
    animation: none;
    pointer-events: none;
  }
  .expand-toggle {
    display: flex;
    justify-content: center;
    align-items: center;
    padding: 2px;
    cursor: pointer;
    font-size: 0.8rem;
    color: var(--text-dim);
    border-radius: 4px;
    user-select: none;
    transition: background-color 0.15s;
  }
  .expand-toggle:hover {
    background: var(--btn-hover);
  }
  @media ${NARROW_MEDIA} {
    .expand-toggle {
      visibility: hidden;
      pointer-events: none;
    }
  }
`

export const CHALLENGE_BANNER_STYLES = css`
  :host {
    display: block;
  }
  .banner {
    background: var(--banner-warn-bg);
    border: 1px solid var(--banner-warn-border);
    border-radius: 6px;
    padding: 0.4rem 0.6rem;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .banner .row {
    display: flex;
    gap: 0.3rem;
    justify-content: flex-end;
  }
  .details {
    font-size: 0.72rem;
    color: var(--banner-warn-text);
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
`

export const SENT_CHALLENGE_BANNER_STYLES = css`
  :host {
    display: block;
  }
  .banner {
    border-radius: 6px;
    padding: 0.4rem 0.6rem;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    border: 1px solid;
  }
  .pending {
    background: var(--banner-warn-bg);
    border-color: var(--banner-warn-border);
    color: var(--text);
  }
  .declined {
    background: var(--banner-decline-bg);
    border-color: var(--banner-decline-border);
    color: var(--banner-decline-text);
  }
  .row {
    display: flex;
    gap: 0.3rem;
    align-items: center;
    justify-content: space-between;
  }
  .details {
    font-size: 0.72rem;
  }
`

export const CHALLENGE_MODAL_STYLES = css`
  :host {
    display: block;
  }
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.3);
    backdrop-filter: blur(1px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 100;
  }
  .modal {
    background: var(--modal-bg);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 0.75rem 1rem;
    min-width: 240px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.15);
  }
  h3 {
    margin: 0;
    font-size: 0.95rem;
    text-align: center;
  }
  .sections {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .section {
    display: flex;
    flex-direction: column;
  }
  .section-header {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 0.4rem;
    padding: 0.15rem;
    cursor: pointer;
    background: var(--btn-bg);
    border: 1px solid var(--btn-border);
    border-radius: 4px;
    min-width: 24px;
    min-height: 24px;
    transition:
      background-color 0.15s,
      filter 0.15s;
  }
  .section-header:hover {
    background: var(--btn-hover);
  }
  .section-header.active {
    background: var(--btn-active);
    filter: brightness(1.1);
  }
  .section-header img {
    width: 32px;
    height: 32px;
    display: block;
  }
  .section-label {
    font-size: 0.8rem;
    color: var(--text);
  }
  .section-body {
    display: flex;
    flex-direction: column;
    gap: 3px;
    max-height: 0;
    opacity: 0;
    visibility: hidden;
    padding: 0;
    overflow: hidden;
    transition:
      max-height 0.25s ease,
      opacity 0.2s ease,
      padding 0.25s ease,
      visibility 0.25s ease;
  }
  .section-body.expanded {
    max-height: 500px;
    opacity: 1;
    visibility: visible;
    padding: 0.25rem 0 0.25rem 0;
  }
  button.rule {
    text-align: left;
    padding: 3px 0.6rem;
    font-size: 0.82rem;
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin-left: 2.4rem;
  }
  button.rule img {
    width: 28px;
    height: 28px;
    display: block;
  }
  button.cancel {
    background: var(--modal-cancel);
    color: var(--text);
    border-color: var(--btn-border);
    padding: 0.15rem;
  }
  button.msg-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.15rem;
    background: var(--btn-bg);
    border: 1px solid var(--btn-border);
    border-radius: 4px;
    min-width: 24px;
    min-height: 24px;
  }
  button.msg-btn:hover {
    background: var(--btn-hover);
  }
  .icon-wrap {
    position: relative;
    width: 28px;
    height: 28px;
    flex-shrink: 0;
  }
  .icon-wrap img {
    width: 28px;
    height: 28px;
    display: block;
  }

  .handicap-label {
    font-size: 0.78rem;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .handicap-inline-slider {
    -webkit-appearance: none;
    appearance: none;
    flex: 1;
    height: 4px;
    min-width: 50px;
    background: var(--border);
    border-radius: 2px;
    outline: none;
    cursor: pointer;
    margin: 0 0.2rem;
  }
  .handicap-inline-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #0d6efd;
    border: 2px solid #fff;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    cursor: pointer;
  }
  .handicap-inline-slider::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #0d6efd;
    border: 2px solid #fff;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    cursor: pointer;
  }
`

export const BADGE_STYLES = css`
  .badge {
    position: absolute;
    bottom: -3px;
    right: -3px;
    background: #7a0f1a;
    color: #fff;
    font-size: 11px;
    font-weight: normal;
    border-radius: 3px;
    padding: 0 2px;
    line-height: 1.3;
    border: 1px solid #fff;
    min-width: 0;
  }
`

export const USER_BADGE_STYLES = css`
  :host {
    display: inline-flex;
    align-items: center;
    align-self: center;
    font-family: "Exo", "Exo Fallback", sans-serif;
    font-weight: 200;
    min-width: 0;
    overflow: hidden;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0px 4px 0px 2px;
    border-radius: 4px;
    background: var(--surface);
    border: 1px solid var(--border);
    cursor: pointer;
    font-size: 1.2rem;
    color: var(--text);
    font-weight: 600;
    font-family: inherit;
    transition:
      filter 0.15s,
      box-shadow 0.15s;
    box-shadow: 0 0 10px rgba(100, 255, 131, 0.2);
    min-width: 0;
    overflow: hidden;
    max-width: 100%;
  }
  .badge:hover {
    filter: brightness(1.3);
  }
  /* Players who have not chosen a name yet keep the generated "Anon-*" name.
       A faint green aura draws the eye without being loud. It lives on
       the host because the host's own overflow: hidden would clip a shadow
       drawn by the inner .badge. */
  :host(.anon) {
    border-radius: 4px;
    box-shadow:
      0 0 3px rgba(100, 255, 131, 0.45),
      0 0 7px rgba(100, 255, 131, 0.2);
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
    background: var(--dot-color, #888);
  }
  input {
    background: transparent;
    border: none;
    color: inherit;
    font-size: inherit;
    font-family: inherit;
    font-weight: inherit;
    outline: none;
    padding: 0;
    width: auto;
    min-width: 0;
  }
  .pencil {
    font-size: 0.95rem;
    line-height: 1;
    opacity: 0.8;
    user-select: none;
    flex-shrink: 0;
  }
`

export const SOLO_PANEL_STYLES = css`
  :host {
    display: block;
    font-family: "Exo", "Exo Fallback", sans-serif;
    font-weight: 200;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 48px));
    gap: 0.1rem;
    justify-content: center;
  }
  a {
    border: none;
    background: none;
    cursor: pointer;
    padding: 0.1rem;
    border-radius: 4px;
    display: inline-block;
    text-decoration: none;
    color: inherit;
    width: 100%;
    box-sizing: border-box;
  }
  a:hover {
    background: var(--btn-hover);
  }
  .icon-wrap {
    position: relative;
    display: block;
    width: 100%;
  }
  img {
    display: block;
    width: 100%;
    height: auto;
    margin: auto;
  }
`

export const INFO_PANEL_STYLES = css`
  :host {
    display: block;
    overflow-y: hidden;
    font-family: "Exo", "Exo Fallback", sans-serif;
    font-weight: 200;
    font-size: 0.75rem;
    color: var(--text);
    max-height: 40px;
    opacity: 0;
    transition:
      max-height 1s cubic-bezier(0.4, 0, 0.2, 1),
      opacity 0.6s ease-out 0.15s;
  }
  /* Capped rather than auto so the reveal can animate. Must clear the tallest
       layout (a 393px phone: 108px cabinet/HiScore row + 26px MOTD + 413px
       history/rankings = 547px), otherwise the bottom of the match history
       boxes is cut off by overflow-y: hidden. */
  :host(.loaded) {
    max-height: 640px;
    opacity: 1;
  }
  .tbl {
    display: inline-block;
    vertical-align: top;
    border-radius: 4px;
    margin: 0.0625rem;
    overflow: hidden;
  }
  table {
    border-collapse: collapse;
    width: auto;
  }
  th,
  td {
    border-bottom: 1px solid var(--border);
    padding: 0.05rem 0.15rem;
    text-align: left;
  }
  th {
    display: none;
  }
  caption {
    font-size: 0.8rem;
    line-height: 1.1;
    font-weight: 600;
    text-align: center;
    padding: 0;
    color: var(--text-dim);
  }
  a {
    color: var(--link);
    text-decoration: none;
  }
  .ago {
    text-align: right;
    font-size: 0.65em;
    color: var(--text-muted);
    white-space: nowrap;
    width: 1%;
  }
  .city-col {
    font-size: 0.65em;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 5rem;
  }
  .replay-col {
    text-align: right;
    width: 1%;
    white-space: nowrap;
    font-size: 0.8rem;
  }
  @media ${NARROW_MEDIA} {
    .city-col {
      display: none;
    }
  }
  .loading {
    color: var(--text-muted);
    text-align: center;
    display: block;
    width: 100%;
  }
  .group {
    margin-bottom: 0.14rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.1rem;
  }
  .group-title {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-dim);
    padding: 0.1rem 0.25rem;
    text-align: center;
  }
  .group-body {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-evenly;
  }
  /* The trophy cabinet and the HiScore tables share the top row; stretch keeps
       their bottom borders level. The match history / rankings row below spans
       the full width. */
  .top-row {
    display: flex;
    align-items: stretch;
    gap: 0.1rem;
  }
  .top-row .cabinet {
    flex: 0 0 calc(230px * 0.75 - 10px);
    min-width: 0;
  }
  .top-row .hiscores {
    flex: 1 1 auto;
    min-width: 0;
    /* The column count below follows this panel's own width, so an open sidebar
         (250px taken from this column) narrows the tables even though the
         viewport is still wide. */
    container: hiscores / inline-size;
  }
  /* Narrow screens keep the cabinet beside the HiScores rather than stacking
       it above; the cabinet shrinks so the tables still get room. */
  @media ${NARROW_MEDIA} {
    .top-row .cabinet {
      flex: 0 0 calc(230px * 0.5 - 10px);
    }
  }
  /* The HiScore tables sit six-across on a wide panel and three-across on a
       narrow one. A wrapping flex line breaks each item at its max-content
       width, which varies by engine (table intrinsic sizing, emoji advances) and
       by reload (the names are live), so a table randomly folds under on
       Blink/WebKit. A fixed column count decides the count up front instead of
       leaving it to measurement. */
  .top-row .hiscores .group-body {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    justify-content: space-evenly;
    justify-items: center;
  }
  /* A narrower panel keeps three tracks: six tables would leave each one too
       narrow for a name beside the score pill. The extra tables flow to a
       second row. The query reads the width of the .hiscores panel itself, so a
       sidebar that takes 250px from this column switches the tables even when
       the viewport is wide. */
  @container hiscores (max-width: 500px) {
    .top-row .hiscores .group-body {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  .top-row .hiscores .tbl {
    min-width: 0;
    max-width: 128px;
    margin: 0.0625rem 0.05rem;
  }
  /* Fixed layout lets the columns shrink to the grid track instead of forcing
       the table out to its max-content width. On a 393px phone each table is
       88px, so once the trophy emoji and the 40px score column (sized for three
       digits) have taken their share the name has ~39px - not enough for "AOM"
       beside a trophy. Rows must stay on one line whatever the name, so the
       name is left to run a few pixels into the score pill instead of wrapping;
       the pill paints over the overlap, and the .tbl radius clip trims only a
       very long name. vertical-align stays middle so the name and its medal sit
       level with the score pill, which is what the cell default gives for a
       single-line row. */
  .top-row .hiscores .tbl table {
    width: 100%;
    table-layout: fixed;
  }
  .top-row .hiscores td:first-child {
    /* The player name is the longest cell, so it takes the small size: the score
       pill keeps the panel's own size and the name fits beside it. */
    font-size: 0.65rem;
    white-space: nowrap;
    vertical-align: middle;
  }
  /* The score pill is inline-block, so the cell's text alignment is what puts
       it against the right edge of the fixed 40px column. */
  .top-row .hiscores td:last-child {
    width: 40px;
    text-align: right;
  }
  /* Message of the day, full width under the cabinet and HiScore groups. A
       touch more vertical padding than .group so a single line of text does not
       sit against the border. */
  .motd-row {
    padding: 0.25rem 0.4rem;
  }
  .bottom-row {
    display: flex;
    align-items: flex-start;
    gap: 0.1rem;
  }
  /* The bottom-row groups are the last thing in the panel; their .group
       margin-bottom left a ~2px gap that made the stretched online-panel
       appear to protrude below them. */
  .bottom-row .group {
    margin-bottom: 0;
  }
  .bottom-row .recent {
    flex: 65;
    min-width: 0;
    height: 408px;
    overflow-y: auto;
    scrollbar-width: none;
  }
  .bottom-row .recent::-webkit-scrollbar {
    display: none;
  }
  .bottom-row .top-players {
    flex: 35;
    min-width: 0;
    height: 408px;
    overflow-y: auto;
    scrollbar-width: none;
  }
  .bottom-row .top-players::-webkit-scrollbar {
    display: none;
  }
  .bottom-row .recent .tbl,
  .bottom-row .recent table {
    width: 100%;
  }
  .bottom-row .top-players .group-body {
    flex-direction: column;
  }
  .bottom-row .top-players .tbl {
    width: 100%;
    display: block;
    box-sizing: border-box;
    margin: 0.0625rem 0;
  }
  .bottom-row .top-players .tbl table {
    width: 100%;
  }
  .bottom-row .top-players td:last-child {
    text-align: right;
  }
  .recent td:nth-child(1) {
    width: 16px;
    text-align: center;
  }
  .recent td:nth-child(2) {
    max-width: 8rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .recent td:nth-child(4) {
    width: 1%;
    white-space: nowrap;
  }
  .score {
    color: var(--text-muted);
    font-size: 0.85em;
  }
`

export const PLAYER_PANEL_STYLES = css`
  :host {
    display: flex;
    flex-direction: column;
  }
  .panel-header {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    margin-bottom: 0.25rem;
  }
  .panel-title {
    font-weight: bold;
    font-size: 0.8rem;
    color: var(--text-dim);
  }
  .user-name {
    font-size: 0.75rem;
    font-weight: 500;
    white-space: nowrap;
    color: var(--text);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #dc3545;
    flex-shrink: 0;
  }
  .dot.blue {
    background: #3b82f6;
  }
  .dot.green {
    background: #22c55e;
  }
  .dot.on {
    background: #198754;
  }
`

export const LOBBY_APP_STYLES = [
  THEME_VARS,
  css`
    /* No min-height: 100%: the app hugs its content so the site-links line in
       lobby.html sits directly under it instead of below a full-viewport box. */
    :host {
      display: flex;
      flex-direction: column;
      font-family: "Exo", "Exo Fallback", sans-serif;
      font-weight: 200;
      font-size: 0.85rem;
      box-sizing: border-box;
      padding: 0.25rem;
      gap: 0.2rem;
      background: var(--bg);
      color: var(--text);
      overflow-y: auto;
      scrollbar-width: none;
    }
    :host::-webkit-scrollbar {
      display: none;
    }
    h1 {
      font-size: 1rem;
      color: var(--text-dim);
      text-align: left;
      margin: 0;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      flex-shrink: 0;
    }
    h1 a {
      color: inherit;
      text-decoration: none;
    }
    h1 a:hover {
      text-decoration: underline;
    }
    h1 .version {
      font-size: 0.65rem;
      color: var(--text-dim);
      margin-left: 0.25rem;
      vertical-align: super;
      font-weight: 200;
    }
    .topbar {
      display: flex;
      align-items: center;
      flex-shrink: 0;
      gap: 0.4rem;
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
    .topbar h1 {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    .topbar settings-modal {
      flex-shrink: 0;
    }
    .topbar user-badge {
      min-width: 0;
    }
    /* The name hint hangs off the badge. It is absolute inside this wrapper, so
       it needs no measurement: the wrap is exactly as wide as the badge. */
    .badge-wrap {
      position: relative;
      display: flex;
      min-width: 0;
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
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 0.4rem;
      overflow: hidden;
    }
    .panel-title {
      font-weight: bold;
      margin-bottom: 0.25rem;
      font-size: 0.8rem;
      color: var(--text-dim);
      text-align: center;
    }
    .info-row {
      display: flex;
      flex-direction: column;
    }
    .info-row .panel {
      overflow: visible;
    }

    main {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 230px;
      column-gap: 0.1rem;
      row-gap: 0.14rem;
      align-items: start;
    }

    .solo {
      grid-area: 1 / 1 / 2 / 2;
    }
    online-panel {
      grid-area: 1 / 2 / 2 / 3;
    }
    online-panel.panel {
      overflow-y: auto;
      max-height: calc(100vh - 6rem);
      align-self: stretch;
    }
    .arenas-row {
      grid-area: 2 / 1 / 3 / 3;
      display: flex;
      flex-direction: column;
    }
    .arenas-row .arena-col {
      min-width: 0;
      padding: 3px;
    }
    .info-row {
      grid-area: 3 / 1 / 4 / 3;
    }

    @media ${NARROW_MEDIA} {
      .info-row {
        flex-direction: column;
      }
    }

    main.has-sidebar {
      grid-template-columns: 1fr 250px;
    }
    main.has-sidebar .solo {
      grid-area: 1 / 1 / 2 / 2;
    }
    main.has-sidebar online-panel {
      grid-area: 1 / 2 / 4 / 3;
      overflow-y: auto;
      align-self: stretch;
      max-height: none;
    }
    main.has-sidebar .arenas-row {
      grid-area: 2 / 1 / 3 / 2;
    }
    main.has-sidebar .info-row {
      grid-area: 3 / 1 / 4 / 2;
    }
    .container {
      max-width: 900px;
      margin: 0 auto;
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      flex: 1;
    }
  `,
]
