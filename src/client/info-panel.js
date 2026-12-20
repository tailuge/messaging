import { html } from "lit"
import { INFO_PANEL_STYLES } from "./styles.js"
import {
  SCOREBOARD_URL,
  API_BASE,
  timeAgo,
  flag,
  ruleIcon,
  ruleLabel,
  renderTrophy,
  replayUrl,
  isVercel,
} from "./utils.js"
import { userStore } from "./user-store.js"
import { I18nElement, i18n } from "./i18n.js"
import "./replay-button.js"
// The trophy cabinet is hidden in the panel for now; the top bar still shows the
// current user's trophies. Uncomment this import and the markup below to restore
// it.
// import "./cabinate.js"
import "./motd-panel.js"

// The replay pill shows only a play icon, so it needs a text alternative: without
// one every pill is an unnamed "link" in a screen reader's link list, and the
// different match URLs look like identical links with different destinations.
// The name has to be unique too (axe identical-links-same-purpose, WCAG 2.4.9):
// the same pairing can be replayed at the same score, and the Ago column is too
// coarse to separate them, so name the kick-off time instead.
// The HiScore caption names the rule beside its icon, so the tables are told
// apart at a glance. The caption keeps only the first word ("Three Cushion"
// reads "Three") to fit six tables across. The traditional three-cushion variant
// reads "Traditional": the icon already says three cushion.
const hiscoreTitle = (rule) =>
  rule === "threecushion:traditional"
    ? "Traditional"
    : ruleLabel(rule).split(" ")[0]

const kickoff = (ts) =>
  new Date(ts).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  })

const replayLabel = (m) => {
  const score = (v) => (v != null ? ` ${v}` : "")
  return (
    `Replay ${m.ruleType} match: ${m.winner}${score(m.winnerScore)}` +
    (m.loser ? ` vs ${m.loser}${score(m.loserScore)}` : "") +
    `, ${kickoff(m.timestamp)}`
  )
}

// A map challenge can name the hall it was played for: the game adds an optional `club`
// to the result it uploads, holding the hall's own name (e.g. ビリヤード山手) rather than
// an id. On those rows the compass replaces the rule icon rather than sitting beside it -
// the run is a three-cushion game at one hall, so the map symbol says something the ball
// does not. Older rows have no `club` and keep the plain rule icon.
const ruleCell = (m) =>
  typeof m.club === "string" && m.club
    ? html`<span
        role="img"
        title="Map challenge at ${m.club}"
        aria-label="Map challenge at ${m.club}"
        >\u{1F9ED}</span
      >`
    : ruleIcon(m.ruleType)

// The hall's name rides with the player who made the run, read as "player @ club" -
// the pairing the game paints on the hall's wall plaque. Only the winner carries it: a
// club challenge is a solo race to the target, so there is no second player.
const clubTag = (m) =>
  typeof m.club === "string" && m.club ? ` @ ${m.club}` : ""

// The @ in the row is the way into ./map/: tapping it opens the hall directory in the
// same tab, so a visitor wondering where a club is can go and look. Same tab on purpose,
// like the card lock - the map is a continuation of the lobby, not a side excursion.
const clubLink = (m) =>
  typeof m.club === "string" && m.club
    ? html` <a
          class="club-link"
          href="./map/"
          title="Show ${m.club} on the map"
          aria-label="Show ${m.club} on the map"
          >@</a
        >
        ${m.club}`
    : ""

// A reveal game names the card it unlocked on its launch link (`card=<name>`), and the game
// carries that name into the result it uploads. Those rows read "player 🔓 card", so a
// lobby visitor can see which picture a player just revealed without leaving the page.
const cardTag = (m) =>
  typeof m.card === "string" && m.card ? ` 🔓 ${m.card}` : ""

