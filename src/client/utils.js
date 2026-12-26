import { html } from "lit"

export const CLIENTVERSION = 1944
export const formatVersion = (v) =>
  `v${Math.floor(v / 100)}.${String(v % 100).padStart(2, "0")}`

export const SCOREBOARD_URL = "https://scoreboard-tailuge.vercel.app"
export const NCHANBASE =
  typeof localStorage !== "undefined" &&
  localStorage.getItem("useProxy") === "true"
    ? "nchanproxy.tailuge.workers.dev"
    : "billiards-network.onrender.com"
const _localhost =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1")
export const WS_SERVER = _localhost
  ? `ws://${window.location.hostname}:80`
  : `wss://${NCHANBASE}`
export const ACTIVE_PAGE = _localhost
  ? "./active.html"
  : "https://billiards-network.onrender.com/active.html"

export const API_BASE = _localhost
  ? ""
  : "https://billiards-network.onrender.com"
export const isVercel =
  typeof window !== "undefined" && window.location.hostname.includes("vercel")

// Latency probe target: the same Nchan host the WebSocket transport uses, so the
// figure describes the path game traffic takes. /health is a static 200 from
// nginx (docker/nchan.conf) and needs nothing from the server.
export const PING_URL = `${WS_SERVER.replace(/^ws/, "http")}/health`

// Report this page's document.referrer to the in-memory per-page stat
// (POST /api/referrer, see referrer_hit in docker/nchan_meta.js). Fire and
// forget: a visit with no referrer (typed URL, bookmark) sends nothing, and a
// failed request is swallowed - analytics must never surface to the player.
// `keepalive` lets the request outlive an immediate navigation, and text/plain
// keeps it a CORS simple request so it needs no preflight.
export function reportPageReferrer() {
  const raw = typeof document !== "undefined" ? document.referrer : ""
  if (!raw) return
  let ref
  try {
    const url = new URL(raw)
    if (url.protocol !== "http:" && url.protocol !== "https:") return
    ref = url.origin + url.pathname
  } catch {
    return
  }
  fetch(`${API_BASE}/api/referrer`, {
    method: "POST",
    mode: "cors",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ page: window.location.pathname, ref }),
    keepalive: true,
  }).catch(() => {})
}

// Small pause before a game redirect so an in-flight usage PUT (challenge/accept
// counter) can reach the server before the page unloads. Deliberately tiny: it
// only narrows the unload race, it does not eliminate it.
export const GAME_LAUNCH_DELAY_MS = 250

// Shared in-flight fetch for GET /api/arena/:id. The arena panel header and
// the arena view both need the same arena as they mount, so they share one
// request instead of one each. Deliberately no cache: entries are dropped the
// moment the request settles, so refetches after a join/leave/pairing always
// read fresh state rather than replaying the payload from page load.
const arenaInFlight = new Map()

export function fetchArena(arenaId) {
  if (!arenaId) return Promise.resolve(null)
  const existing = arenaInFlight.get(arenaId)
  if (existing) return existing

  const request = fetch(`${API_BASE}/api/arena/${encodeURIComponent(arenaId)}`)
    .then((response) =>
      response.json().then((data) => {
        if (!response.ok) {
          // `status` lets callers tell a permanent HTTP failure (the
          // arena has been evicted from the archive) from a transient
          // network error, which carries no status.
          const error = new Error(
            data.error || `Unable to load Arena (${response.status})`
          )
          error.status = response.status
          throw error
        }
        return data
      })
    )
    .finally(() => arenaInFlight.delete(arenaId))

  arenaInFlight.set(arenaId, request)
  return request
}

export const timeAgo = (ts) => {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return `${s}s ago`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  return `${d}d ago`
}

export const INITIAL_STATE = {
  connected: false,
  users: [],
  challenges: {}, // indexed by other player's ID
  currentMatch: null, // { tableId, ruleType, options, isFirst, opponentId, opponentName, opponentCustom }
}

