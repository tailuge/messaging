// The challenge page is a mostly-static document; this module adds the shared
// site header (logo, user badge, lobby presence and the incoming-challenge
// flag) so it matches the map and reveal pages, and drives the page's own
// score/gallery behaviour.
import "../topbar.js";
import "../remote-inbox.js";
import { logUsage } from "../logusage.js";
import {
  API_BASE,
  NCHANBASE,
  SCOREBOARD_URL,
  replayUrl,
  reportPageReferrer,
  shortenUrl,
  shareOrCopy,
  copyLink,
  canShareSheet,
} from "../utils.js";
import { userStore, isAnonymousName } from "../user-store.js";
import { withLobbyUrl } from "./game-url.js";

logUsage("challenge");
// Record where this page's visits came from for the usage dashboard.
reportPageReferrer();

// The dishes are read from the page's own markup: the `#kfood-data` list in
// the footer fold-down carries each entry's name, emoji, photo, credit and
// wiki link. The list is authored easiest-first, and a run's score unlocks one
// dish per point, so list order is also unlock order.
function readFoodItems(dataId) {
  const ul = document.getElementById(dataId);
  if (!ul) return [];
  return [...ul.querySelectorAll("a[data-image]")].map((a) => ({
    nameKr: a.textContent.trim(),
    // One-line flavour text, kept beside the dish it describes.
    desc: a.getAttribute("data-desc") || "",
    emoji: a.getAttribute("data-emoji") || "🍽️",
    imageUrl: (a.getAttribute("data-image") || "").trim(),
    wikiUrl: a.getAttribute("href") || "",
  }));
}

const foodItems = readFoodItems("kfood-data");

// One point per dish, so the whole deck takes one point each.
const MAX_SCORE = foodItems.length;

// Elements
const scoreDisplay = document.getElementById("score-display");
const scoreMax = document.getElementById("score-max");
const foodNameKr = document.getElementById("food-name-kr");
const foodDesc = document.getElementById("food-desc");
const foodEmoji = document.getElementById("food-emoji");
const wikiLink = document.getElementById("wiki-link");
const reqScore = document.getElementById("required-score");
const galleryGrid = document.getElementById("gallery-grid");
const foodCard = document.getElementById("food-card");
const breakList = document.getElementById("break-list");
const breakStatus = document.getElementById("break-status");

let currentIndex = -1;
// The dish the user picked from the collection; null means "follow the score".
let selectedIndex = null;

// Build Gallery Grid. Every dish starts as its emoji; the photo swaps in once
// the dish is unlocked (see `update`).
function initGallery() {
  galleryGrid.replaceChildren();
  foodItems.forEach((item, idx) => {
    const el = document.createElement("button");
    el.type = "button";
    el.id = `gallery-${idx}`;
    el.className = "gallery-item";
    el.title = item.nameKr;
    el.setAttribute("aria-label", item.nameKr);
    el.addEventListener("click", () => selectDish(idx));

    const emoji = document.createElement("span");
    emoji.className = "gallery-emoji";
    emoji.textContent = item.emoji;
    emoji.setAttribute("aria-hidden", "true");

    const img = document.createElement("img");
    img.className = "gallery-img";
    img.loading = "lazy";
    // Decode off the main thread, so 32 arriving photos do not stall a scroll.
    img.decoding = "async";
    // The tile is a picture of one dish, so it carries a name for search and
    // for a reader whose images load before the photo is revealed.
    img.alt = `${item.nameKr} 사진`;
    if (item.imageUrl) img.src = item.imageUrl;

    el.append(emoji, img);
    galleryGrid.appendChild(el);
  });
}

// The dish's photo only once it has been obtained; until then its emoji stands
// in for it, so a locked dish never shows the picture it is hiding.
function renderFoodArt(food, obtained) {
  foodEmoji.replaceChildren();
  if (obtained && food.imageUrl) {
    const img = document.createElement("img");
    img.src = food.imageUrl;
    img.alt = food.nameKr;
    img.loading = "lazy";
    foodEmoji.appendChild(img);
    return;
  }
  const emoji = document.createElement("span");
  emoji.textContent = food.emoji;
  emoji.setAttribute("aria-hidden", "true");
  foodEmoji.appendChild(emoji);
}

