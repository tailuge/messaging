import { isAnonymousName } from "./user-store.js"

// The server counter that logUsage sends keeps daily totals only and returns no
// value to the page, so the every-tenth-visit schedule counts here instead.
const VISITS = "visits"

export const HINT_MS = 10000

// Count a lobby load by a player who has not picked a name. A named player
// counts nothing. A blocked storage throws, and 0 never passes the test.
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

// Show on the 10th, 20th, 30th counted visit — never before the 6th. The count
// comes from noteVisit, which stays at 0 for a named player.
export const shouldShowNameHint = (visits) => visits > 5 && visits % 10 === 0