export function reduce(state, action) {
  const C = { ...state.challenges }
  const other = (m) =>
    m.challengerId === action.myId ? m.challengeeId : m.challengerId

  switch (action.type) {
    case "CONNECTED":
      return { ...state, connected: action.payload }
    case "SETTLED":
      return { ...state, settled: action.payload }
    case "USERS_UPDATE":
      return { ...state, users: action.payload }
    case "CHALLENGE_SENT":
      return {
        ...state,
        challenges: {
          ...C,
          [action.payload.challengeeId]: {
            ...action.payload,
            status: "pending",
          },
        },
      }
    case "CHALLENGE_MSG": {
      const m = action.payload,
        id = other(m)
      if (m.type === "offer") {
        if (state.currentMatch) return state
        const existing = C[m.challengerId]
        // Tie-breaker for simultaneous offers:
        // If we already sent an offer to this user, the higher ID 'wins'.
        if (
          existing &&
          existing.challengerId === action.myId &&
          existing.status === "pending"
        ) {
          if (action.myId > m.challengerId) {
            // We have higher ID: ignore their incoming offer, keep our sent one.
            return state
          }
        }
        // We have lower ID (or no existing offer): yield and accept their offer as the active one.
        if (!C[m.challengerId] || C[m.challengerId].tableId !== m.tableId)
          C[m.challengerId] = { ...m, status: "pending" }
      } else if (m.type === "accept" && !state.currentMatch) {
        const pending = C[id]
        // Only honour an accept if this session has a matching pending challenge for
        // this exact tableId. This prevents stale Nchan-buffered accepts from
        // redirecting a freshly-loaded lobby back into a finished game.
        if (!pending || pending.tableId !== m.tableId) return state
        const options = m.options || pending.options
        const nextTurnId = m.nextTurnId || pending.nextTurnId
        const weAreChallenger = action.myId === m.challengerId
        const opponentId = weAreChallenger ? m.challengeeId : m.challengerId
        const opponentCustom = weAreChallenger
          ? m.custom || {}
          : pending.custom || {}
        const opponentName = weAreChallenger
          ? pending.recipientName
          : pending.challengerName
        delete C[id]
        return {
          ...state,
          challenges: C,
          currentMatch: {
            tableId: m.tableId,
            ruleType: m.ruleType,
            options,
            isFirst:
              nextTurnId === m.challengerId || nextTurnId === m.challengeeId
                ? nextTurnId === action.myId
                : m.challengerId === action.myId,
            opponentId,
            opponentName,
            opponentCustom,
          },
        }
      } else if (m.type === "decline") {
        if (C[m.challengeeId])
          C[m.challengeeId] = { ...C[m.challengeeId], status: "declined" }
      } else if (m.type === "cancel") {
        delete C[other(m)]
      }
      return { ...state, challenges: C }
    }
    case "CHALLENGE_DISMISS":
      delete C[action.payload]
      return { ...state, challenges: C }
    default:
      return state
  }
}

/**
 * Returns an emoji and title based on origin or ruleType.
 * @param {string} origin
 * @param {string} ruleType
 * @param {string} status
 * @param {Record<string, string|number|boolean>} options
 */