// Update View
function update(score) {
  if (!foodItems.length) return;
  scoreDisplay.textContent = score;
  scoreMax.textContent = `/ ${MAX_SCORE}`;

  // One point unlocks one dish, in list order. Score 0 means no sagu run yet:
  // nothing is unlocked, but the card previews the first dish up for grabs.
  const unlockedCount = Math.min(foodItems.length, Math.max(0, score));
  const activeIdx = Math.max(0, unlockedCount - 1);
  // Clicking a tile shows that dish in the card above; a new best score hands
  // the card back to the newest dish.
  const shownIdx = selectedIndex ?? activeIdx;
  const food = foodItems[shownIdx];
  const obtained = shownIdx < unlockedCount;

  // Card Pop Animation
  if (currentIndex !== shownIdx) {
    currentIndex = shownIdx;
    foodCard.classList.remove("animate-pop");
    void foodCard.offsetWidth;
    foodCard.classList.add("animate-pop");
  }

  // Text & Link updates
  reqScore.textContent = shownIdx + 1;
  foodNameKr.textContent = food.nameKr;
  foodDesc.textContent = food.desc;
  foodDesc.hidden = !food.desc;
  renderFoodArt(food, obtained);
  wikiLink.href = food.wikiUrl;

  // Gallery update
  foodItems.forEach((_, idx) => {
    const itemEl = document.getElementById(`gallery-${idx}`);
    if (itemEl) {
      itemEl.classList.toggle("unlocked", idx < unlockedCount);
      itemEl.classList.toggle("selected", idx === shownIdx);
      itemEl.setAttribute("aria-pressed", idx === shownIdx ? "true" : "false");
    }
  });
}

// Show one dish in the card above, obtained or not: a locked dish keeps its
// emoji and its (higher) target score.
function selectDish(idx) {
  if (idx < 0 || idx >= foodItems.length) return;
  selectedIndex = idx;
  update(currentScore);
}

// The rail lists the sagu HiScores from `/api/hiscores/sagu`, the one-rule feed
// this page needs: the lobby's `/api/summary` would also read the other four
// rules' sets, the ELO hashes and the recent matches. Rows arrive best first.
// The list the rail is drawn from; the top-60 gate reads it before uploading.
let saguScores = [];

// The rail's identity for a row: player and score.
const rowKey = (entry) => `${entry?.name ?? ""}|${Number(entry?.score) || 0}`;

// The emoji column is a fixed number of slots wide — the most a 32-point run
// shows at one glyph per 4 points — so the names and scores line up down the
// rail. The count lives in CSS (`--emoji-slots` on `.rail`) because it is a
// layout decision: the narrow rail drops slots so the name column keeps most of
// the row instead of the emojis taking it.
const DEFAULT_EMOJI_SLOTS = 8;

function emojiSlotCount() {
  const slots = parseInt(
    getComputedStyle(breakList).getPropertyValue("--emoji-slots"),
    10,
  );
  return slots > 0 ? slots : DEFAULT_EMOJI_SLOTS;
}

// The slot count the list was last drawn with, so a resize only redraws it when
// the rail crossed one of the CSS breakpoints.
let drawnSlots = null;