// The lock is also the way into the reveal gallery: tapping it opens ./reveal/ in the
// same tab, so a visitor drawn in by the card name can go and play for it. Same tab on
// purpose - it is a continuation of the lobby, not a side excursion.
const cardLock = (m) =>
  typeof m.card === "string" && m.card
    ? html` <a
          class="card-lock"
          href="./reveal/"
          title="Open the reveal gallery"
          aria-label="Open the reveal gallery"
          >🔓</a
        >
        ${m.card}`
    : ""

// The Match column is capped at 8rem and ellipsises, which a Japanese hall name (or a
// long card name) will overflow, so club/card rows carry the whole pairing in a title.
// Rows with neither keep their plain text, which fits.
const matchText = (m) => {
  const score = (v) => (v != null ? ` (${v})` : "")
  return (
    m.winner +
    cardTag(m) +
    clubTag(m) +
    score(m.winnerScore) +
    (m.loser ? ` vs ${m.loser}${score(m.loserScore)}` : "")
  )
}

class InfoPanel extends I18nElement {
  static styles = INFO_PANEL_STYLES
  connectedCallback() {
    super.connectedCallback()
    if (isVercel) {
      this.classList.add("loaded")
      return
    }
    // Hold the reveal until Exo is available. With font-display: swap the
    // fallback face is painted first, and swapping it in afterwards re-measures
    // the HiScore tables - on a narrow screen that is enough to re-wrap one
    // onto its own row.
    const fontsReady = this._fontsReady()
    const reveal = () =>
      fontsReady.then(() => {
        this.classList.add("loaded")
        this.requestUpdate()
      })
    fetch(`${API_BASE}/api/summary`, { mode: "cors" })
      .then((r) => r.json())
      .then((d) => {
        this._data = d
        reveal()
      })
      .catch(() => {
        this._err = true
        reveal()
      })
  }

  // Resolves once the two Exo weights the panel uses have been fetched; never
  // rejects, so a font failure cannot leave the panel hidden.
  _fontsReady() {
    const fonts = document.fonts
    if (!fonts?.load) return Promise.resolve()
    return Promise.all([
      fonts.load("200 1rem 'Exo'"),
      fonts.load("600 1rem 'Exo'"),
    ]).catch(() => {})
  }
  render() {
    if (isVercel)
      return html`<span class="loading"
        >We have moved
        <a href="https://billiards.tailuge.workers.dev/lobby"
          >Play online here</a
        ></span
      >`
    // The trophy cabinet is hidden for now, so the HiScore group takes the whole
    // top row, the message of the day spans the width under it, and the bottom
    // row (match history, rankings) still spans the full panel width.
    return html` <div class="top-row">
        <div class="group hiscores">
          <div class="group-body">${this._hiscores()}</div>
        </div>
      </div>
      <div class="group motd-row"><motd-panel></motd-panel></div>
      ${this._bottomRow()}`
  }

  // HiScore tables only: eightball is excluded from the panel, since the
  // summary's HiScore list is pinned and does not carry it.
  _hiscores() {
    if (this._err)
      return html`<span class="loading">Could not load scores.</span>`
    if (!this._data)
      return html`<span class="loading">Connecting to server…</span>`
    const { hiscores } = this._data
    const hiscoreGames = Object.keys(hiscores).filter(
      (game) => game !== "eightball"
    )
    return hiscoreGames.map(
      (game) => html`
        <div class="tbl">
          <table>
            <caption>
              <a
                href="${SCOREBOARD_URL}/leaderboard"
                target="_blank"
                rel="noopener nofollow"
                style="font-weight:200;font-size:0.75rem"
                >${ruleIcon(game)} ${hiscoreTitle(game)}</a
              >
            </caption>
            <tr>
              <th>Name</th>
              <th></th>
            </tr>
            ${hiscores[game].slice(0, 4).map(
              (s, i) =>
                html`<tr>
                  <td>${renderTrophy(i)} ${s.name}</td>
                  <td>
                    <replay-button
                      url="${replayUrl(`${SCOREBOARD_URL}/api/rank/${s.id}?ruletype=${game}&lod=${userStore.lod}`, userStore.clientId, userStore.userName)}"
                      label="${s.score}"
                      .ariaLabel=${`Replay ${game} HiScore #${i + 1}: ${s.name} ${s.score}`}
                    ></replay-button>
                  </td>
                </tr>`
            )}
          </table>
        </div>
      `
    )
  }