export function getEmoji(
  origin = "",
  ruleType = "",
  status = "",
  options = {},
  arenaId = undefined
) {
  const ruleMap = {
    bot: { emoji: "🤖", title: "bot" },
    nineball: { emoji: "⑨", title: "nineball" },
    eightball: { emoji: "🎱", title: "eightball" },
    snooker: { emoji: "🔴", title: "snooker" },
    threecushion: { emoji: "③", title: "threecushion" },
    sagu: { emoji: "④", title: "sagu" },
    reveal: { emoji: "\u{1F0A1}", title: "reveal" },
    snes: { emoji: "👔", title: "snes" },
    libre: { emoji: "Ⓛ", title: "libre" },
  }

  const mapped = ruleMap[ruleType]
  const isMini = ["5", "6"].includes(String(options?.tableSize))
  const isFreeaim = Boolean(options?.freeaim)
  const decorate = (result) => {
    if (!isMini && !isFreeaim) return result
    const emoji = result.emoji + (isMini ? "🍼" : "") + (isFreeaim ? "⌖" : "")
    const title = [isMini && "mini", isFreeaim && "freeaim"]
      .filter(Boolean)
      .join(" ")
    return { emoji, title }
  }

  // Arena presence takes precedence over the normal game status.
  if (arenaId) return { emoji: "⚔️", title: "arena" }

  // 1. Check user status first
  if (status === "spectating") return { emoji: "🔭", title: "spectator" }
  if (status === "playing")
    return decorate(mapped ?? { emoji: "🎮", title: "playing" })
  if (status === "available" && ruleType === "replay")
    return { emoji: "👀", title: "replay" }

  if (mapped) {
    if (origin.includes("veli"))
      return decorate({ emoji: "🎓", title: "study" })
    if (origin.includes("github"))
      return decorate({ emoji: mapped.emoji + "🐙", title: "github" })
    if (origin.includes("localhost"))
      return decorate({ emoji: mapped.emoji + "🏠", title: "localhost" })
    return decorate(mapped)
  }

  if (ruleType.includes("-bot")) {
    const botmap = ruleMap[ruleType.replace("-bot", "")]
    if (botmap) return decorate({ emoji: botmap.emoji + "🤖", title: "bot" })
  }

  if (ruleType.includes("-exam")) {
    const exammap = ruleMap[ruleType.replace("-exam", "")]
    if (exammap) return decorate({ emoji: exammap.emoji + "📜", title: "exam" })
  }

  if (ruleType.includes("-speedrun")) {
    const speedmap = ruleMap[ruleType.replace("-speedrun", "")]
    if (speedmap)
      return decorate({ emoji: speedmap.emoji + "👟", title: "speedrun" })
  }

  if (ruleType.includes("-club")) {
    const clubmap = ruleMap[ruleType.replace("-club", "")]
    if (clubmap)
      return decorate({ emoji: clubmap.emoji + "\u{1F9ED}", title: "club" })
  }

  // Korean map pages: show a compass in the lobby.
  if (ruleType.includes("kmap"))
    return decorate({ emoji: "\u{1F9ED}", title: "kmap" })

  // Map pages and map challenges: keep the underlying rule's icon and add the compass,
  // e.g. `threecushion-map` -> ③🧭, or a bare `map` (the map page itself) -> 🧭.
  if (ruleType.includes("map")) {
    const maprule = ruleMap[ruleType.replace("map", "").replace(/-$/, "")]
    return decorate({
      emoji: (maprule ? maprule.emoji : "") + "\u{1F9ED}",
      title: "map",
    })
  }

  // The food challenge, spotted by the `eat` suffix the way the map uses `-club`:
  // keep the underlying rule's icon and add the bowl of noodles, e.g. `sagu-eat`
  // -> ④🍜, or a bare `eat` (the challenge page itself) -> 🍜.
  if (ruleType.includes("eat")) {
    const eatrule = ruleMap[ruleType.replace("eat", "").replace(/-$/, "")]
    return decorate({
      emoji: (eatrule ? eatrule.emoji : "") + "🍜",
      title: "eat",
    })
  }

  // 2. Check origin patterns

  if (origin.startsWith("/") || origin.includes("workers"))
    return { emoji: "👤", title: "vercel" }
  if (origin.includes("github")) return { emoji: "🐙", title: "github" }
  if (origin.includes("vercel")) return { emoji: "👥", title: "vercel" }
  if (origin.includes("localhost")) return { emoji: "🏠", title: "localhost" }

  return ruleMap[ruleType] ?? { emoji: "🎮", title: "external" }
}

export const flag = (code) => {
  if (code === "BOT") return { emoji: "🤖", title: "BOT" }
  if (!code) return { emoji: "🌐", title: "" }
  const upper = code.toUpperCase()
  const emoji = [...upper]
    .map((c) => String.fromCodePoint(0x1f1e6 - 65 + c.charCodeAt(0)))
    .join("")
  return { emoji, title: upper }
}

const BASE = _localhost
  ? `http://${window.location.hostname}:8080/`
  : "https://billiards.tailuge.workers.dev/"
const appendOptions = (url, options) =>
  options
    ? Object.entries(options).reduce(
        (u, [k, v]) => u + `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`,
        url
      )
    : url