// The dishes a score unlocked are shown in shuffled order, so the rail does not
// read as the same growing prefix row after row. Every draw gets a fresh shuffle
// from Math.random: two rows with the same name and score are separate runs and
// must not come out in the same order.
function shuffleDishes(dishes) {
  const shuffled = dishes.slice();
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

// Rows this page uploaded, so the draw can mark the one that just arrived.
const newRowKeys = new Set();

// Scroll the rail to a row that just landed, when it sits outside the part of
// the 60-row list the rail is showing. Only the rail scrolls, not the page: an
// upload usually arrives behind the open game overlay, so the page underneath
// stays where the player left it.
function revealBreakRow(row) {
  const rail = breakList.parentElement;
  if (!rail) return;
  const railRect = rail.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  // A row already fully inside the rail needs nothing.
  if (rowRect.top >= railRect.top && rowRect.bottom <= railRect.bottom) return;
  // Centre it in the rail, which also brings the rows around it into view.
  rail.scrollTop +=
    rowRect.top - railRect.top - (railRect.height - rowRect.height) / 2;
}

// Draw the rail from `saguScores` alone, so a run uploaded this session can be
// shown without waiting for the server's cached feed to catch up. `revealNew`
// scrolls the rail to the uploaded row; a redraw for a resize leaves the rail
// where the player put it.
function renderSaguHiscores({ revealNew = false } = {}) {
  breakList.replaceChildren();
  if (!saguScores.length) {
    breakStatus.textContent = "아직 기록이 없습니다. 첫 기록을 남겨보세요.";
    return;
  }
  breakStatus.textContent = "";
  const slots = emojiSlotCount();
  drawnSlots = slots;
  // The row this draw marks as new, so it can be scrolled to once the list is
  // in the document and has a position to measure.
  let newRow = null;
  saguScores.forEach((entry) => {
    const row = document.createElement("li");

    const name = document.createElement("span");
    name.className = "break-name";
    name.textContent = entry?.name ?? "";
    name.title = entry?.name ?? "";

    // The dishes the score unlocked: score N opens the first N dishes. The rail
    // shows a sample of them rather than all N — one glyph per 4 points, so a
    // 32-point run reads as a full row of emojis instead of a wall of them, and
    // a narrow rail cuts that row down to its slot count. Their order is shuffled
    // per row, after the cut, so the sample varies between rows; the tooltip
    // lists the sampled dishes in the same order.
    const points = Number(entry?.score) || 0;
    const shown = Math.min(slots, Math.max(1, Math.ceil(points / 4)));
    const dishes = shuffleDishes(
      foodItems.slice(0, Math.min(foodItems.length, points)).slice(0, shown),
    );
    const emoji = document.createElement("span");
    emoji.className = "break-emoji";
    emoji.textContent = dishes.map((dish) => dish.emoji).join("");
    emoji.title = dishes.map((dish) => dish.nameKr).join(", ");
    emoji.setAttribute("aria-hidden", "true");

    // Invisible slot-wide run sharing the emoji's cell: it holds the column at
    // its full width on rows that show fewer dishes, so the score column and the
    // points stay aligned however long the run is. Rendered in the same font, so
    // the width matches a real full row exactly.
    const emojiSlots = document.createElement("span");
    emojiSlots.className = "break-emoji-slots";
    emojiSlots.textContent = "🍜".repeat(slots);
    emojiSlots.setAttribute("aria-hidden", "true");

    // Points in Korean, the way a billiards score is read.
    const score = document.createElement("span");
    score.className = "break-score";
    score.textContent = `${points}점`;

    // The row itself is the link, so the whole line is one comfortably sized
    // target instead of a two-digit score. Same replay link the lobby uses: the
    // rank endpoint redirects to the stored replay, and it opens in this tab.
    // A row without a stored id (just uploaded) is drawn as a plain line with no link.
    const line = entry?.id
      ? document.createElement("a")
      : document.createElement("div");
    line.className = "break-row";
    if (entry?.id) {
      line.href = replayUrl(
        `${SCOREBOARD_URL}/api/rank/${entry.id}?ruletype=sagu&lod=${userStore.lod}`,
        userStore.clientId,
        userStore.userName,
      );
      line.setAttribute(
        "aria-label",
        `${name.textContent} ${score.textContent} 리플레이`,
      );
    }

    line.append(name, emoji, emojiSlots, score);
    row.appendChild(line);
    if (newRowKeys.has(rowKey(entry))) {
      row.classList.add("is-new");
      if (!newRow) newRow = row;
    }
    breakList.appendChild(row);
  });
  if (revealNew && newRow) revealBreakRow(newRow);
}

// The slot count is a breakpoint decision, so a rotation or a window resize can
// change how many dishes a row shows. Only a change of count redraws the list;
// a redraw re-shuffles each row's sample, which the count change pays for.
window.addEventListener("resize", () => {
  // Nothing to redraw before the feed arrives, and no rail to measure until the
  // list has been drawn once.
  if (!saguScores.length || emojiSlotCount() === drawnSlots) return;
  renderSaguHiscores();
});

// Read the feed once per page load. It is deliberately not re-read after an
// upload: see addLocalSaguScore.
function loadSaguHiscores() {
  fetch(`${API_BASE}/api/hiscores/sagu?limit=60`, { mode: "cors" })
    .then((response) => response.json())
    .then((data) => {
      saguScores = Array.isArray(data?.hiscores) ? data.hiscores : [];
      renderSaguHiscores();
    })
    .catch(() => {
      breakStatus.textContent = "기록을 불러오지 못했어요.";
    });
}

// Fold a run this page just uploaded into its own copy of the scoreboard. The
// feed is cached — the scoreboard host keeps its own copy, and the arena host
// serves /api/hiscores/sagu from a cache zone — so refetching straight after a
// successful upload would usually hand back the old list, without the new row.
// The row goes in best first and the list stops at the length the rail shows.
// A player keeps every run already in the list: only an exact repeat of one of
// them (same name, same score) is dropped, so a new score is added rather than
// replacing the player's earlier ones.
function addLocalSaguScore(entry) {
  const rows = saguScores.filter((row) => rowKey(row) !== rowKey(entry));
  const at = rows.findIndex((row) => Number(row?.score) < entry.score);
  rows.splice(at === -1 ? rows.length : at, 0, entry);
  saguScores = rows.slice(0, HISCORE_TOP_N);
  // Marked so the draw can pick the row out of the rest of the list.
  newRowKeys.add(rowKey(entry));
  console.log("hiscores: row added locally", entry, saguScores);
}

// Sagu runs in speedrun mode (see speedrun/index.html): the shot that
// ends the break posts a speedrun-result carrying the break and score.
// Opening position as flat x,y pairs in rack order (2 cue balls, 2 reds),
// plus the shot to play from it: the same `init` / `initShot` format the
// game parses itself (src/utils/rack.ts, src/controller/aim.ts), so no
// speedrun card is needed.
const SAGU_BALLS = [
  [-1.171447, 0.167467],
  [1.375163, -0.624586],
  [-1.443794, 0.318252],
  [-1.32848, 0.335773],
];
// Each launch lifts the two reds (rack positions 2 and 3) by the same random
// share of this offset, so the opening varies within the range the physics was
// tuned in. Negative y is towards the far end of the table. These are also the
// balls the break aims at, so the aim is taken from the moved positions.
const SAGU_RACK_DELTA_Y = -0.8;
const SAGU_SHIFTED_BALLS = [2, 3];

function saguBalls() {
  const deltaY = SAGU_RACK_DELTA_Y * Math.random();
  return SAGU_BALLS.map(([x, y], i) =>
    SAGU_SHIFTED_BALLS.includes(i)
      ? [x, Number((y + deltaY).toFixed(6))]
      : [x, y],
  );
}

// The fixed parts of the break. The aim is not fixed: it is worked out per
// launch from the randomised rack (see saguShot).
const SAGU_SHOT = {
  cueBallId: 0,
  power: 0.524,
  offset: { x: 0, y: 0, z: 0 },
  elevation: 0,
};

// Point the cue ball at the centroid of the reds in the rack it is played with,
// i.e. after the random delta above has moved them: average their positions to
// get the point, then read the angle from the cue ball to it back with acos.
// acos returns only 0..π — the angle above the x-axis — so a centroid below the
// cue ball (which most deltas produce) is reflected under the axis as
// 2π - angle instead of mirrored to the wrong side.
function saguShot(balls) {
  const [cueX, cueY] = balls[SAGU_SHOT.cueBallId];
  const avg = (k) =>
    SAGU_SHIFTED_BALLS.reduce((sum, i) => sum + balls[i][k], 0) /
    SAGU_SHIFTED_BALLS.length;
  const dx = avg(0) - cueX;
  const dy = avg(1) - cueY;
  const above = Math.acos(dx / Math.hypot(dx, dy));
  return { ...SAGU_SHOT, angle: dy >= 0 ? above : 2 * Math.PI - above };
}
// Physics the position was tuned with; drop this line to play the defaults.
const SAGU_PHYSICS =
  "&cushionModel=mathavan&%CE%BCs=0.2&%CE%BCw=0.175&ee=0.85&mu=0.0055" +
  "&muS=0.126&stronge_omega_ratio=1.76&stronge_e_n=0.77&stronge_%CE%BC=0.25";

// Locally the game is served on port 8080; on the deployed site it sits one
// level up from /challenge/.
const SAGU_GAME_BASE = /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
  ? `http://${location.hostname}:8080/index.html`
  : "../";
// Absolute form of the game page, because a shared link leaves the page: the
// shortener reads it with `new URL`, which needs a full address.
const SAGU_REPLAY_BASE = new URL(SAGU_GAME_BASE, location.href).href;
// Identity is read when the game is launched, not at module load, the same way the map
// page builds its club URL: the run is uploaded under the player's name, and a rename in
// the header should carry into the next launch.
const saguUrl = () => {
  // One randomised rack feeds both parameters, so the shot always aims at the
  // reds where this launch put them.
  const balls = saguBalls();
  return withLobbyUrl(
    SAGU_GAME_BASE +
      "?ruletype=sagu&speedrun&practice&raceTo=" +
      MAX_SCORE +
      SAGU_PHYSICS +
      `&init=${encodeURIComponent(JSON.stringify(balls.flat()))}` +
      `&initShot=${encodeURIComponent(JSON.stringify(saguShot(balls)))}` +
      `&userId=${encodeURIComponent(userStore.clientId)}` +
      `&userName=${encodeURIComponent(userStore.userName)}`,
    window.location,
    NCHANBASE,
  );
};
const saguOverlay = document.getElementById("sagu-overlay");
const saguResult = document.getElementById("sagu-result");
const hiscoreToast = document.getElementById("hiscore-toast");
const hiscoreToastOk = document.getElementById("hiscore-toast-ok");
const hiscorePopover = document.getElementById("hiscore-popover");
const hiscorePopoverText = document.getElementById("hiscore-popover-text");
const hiscorePopoverActions = document.getElementById(
  "hiscore-popover-actions",
);
const hiscorePopoverPlay = document.getElementById("hiscore-popover-play");
const shareRun = document.getElementById("share-run");

// The popover that tells the player a run made the hi-score rail. It closes
// itself after two seconds, or at once on 확인; a run landing inside that
// window restarts the timer instead of stacking a second card.
const TOAST_MS = 2000;
let toastTimer = null;

function hideHiscoreToast() {
  clearTimeout(toastTimer);
  toastTimer = null;
  hiscoreToast.classList.remove("show");
}

function showHiscoreToast() {
  clearTimeout(toastTimer);
  hideHiscorePopover();
  hiscoreToast.classList.add("show");
  toastTimer = setTimeout(hideHiscoreToast, TOAST_MS);
}

hiscoreToastOk.addEventListener("click", hideHiscoreToast);

// A run that scored but did not make the rail gets a small card over the score
// it failed to lift, instead of a line down in the rail: the reason sits next
// to the number the player is looking at, with the card's button starting the
// next run and its link carrying a player who is done out to the lobby. It
// clears itself after five seconds, and a later run replaces the card rather
// than stacking a second one.
const POPOVER_MS = 5000;
let popoverTimer = null;

function hideHiscorePopover() {
  clearTimeout(popoverTimer);
  popoverTimer = null;
  hiscorePopover.classList.remove("show");
  hiscorePopoverText.textContent = "";
  // The card is only made invisible, so its link and button would keep their
  // tab stops; inert takes them out until the card is shown again.
  hiscorePopoverActions.inert = true;
}

function showHiscorePopover(text) {
  clearTimeout(popoverTimer);
  hiscorePopoverText.textContent = text;
  hiscorePopover.classList.add("show");
  hiscorePopoverActions.inert = false;
  popoverTimer = setTimeout(hideHiscorePopover, POPOVER_MS);
}

// The card carries the training-course link and the replay button, so the
// countdown holds while the card is hovered or either is focused: the player
// reaching for one of them should not have it withdrawn under the pointer.
// Leaving gives it the full five seconds again.
function holdHiscorePopover() {
  clearTimeout(popoverTimer);
  popoverTimer = null;
}

function releaseHiscorePopover() {
  if (!hiscorePopover.classList.contains("show")) return;
  clearTimeout(popoverTimer);
  popoverTimer = setTimeout(hideHiscorePopover, POPOVER_MS);
}

hiscorePopover.addEventListener("pointerenter", holdHiscorePopover);
// A tap on a touch screen fires no pointerleave, so the tap-end path ends the
// hold instead.
hiscorePopover.addEventListener("pointerleave", releaseHiscorePopover);
hiscorePopover.addEventListener("pointerup", releaseHiscorePopover);
hiscorePopover.addEventListener("focusin", holdHiscorePopover);
hiscorePopover.addEventListener("focusout", releaseHiscorePopover);

// A run is only uploaded under a name the player picked. The generated `Anon…`
// names say nothing about who set the score, so the page asks for a real one
// instead of posting a placeholder: every scoring run under one of them is
// dropped and the player is asked to choose, whether or not the score would
// have made the rail. The run has to be played again after reloading with the
// new name. A native <dialog>, so it covers the open game overlay.
const usernameDialog = document.getElementById("username-dialog");
const usernameDialogOk = document.getElementById("username-dialog-ok");

// The short link, for the desktop side of the card's share button. Mobile skips
// this dialog and goes straight to the OS share sheet.
const shareDialog = document.getElementById("share-dialog");
const shareDialogUrl = document.getElementById("share-dialog-url");
const shareDialogCopy = document.getElementById("share-dialog-copy");
const shareDialogClose = document.getElementById("share-dialog-close");
// Why a share did not finish, written on the dialog: a phone has no console.
const shareDialogStatus = document.getElementById("share-dialog-status");

// A press anywhere else on the page dismisses the card, the way a popover gives
// way to the page the player turns to. A press inside it is left to the card's
// own controls, and a press while the share dialog is up belongs to the dialog.
document.addEventListener(
  "pointerdown",
  (event) => {
    if (!hiscorePopover.classList.contains("show")) return;
    if (shareDialog.open) return;
    if (hiscorePopover.contains(event.target)) return;
    hideHiscorePopover();
  },
  true,
);

function promptForUsername() {
  if (usernameDialog.open) return;
  usernameDialog.showModal();
}

usernameDialogOk.addEventListener("click", () => usernameDialog.close());

// How long to wait before re-asserting presence after the game iframe is torn
// down. The iframe's own client leaves under this page's userId as it unloads,
// in two frames: its pagehide publish, then the server's auto-leave when its
// presence socket closes. Publishing before those land would be undone by
// them, so the refresh waits just past both.
const PRESENCE_REFRESH_MS = 500;

// The game runs in a fresh iframe per launch. Reassigning a frame's src after
// its first load adds an entry to the page's session history, so every replay
// pushed one and the back button walked back through old runs instead of
// leaving the page. A new element's first navigation replaces its own initial
// entry and adds none, so however long the player keeps replaying, back still
// leaves in a single press.
let saguFrame = null;

function mountSaguFrame(url) {
  unmountSaguFrame();
  saguFrame = document.createElement("iframe");
  saguFrame.id = "sagu-frame";
  saguFrame.title = "사구 게임";
  saguFrame.allow = "fullscreen";
  // src before insertion: the load is the new frame's initial navigation.
  saguFrame.src = url;
  saguOverlay.appendChild(saguFrame);
}

function unmountSaguFrame() {
  saguFrame?.remove();
  saguFrame = null;
}

function closeSagu() {
  saguOverlay.classList.remove("active");
  // Removing the frame tears the game down the way the about:blank reset did,
  // and leaves no frame behind to come back on a back press.
  unmountSaguFrame();
  // The iframe is gone, so chat and challenges are this page's again at once.
  document.querySelector("app-topbar")?.resumeMessages?.();
  // The page's own presence went out with the iframe's leave; resume it (heartbeat
  // plus an immediate publish) once that leave has landed, rather than leaving the
  // player missing until the record expires or the player changes tabs.
  setTimeout(() => {
    document.querySelector("app-topbar")?.resumePresence?.();
  }, PRESENCE_REFRESH_MS);
}

// The run's own score: the page follows the run that just finished, so a
// second, weaker run shows its own (smaller) dish count instead of holding on
// to the best of the session.
let currentScore = 0;

function scoreFromSagu(score) {
  currentScore = Math.min(MAX_SCORE, Math.max(0, Number(score) || 0));
  // A finished run takes the card back to the newest dish it unlocked.
  selectedIndex = null;
  update(currentScore);
}

// Sagu HiScore upload. The scoreboard keeps the top 60 of the rail list; a run
// is uploaded only under a name the player chose, when it would rank there (or
// when the list is not yet full), and, for a small run, when it beats the
// player's own worst row already in the table.
const HISCORE_TOP_N = 60;

// The own-worst gate only guards small runs. A run scoring this much or more
// goes in on the top-60 gate alone.
const OWN_WORST_GATE_MAX = 5;

// Replay states already sent this session, so one run never uploads twice.
const sentStates = new Set();

// The lowest score the rail has room for, or null while it is still filling.
function topNCutoffScore() {
  if (saguScores.length < HISCORE_TOP_N) return null;
  return Number(saguScores[HISCORE_TOP_N - 1]?.score) || 0;
}

function wouldRankInTopN(score) {
  const cutoff = topNCutoffScore();
  return cutoff === null || score >= cutoff;
}

// The second gate: a player keeps every run of theirs that already made the
// table, so a small new run (below OWN_WORST_GATE_MAX) is only worth sending if
// it beats their own worst row in it. A player with no row yet has nothing to
// beat (null) and goes in on the top-60 gate alone.
function ownWorstScore(name) {
  const own = saguScores
    .filter((row) => (row?.name ?? "") === name)
    .map((row) => Number(row?.score) || 0);
  return own.length ? Math.min(...own) : null;
}

async function maybeUploadSaguScore(data) {
  const { score, replayData } = data;
  // Any run that scored at least one dish is worth a hiscore; a zero-score run
  // is not, because it carries no break to replay.
  if (!(score > 0)) return;
  if (!replayData || sentStates.has(replayData)) return;

  const name =
    [...(userStore.userName || "").trim()].slice(0, 12).join("") || "Anon";
  // A run under a generated `Anon…` name is never uploaded: the name says
  // nothing about who set the score. Asking before the rank gates puts the call
  // to action in front of every scoring run, not only the ones that would have
  // made the rail. Nothing is kept — no local row, no upload — so the run has
  // to be played again afterwards.
  if (isAnonymousName(name)) {
    console.log("hiscore: not uploaded, no chosen name", { score, name });
    promptForUsername();
    return;
  }

  if (!wouldRankInTopN(score)) {
    const cutoff = topNCutoffScore();
    showHiscorePopover(
      `하이런 뷔페 ${HISCORE_TOP_N}위(${cutoff}점)에 못 미쳐 기록이 오르지 못했어요.`,
    );
    return;
  }
  if (score < OWN_WORST_GATE_MAX) {
    const worst = ownWorstScore(name);
    if (worst !== null && !(score > worst)) {
      showHiscorePopover(
        `내 기록 중 가장 낮은 ${worst}점보다 높아야 하이런 뷔페에 오를 수 있어요.`,
      );
      return;
    }
  }

  sentStates.add(replayData);

  const url = `${SCOREBOARD_URL}/api/hiscore?ruletype=sagu&id=${encodeURIComponent(name)}`;
  const body = `?ruletype=sagu&state=${encodeURIComponent(replayData)}&score=${score}&v=1`;
  console.log("upload hiscore", { url, score, name });

  // Fire and forget: the row is added and drawn before the request goes out,
  // and the request is neither awaited nor retried.
  addLocalSaguScore({ id: undefined, name, score });
  renderSaguHiscores({ revealNew: true });
  showHiscoreToast();
  fetch(url, {
    method: "POST",
    mode: "cors",
    cache: "no-cache",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    redirect: "follow",
    referrerPolicy: "no-referrer",
    body,
  }).catch((err) => console.warn("sagu hiscore upload error:", err));
}

// One way into a run, shared by the launch button and the replay button on the
// missed-score card, so both reset the page and open the game alike.
function startSaguRun() {
  saguResult.textContent = "";
  // A new run starts from nothing; the dishes it unlocks arrive with its result.
  currentScore = 0;
  selectedIndex = null;
  update(0);
  hideHiscoreToast();
  hideHiscorePopover();
  // The game iframe publishes its own presence under this page's userId, so this
  // page stops heartbeating while it is open rather than overwriting that record.
  document.querySelector("app-topbar")?.pausePresence?.();
  // It also reads chat and challenges itself while it is open, so this page drops
  // them for the length of the game instead of opening its own windows.
  document.querySelector("app-topbar")?.pauseMessages?.();
  mountSaguFrame(saguUrl());
  saguOverlay.classList.add("active");
}

document.getElementById("play-sagu").addEventListener("click", startSaguRun);
hiscorePopoverPlay.addEventListener("click", startSaguRun);

function setShareDialogStatus(message) {
  shareDialogStatus.textContent = message;
  shareDialogStatus.hidden = !message;
}

// The dialog's own button copies, never shares again: a phone whose share sheet did not
// open has no other way to keep the link, and a copy cannot fail the way a share can.
function openShareDialog(shortUrl, status = "") {
  shareDialogUrl.value = shortUrl;
  shareDialogCopy.textContent = "복사";
  setShareDialogStatus(status);
  if (!shareDialog.open) shareDialog.showModal();
  if (!canShareSheet()) shareDialogUrl.select();
}

// The reason a share did not finish, in the page's own words plus the browser's
// error name: `NotAllowedError` is a tap that lost its activation during the
// shorten request, where `AbortError` is a sheet the player closed.
const shareFailureText = (outcome, error) =>
  `${
    outcome === "blocked"
      ? "공유 시트를 열지 못했어요"
      : "공유를 마치지 못했어요"
  } (${error?.name || outcome}). 아래 링크를 복사해 주세요.`;

// Share the run the card is about, shortened the way the game's own
// end-of-game banner does it. The link arrives with the run, so the button
// only ever points at the run on screen; the card's actions are inert while
// the card is hidden, so a link left from an earlier run is not clickable.
shareRun.addEventListener("click", async () => {
  const url = shareRun.dataset.url;
  if (!url) return;
  const shortUrl = await shortenUrl(url);
  // Both paths hand the run on to something else, so the card goes first: the
  // dialog takes over from it, and the phone opens the share sheet over it.
  hideHiscorePopover();
  if (!canShareSheet()) {
    openShareDialog(shortUrl);
    return;
  }
  const { outcome, error } = await shareOrCopy(shortUrl);
  if (outcome === "shared") return;
  // A share still open in the browser is answered with the clipboard instead: the link
  // is already saved, so say that rather than name an error.
  if (outcome === "copied") {
    openShareDialog(shortUrl, "링크를 복사했어요.");
    return;
  }
  // Any other end (a tap that lost its activation during the shorten request,
  // a sheet the player closed, a refused share) lands on the dialog with the
  // reason written on it, so the link is not lost and a phone can read why.
  openShareDialog(shortUrl, shareFailureText(outcome, error));
});

// A copy closes the dialog, as 닫기 does. Only a failed clipboard write stays
// up, with the button saying so.
shareDialogCopy.addEventListener("click", async () => {
  const { outcome, error } = await copyLink(shareDialogUrl.value);
  if (outcome === "copied") {
    shareDialog.close();
    return;
  }
  shareDialogCopy.textContent = "복사 실패";
  setShareDialogStatus(`복사하지 못했어요 (${error?.name || "error"}).`);
});

shareDialogClose.addEventListener("click", () => shareDialog.close());
shareDialog.addEventListener("close", () => {
  shareDialogCopy.textContent = "복사";
  setShareDialogStatus("");
});

document.getElementById("close-sagu").addEventListener("click", closeSagu);

window.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "speedrun-result") {
    return;
  }
  scoreFromSagu(data.score);
  const breakScore = data.break ?? 0;
  const summary =
    data.status === "complete"
      ? `사구 클리어! ${data.score}점`
      : `한 브레이크가 끝났습니다 (${data.reason}) ${data.score}점`;
  saguResult.textContent = `${summary} · 이번 브레이크 ${breakScore} · 현재 점수 ${currentScore}점`;
  // The run's own replay link, for the card's share button. A cleared rack
  // sends the link; a break that ended on a miss sends only its replay data,
  // so build the link the rail row replays from that same data. The button
  // stays blank for a result that carries neither, and does nothing then.
  shareRun.dataset.url =
    data.replayUrl ||
    (data.replayData
      ? `${SAGU_REPLAY_BASE}?ruletype=sagu&state=${encodeURIComponent(data.replayData)}`
      : "");
  // Start the upload before the fail path unloads the iframe.
  void maybeUploadSaguScore(data);
  if (data.status === "fail") {
    closeSagu();
  }
});

initGallery();
update(0);
loadSaguHiscores();