  // Nothing to show under the HiScores until the summary has loaded.
  _bottomRow() {
    if (this._err || !this._data) return ""
    const { topPlayers, recentMatches } = this._data
    // One Rankings table per rule with an ELO hash. Keyed off topPlayers rather
    // than hiscores: the summary fetches HiScores only for the rules that have a
    // table above, but every rule still has rankings. The server already trims
    // each list to the rows below.
    const games = Object.keys(topPlayers)
    return html` <div class="bottom-row">
      <div class="group recent">
        <div class="group-body">
          <div class="tbl">
            <table>
              <tr>
                <th>Rule</th>
                <th>Match</th>
                <th>Ago</th>
                <th class="city-col">City</th>
                <th></th>
              </tr>
              ${recentMatches.map(
                (m) =>
                  html`<tr>
                    <td>${ruleCell(m)}</td>
                    <td title="${clubTag(m) || cardTag(m) ? matchText(m) : ""}">
                      ${m.arenaId ? "⚔️" : ""}${m.loser ? (m.tableSize != null && m.tableSize < 10 ? "🍼" : "🎖️") : ""}${m.freeaim === true ? "⌖" : ""}${m.berserk === true || m.berserk === "true" ? "🚀" : ""}${m.winner}${cardLock(m)}${clubLink(m)}${m.winnerScore != null ? html`<span class="score">(${m.winnerScore})</span>` : ""}${m.loser ? html` vs ${m.loser}${m.loserScore != null ? html`<span class="score">(${m.loserScore})</span>` : ""}` : ""}
                    </td>
                    <td class="ago">${timeAgo(m.timestamp)}</td>
                    <td class="city-col">${m.locationCity ?? ""}</td>
                    <td class="replay-col">
                      <replay-button
                        prefix="${flag(m.locationCountry).emoji}"
                        prefixTitle="${flag(m.locationCountry).title}"
                        .ariaLabel=${replayLabel(m)}
                        url="${replayUrl(`${SCOREBOARD_URL}/api/match-replay?id=${m.id}&lod=${userStore.lod}`, userStore.clientId, userStore.userName)}"
                      ></replay-button>
                    </td>
                  </tr>`
              )}
            </table>
          </div>
        </div>
      </div>
      <div class="group top-players">
        <div class="group-body">
          ${games.map(
            (game) => html`
              <div class="tbl">
                <table>
                  <caption>
                    <a
                      href="${SCOREBOARD_URL}/elo"
                      target="_blank"
                      rel="noopener nofollow"
                      >${ruleIcon(game)}
                      <span style="font-size:0.75rem;font-weight:200"
                        >${i18n.t("Rankings")}</span
                      ></a
                    >
                  </caption>
                  <tr>
                    <th>Name</th>
                    <th>Score</th>
                  </tr>
                  <!-- A player can lead several rules, which repeats the trophy and
                                      name in each table, so the link name carries the rule too.
                                      Score is the Glicko rating itself. The server sorts these
                                      rows by conservative rating (rating - 2*RD after inactivity
                                      decay), so the scores shown are not necessarily descending. -->
                  ${topPlayers[game].slice(0, 4).map(
                    (p, i) =>
                      html`<tr>
                        <td>
                          <a
                            href="${SCOREBOARD_URL}/player/${encodeURIComponent(p.name)}?ruleType=${game}"
                            rel="nofollow"
                            aria-label="${renderTrophy(i)} ${p.name}, ${game} rankings"
                            >${renderTrophy(i)} ${p.name}</a
                          >
                        </td>
                        <td>${Math.round(p.rating)}</td>
                      </tr>`
                  )}
                </table>
              </div>
            `
          )}
        </div>
      </div>
    </div>`
  }
}

customElements.define("info-panel", InfoPanel)