// Recursively flatten a customisation object into dot-notation URL params.
// { cue: { colour: 'red', length: '57' }, skin: 'blue' } →
//   custom.cue.colour=red&custom.cue.length=57&custom.skin=blue
const flattenCustom = (obj, prefix, out) => {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix
      ? `${prefix}.${encodeURIComponent(k)}`
      : encodeURIComponent(k)
    if (v && typeof v === "object" && !Array.isArray(v)) {
      flattenCustom(v, key, out)
    } else if (v !== undefined && v !== null) {
      out.push(`${key}=${encodeURIComponent(v)}`)
    }
  }
  return out
}

export const appendCustom = (url, custom, prefix) =>
  custom && typeof custom === "object"
    ? flattenCustom(custom, prefix, []).reduce((u, p) => u + `&${p}`, url)
    : url

export const soloUrl = (g, userId, userName, lod, flip, custom) => {
  if (g.absolute) return g.url
  let url = g.url
    ? `${g.url}?userId=${encodeURIComponent(userId)}&userName=${encodeURIComponent(userName)}&lod=${lod}`
    : `${BASE}?ruletype=${g.ruletype}&userId=${encodeURIComponent(userId)}&userName=${encodeURIComponent(userName)}&lod=${lod}`
  if (_localhost) {
    url += `&lobbyUrl=${WS_SERVER}`
  }
  if (flip) url += "&flip=true"
  url = appendCustom(url, custom, "custom")
  return g.url ? url : appendOptions(url, g.options)
}

export const gameUrl = ({
  tableId,
  userId,
  userName,
  ruleType,
  isFirst,
  options,
  localOptions,
  bot,
  lod,
  flip,
  custom,
  opponent,
}) => {
  let url =
    `${BASE}?websocketserver=${WS_SERVER}` +
    `&userName=${encodeURIComponent(userName)}&userId=${userId}&ruletype=${ruleType}`
  if (!bot) url += `&tableId=${tableId}`
  if (isFirst) url += "&first=true"
  if (bot) url += `&bot=${encodeURIComponent(bot)}`
  if (lod !== undefined) url += `&lod=${lod}`
  if (flip) url += "&flip=true"
  url = appendOptions(url, options)
  url = appendOptions(url, localOptions)
  url = appendCustom(url, custom, "custom")
  if (opponent?.userId) {
    url += `&opponent.userId=${encodeURIComponent(opponent.userId)}&opponent.userName=${encodeURIComponent(opponent.userName || "")}`
    url = appendCustom(url, opponent.custom, "opponent.custom")
  }
  return url
}

export const spectateUrl = ({
  tableId,
  userId,
  userName,
  ruleType,
  options,
}) => {
  const url =
    `${BASE}?websocketserver=${WS_SERVER}` +
    `&tableId=${tableId}&userName=${encodeURIComponent(userName)}&userId=${userId}&ruletype=${ruleType}&spectator=true`
  return appendOptions(url, options)
}

// `card` is the card's display name (its text in the deck list, e.g. "BoA"). The game
// carries it into the match result it uploads, so a finished reveal can be announced in
// the lobby's recent matches as "<player> 🔓 <card>" alongside the rule icon.
export const revealGameUrl = ({
  imageUrl,
  userId,
  userName,
  lod,
  flip,
  rating,
  stars,
  card,
  custom,
}) => {
  const normalizedRating = Math.min(
    1,
    Math.max(0, Number.isFinite(rating) ? rating : 0)
  )
  // Rank fraction (0-1) -> 1-15 reds, the most a snooker table holds.
  const reds = Math.min(15, Math.max(1, Math.round(normalizedRating * 15)))
  const starRating =
    stars ?? Math.min(5, Math.max(1, Math.ceil(normalizedRating * 5)))
  let url = `${BASE}?ruletype=reveal&image=${encodeURIComponent(imageUrl)}&userId=${encodeURIComponent(userId)}&userName=${encodeURIComponent(userName)}&lod=${lod}&reds=${reds}`
  if (card) url += `&card=${encodeURIComponent(card)}`
  if (starRating === 1) {
    url += "&tableSize=6"
  } else if (starRating === 2) {
    url += "&tableSize=6&freeaim=true"
  } else if (starRating === 5) {
    url += "&freeaim=true"
  }
  if (_localhost) url += `&lobbyUrl=${WS_SERVER}`
  if (flip) url += "&flip=true"
  url = appendCustom(url, custom, "custom")
  return url
}

