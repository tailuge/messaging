import { LitElement } from "lit"
import { isVercel } from "./utils.js"

// The random suffix is what separates ids that share a name prefix, and every unnamed
// player shares the `a` prefix, so its width is the whole collision budget for them:
// 4 chars is 36^4 = 1.68M ids per prefix, about a 0.07% clash chance across 50 anon ids.
const genId = (userName) => {
  const suffix = Math.random().toString(36).slice(2, 6)
  // Anonymous ids are `a` plus the random guid, e.g. `ak3f9`.
  if (!userName) return "a" + suffix
  const prefix = userName.slice(0, 4)
  const sep = /Tauri/i.test(navigator.userAgent) ? "-t-" : "-"
  return prefix + sep + suffix
}

// Anonymous ids are `a` followed by 4 base36 chars. Used to stop a named player from
// reusing an anonymous id stored in localStorage.
const isAnonId = (id) => /^a[0-9a-z]{4}$/.test(id)

// Anonymous identities are per tab. sessionStorage survives a reload and a
// same-tab navigation (lobby -> game -> lobby), while a new tab starts fresh so
// two lobby tabs don't collapse into a single presence row. Picking a name moves
// the player onto the localStorage id below; the anonymous id is dropped then.
const SESSION_ANON_KEY = "anonUserId"

// Storage can be unavailable (private modes, blocked site data); an id that
// cannot be stored simply isn't stable, which is the pre-existing behaviour.
const readSession = (key) => {
  try {
    return (sessionStorage.getItem(key) || "").trim()
  } catch {
    return ""
  }
}

const writeSession = (key, value) => {
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch {
    /* storage unavailable — the id just isn't kept */
  }
}

// A fresh player is named from their browser locale, so the default is a little more
// identifiable than plain "Anonymous" — e.g. Anon-EN for en-US, Anon-KR for ko-KR. The
// region subtag is preferred, falling back to the language. Not persisted: it re-derives
// on each load. Locale is only an approximation of country (an English browser in Germany
// yields EN), which is fine here.
//
// A few languages read better in their own script than as a region code, so Korean
// players see "Anon-한" rather than "Anon-KR".
const LOCALE_LABELS = { ko: "한" }

export const anonName = () => {
  const [lang, ...rest] = (
    navigator.languages?.[0] ||
    navigator.language ||
    "en"
  ).split("-")
  const label = LOCALE_LABELS[(lang || "").toLowerCase()]
  if (label) return `Anon-${label}`
  const region = rest.find((p) => /^[A-Za-z]{2}$/.test(p))
  const code = (region || lang || "en").toUpperCase().slice(0, 2)
  return `Anon-${code}`
}

// Generated names always start with "Anon" (case-sensitive). Used to tell whether the player
// has picked a name yet — e.g. before joining an Arena or tournament.
export const isAnonymousName = (name) => (name || "").slice(0, 4) === "Anon"

class UserStore extends EventTarget {
  constructor() {
    super()
    const p = new URLSearchParams(window.location.search)
    const urlId = (p.get("userId") || "").trim()
    const urlName = (p.get("userName") || "").trim()

    if (isVercel) {
      localStorage.removeItem("userId")
      localStorage.removeItem("userName")
      localStorage.removeItem("custom")
    }

    const storedId = (localStorage.getItem("userId") || "").trim()
    const storedName = (localStorage.getItem("userName") || "").trim()

    if (urlId.length > 2) {
      this.clientId = urlId
      this.isForcedId = true
    } else {
      const isTestHarness =
        window.self !== window.top &&
        (location.hostname === "localhost" ||
          location.hostname === "127.0.0.1") &&
        window.name.includes("-")

      if (isTestHarness) {
        this.clientId = window.name
        this.isForcedId = true
        if (!urlName) this.userName = window.name.split("-")[0]
      } else {
        const nameForPrefix = urlName || storedName || ""

        if (!nameForPrefix) {
          // No name yet: reuse this tab's anonymous id. localStorage still gets a
          // copy because active.html reads it directly to build spectate URLs.
          const sessionId = readSession(SESSION_ANON_KEY)
          this.clientId = sessionId.length > 2 ? sessionId : genId("")
          this.isForcedId = false
          if (this.clientId !== sessionId)
            writeSession(SESSION_ANON_KEY, this.clientId)
          if (this.clientId !== storedId)
            localStorage.setItem("userId", this.clientId)
        } else {
          const prefixMatch =
            storedId.split("-")[0].slice(0, 4) === nameForPrefix.slice(0, 4)
          this.clientId =
            storedId.length > 2 &&
            !storedId.startsWith("user-") &&
            !isAnonId(storedId) &&
            prefixMatch
              ? storedId
              : genId(nameForPrefix)
          this.isForcedId = false
          // A chosen name owns the localStorage id; drop the anonymous one so it
          // cannot resurface if the stored name later goes away.
          writeSession(SESSION_ANON_KEY, "")
          if (this.clientId !== storedId)
            localStorage.setItem("userId", this.clientId)
        }
      }
    }

    this.userName = urlName || this.userName || storedName || anonName()
    this.lod = localStorage.getItem("lod") || "4"
    this.flip = localStorage.getItem("flip") === "true"
    this.useProxy = localStorage.getItem("useProxy") === "true"
    try {
      this.custom = JSON.parse(localStorage.getItem("custom")) || {}
    } catch {
      this.custom = {}
    }

    // Pick up customisation changes written by other same-origin documents
    // (e.g. the cue picker in ./cue.html opened inside an iframe) without a reload.
    window.addEventListener("storage", (e) => {
      if (e.key === "custom") {
        try {
          this.custom = JSON.parse(e.newValue) || {}
        } catch {
          this.custom = {}
        }
        this.dispatchEvent(new Event("change"))
      }
    })

    console.log("UserStore identity:", this.userName, this.clientId)
  }

  setUseProxy(val) {
    this.useProxy = !!val
    localStorage.setItem("useProxy", this.useProxy)
    this.dispatchEvent(new Event("change"))
    window.location.reload()
  }

  set(clientId, userName) {
    this.clientId =
      clientId.trim().length > 2 ? clientId.trim() : genId(userName)
    this.userName = userName.trim()
    localStorage.setItem("userId", this.clientId)
    localStorage.setItem("userName", this.userName)
    this.dispatchEvent(new Event("change"))
  }

  setLod(val) {
    this.lod = val
    localStorage.setItem("lod", val)
    this.dispatchEvent(new Event("change"))
  }

  setFlip(val) {
    this.flip = !!val
    localStorage.setItem("flip", this.flip)
    this.dispatchEvent(new Event("change"))
  }

  getCustom() {
    return { ...this.custom }
  }

  setCustom(key, value) {
    this.custom = { ...this.custom, [key]: value }
    localStorage.setItem("custom", JSON.stringify(this.custom))
    this.dispatchEvent(new Event("change"))
  }
}

export const userStore = new UserStore()

export class StoreElement extends LitElement {
  connectedCallback() {
    super.connectedCallback()
    this._storeListener = () => this.requestUpdate()
    userStore.addEventListener("change", this._storeListener)
  }
  disconnectedCallback() {
    super.disconnectedCallback()
    userStore.removeEventListener("change", this._storeListener)
  }
}