/**
 * Replay link for a completed Pot & Reveal game.
 *
 * On success the game returns the whole-game replay state as `?state=` (a crushed,
 * URI-encoded replay) alongside `?image=`. Store that state on the card and rebuild the
 * same link the game itself uses for replays:
 *
 *   https://billiards.tailuge.workers.dev/?ruletype=reveal&state=<state>
 *
 * `imageUrl` is echoed as well so the game can re-render the hidden picture during playback.
 * Returns '' when there is no state, so callers can fall back (Wikipedia link, muted icon).
 */
export const revealReplayUrl = ({ imageUrl, state }) => {
  if (!state) return ""
  let url = `${BASE}?ruletype=reveal&state=${encodeURIComponent(state)}`
  if (imageUrl) url += `&image=${encodeURIComponent(imageUrl)}`
  return url
}

// A share sheet the OS never answered — a dismissed one on some iOS versions — stays open
// inside the browser, and the next navigator.share() is then refused with InvalidStateError.
// Hold sharing off only while that sheet can still be open: a fixed window, because a promise
// that never settles would otherwise keep the clipboard path in place for the rest of the
// session. A page that comes back into view has left the sheet, so that clears it at once.
const SHARE_GUARD_MS = 60 * 1000
let shareOpenUntil = 0

// Ask the browser whether it can share this data. `navigator.canShare` answers that directly,
// where a user-agent test missed an iPad (it sends a desktop Mac user agent) and skipped the
// sheet on desktop browsers that can share. A browser without canShare falls back to whether
// it has share at all.
const canShare = (data) => {
  if (typeof navigator.canShare === "function") {
    try {
      return Boolean(navigator.canShare(data))
    } catch {
      return false
    }
  }
  return typeof navigator.share === "function"
}

// Whether a share sheet can open for this link now: the browser can share it, and no earlier
// sheet is still counted as open.
export const canShareSheet = (
  data = { title: document.title, url: location.href }
) => canShare(data) && Date.now() >= shareOpenUntil

if (typeof document !== "undefined") {
  // Visible again means the sheet is gone, so the next tap may share at once.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) shareOpenUntil = 0
  })
}

// Copy a link, in the outcome shape the callers read.
export const copyLink = (url) =>
  navigator.clipboard
    ? navigator.clipboard.writeText(url).then(
        () => ({ outcome: "copied", error: null }),
        (error) => ({ outcome: "dismissed", error })
      )
    : Promise.resolve({ outcome: "dismissed", error: { name: "NoClipboard" } })

// Share a link the same way the settings panel does: hand off to the OS share sheet where the
// browser can share it, otherwise copy to the clipboard. Resolves to { outcome, error } so the
// caller can show its own feedback: 'shared', 'copied', 'blocked' (user gesture expired before
// navigator.share ran) or 'dismissed'. `error` is the browser's failure, which names the reason
// — a phone has no console to read it in. A share still counted as open gets the clipboard,
// which always works.
export const shareOrCopy = (url, title = document.title) => {
  const data = { title, url }
  if (!canShareSheet(data)) return copyLink(url)
  shareOpenUntil = Date.now() + SHARE_GUARD_MS
  let shared
  try {
    shared = navigator.share(data)
  } catch (error) {
    shareOpenUntil = 0
    return Promise.resolve({ outcome: "blocked", error })
  }
  return shared
    .then(() => ({ outcome: "shared", error: null }))
    .catch((error) => ({
      outcome: error?.name === "NotAllowedError" ? "blocked" : "dismissed",
      error,
    }))
    .finally(() => {
      shareOpenUntil = 0
    })
}

// Ask the scoreboard shortener (same service as ../billiards/src/utils/shorten.ts) for a short
// link. It stores the query string and re-attaches it to the billiards game host, so pass a
// game URL (?ruletype=…&state=…). Falls back to `url` when the call fails.
export const shortenUrl = async (url) => {
  try {
    const response = await fetch(`${SCOREBOARD_URL}/api/shorten`, {
      method: "POST",
      mode: "cors",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: new URL(url).search }),
    })
    const data = await response.json()
    return data.shortUrl || url
  } catch (e) {
    console.error("reveal: could not shorten url", url, e)
    return url
  }
}

export const RULE_LABELS = {
  eightball: "Eight Ball",
  nineball: "Nine Ball",
  snooker: "Snooker",
  threecushion: "Three Cushion",
  "threecushion:traditional": "Three Cushion (Traditional)",
  sagu: "Sagu",
  libre: "Libre",
}
/** Map a raw ruleType id to its English dictionary key (falls back to the raw id). */
export const ruleLabel = (rule) => RULE_LABELS[rule] ?? rule
const RULE_ASSETS = {
  eightball: "eightball",
  snooker: "snooker",
  threecushion: "threecushion",
  "threecushion:traditional": "threecushion",
  nineball: "nineball",
  sagu: "sagu",
  libre: "libre",
}
const RULE_EMOJI = {
  eightball: "🎱",
  snooker: "🔴",
  threecushion: "③",
  nineball: "⑨",
  sagu: "④",
}
// The rule icons live in one folder at the site root, while the standalone game
// pages sit one level down (`/challenge/`, `/map/`, `/reveal/`). A bare
// `assets/…` resolves against the page's own URL there, so the browser asked
// for `/challenge/assets/sagu.png` and the icon was missing. Resolve the folder
// from the page's depth instead: root pages get `assets/…`, a page in its own
// directory gets `../assets/…`, and a nested copy keeps working too.
const assetUrl = (file) => {
  const path =
    typeof location === "undefined"
      ? ""
      : location.pathname.replace(/[^/]*$/, "")
  const depth = path.split("/").filter(Boolean).length
  return `${"../".repeat(depth)}assets/${file}`
}
const RULE_SUFFIXES = {
  "-club": "\u{1F9ED}",
  "-bot": "🤖",
  "-exam": "📜",
  "-speedrun": "👟",
}
export const ruleIcon = (rule) => {
  if (rule === "reveal")
    return html`<span title="reveal" aria-label="reveal">🂡</span>`
  for (const [suffix, badge] of Object.entries(RULE_SUFFIXES)) {
    if (rule.endsWith(suffix)) {
      const base = rule.slice(0, -suffix.length)
      const emoji = RULE_EMOJI[base]
      if (emoji)
        return html`<span title="${rule}" aria-label="${rule}"
          >${emoji}${badge}</span
        >`
    }
  }
  const name = RULE_ASSETS[rule]
  return name
    ? html`<img
        src=${assetUrl(`${name}.png`)}
        alt="${rule}"
        title="${rule}"
        width="18"
        height="18"
        style="vertical-align:middle"
      />`
    : html`🎱`
}

/**
 * Renders the game icon and the relevant Arena game-option indicators.
 * Table sizes are received as strings in the existing Arena options payload.
 */
export const arenaGameIcon = (rule, options = {}) =>
  html`<span title="${rule}">
    ${ruleIcon(rule)}${options?.freeaim ? "⌖" : ""}${Number(options?.tableSize) < 10 ? "🍼" : ""}
  </span>`

export const renderTrophy = (i) => ["🏆", "🥈", "🥉", "🎖️"][i] ?? ""

// Text shown in the small red badge on a game/rule icon.
// `freeaim` is rendered as a symbol rather than the literal "true".
// Uses ⊕ (circled plus) instead of ⌖ because it renders larger/clearer at small sizes.
export const badgeText = (options) =>
  options?.freeaim ? "⊕" : Object.values(options || {})[0]

export const replayUrl = (base, userId, userName) =>
  `${base}&userId=${encodeURIComponent(userId)}&userName=${encodeURIComponent(userName)}`
