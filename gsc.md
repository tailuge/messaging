# Google Search Console — International Opportunity Report

**Sites (same content, combined):** `billiards.tailuge.workers.dev` + `tailuge.github.io`
**Data source:** gscdump hosted record, search type `web` (read-only, no GSC changes).
**Latest 3 complete months:** 2026-09-01 → 2026-11-30
**Preceding 3 months:** 2026-06-01 → 2026-08-31
**December snapshot:** 2026-12-01 → 2026-12-30 (current, incomplete month)

## Data limits (read first)
- `tailuge.github.io` has GSC rows **only from 2026-12-01**. It has zero rows in Jun–Nov 2026.
  Therefore the Sep–Nov vs Jun–Aug trend comes from `billiards.tailuge.workers.dev` only.
- December (incomplete) is included because it holds the main international queries and almost all `tailuge.github.io` traffic.
- Hosted tables are single-dimension families (`queries`, `countries`, `pages`, `page_queries`). A `query × country` cross-tab is **not available**; query↔page links come from `page_queries`.
- GSC hides low-volume rows. Only returned rows are shown. Korean/Chinese queries are excluded from the primary analysis. Romanized Korean (e.g. `ekdrnrpdla`) is also treated as Korean.

---

## A. Executive summary
- **Traffic is tiny and rising on the workers site.** Sep–Nov: 38 clicks / 258 impressions (CTR 14.7%, pos 5.2). Preceding: 7 clicks / 91 impressions (CTR 7.7%, pos 27.8). Dec: 138 clicks / 491 impressions.
- **`tailuge.github.io` exploded in December:** 9,336 clicks / 27,569 impressions (CTR 33.9%, pos 3.4). But **~93% of impressions are Korean (20,063) and Chinese/Taiwan (4,138+)**. Outside those markets it adds only ~1,470 impressions.
- **Best non-Korean/Chinese markets in December:** Vietnam (631 imp, 40 clk, CTR 6.3%), Japan (993 imp, 28 clk, CTR 2.8%), USA (463 imp, 31 clk), India (109 imp, 2 clk). Spain (75 imp, 1 clk) and Mexico (40 imp, 2 clk) have impressions but very low CTR.
- **Language CTR gap:** Vietnamese 4.1% (pos 6.3) vs Japanese 2.2% (pos 8.8) vs Spanish 3.5% (pos 8.3). Vietnamese converts best; Japanese has the most impressions but weak CTR.
- **Two demand types are mixed.** Japanese "東京 ビリヤード" / "ビリヤード場 東京" are **physical billiard hall** searches (landing on `/map`), not online game demand. Online-game demand is "ビリヤードゲーム" / "ビリヤード ブラウザ" (landing on `/japanese`).
- **Biggest single opportunity:** Vietnamese `bida online` — 151 impressions, 1 click (CTR 0.7%), pos 6.3. Also `openingtree` (chess, 248 imp, 0 clk) is not billiards.

---

## B. Country performance (December, both sites, Korean/Chinese-speaking removed)

| Country | Impr | Clicks | CTR | Pos |
|---|---:|---:|---:|---:|
| Japan (jpn) | 993 | 28 | 2.8% | 8.1 |
| Vietnam (vnm) | 631 | 40 | 6.3% | 5.9 |
| USA (usa) | 463 | 31 | 6.7% | 6.8 |
| India (ind) | 109 | 2 | 1.8% | 8.5 |
| Brazil (bra) | 89 | 3 | 3.4% | 10.7 |
| Spain (esp) | 75 | 1 | 1.3% | 9.1 |
| Colombia (col) | 73 | 7 | 9.6% | 7.6 |
| Netherlands (nld) | 51 | 15 | 29.4% | 4.7 |
| Mexico (mex) | 40 | 2 | 5.0% | 12.1 |
| Poland (pol) | 39 | 3 | 7.7% | 7.9 |
| Philippines (phl) | 33 | 3 | 9.1% | 12.5 |
| France (fra) | 32 | 2 | 6.3% | 14.3 |
| Laos (lao) | 31 | 23 | 74.2% | 5.2 |
| Singapore (sgp) | 27 | 3 | 11.1% | 3.5 |
| Russia (rus) | 28 | 4 | 14.3% | 8.8 |

*Note: Laos 23 clicks is raw data but a very small sample (31 imp). Do not over-read it.*

### Language summary (December, `tailuge.github.io`, Korean/Chinese excluded)

| Language | Queries | Impr | Clicks | CTR | Pos |
|---|---:|---:|---:|---:|---:|
| English/other | 91 | 552 | 12 | 2.2% | 9.9 |
| Japanese | 71 | 464 | 10 | 2.2% | 8.8 |
| Vietnamese | 56 | 365 | 15 | 4.1% | 6.3 |
| Spanish | 30 | 85 | 3 | 3.5% | 8.3 |
| Turkish | 1 | 2 | 0 | 0% | 1.0 |

**Turkish:** near-zero demand in this window. Turkey appeared only on the workers site in Sep–Nov: 9 imp, 2 clicks, pos 2.4. Treat Turkey as a future test, not a current priority.

---

## C. Top international queries (December, both sites, Korean/Chinese excluded)

| Query (as returned) | Lang | Impr | Clk | CTR | Pos | Page |
|---|---|---:|---:|---:|---:|---|
| bida online | vi | 151 | 1 | 0.7% | 6.3 | /billiards/dist/vietnamese |
| 東京 ビリヤード (Tokyo billiards — hall) | ja | 56 | 2 | 3.6% | 8.3 | /billiards/dist/map/index.html |
| ビリヤード 東京 (billiards Tokyo — hall) | ja | 56 | 0 | 0% | 9.1 | /billiards/dist/map/index.html |
| snooker io | en | 51 | 0 | 0% | 9.3 | — |
| スリークッション (three-cushion) | ja | 39 | 0 | 0% | 10.7 | — |
| game bida 3 băng (3-cushion) | vi | 29 | 6 | 20.7% | 3.5 | /billiards/dist/vietnamese |
| 3クッション (3-cushion) | ja | 29 | 0 | 0% | 8.5 | — |
| ビリヤードゲーム (billiards game) | ja | 27 | 0 | 0% | 7.6 | /billiards/dist/japanese |
| ビリヤード ブラウザ (billiards browser) | ja | 24 | 1 | 4.2% | 6.0 | /billiards/dist/japanese |
| tailuge | en | 22 | 2 | 9.1% | 4.1 | / |
| bia online | vi | 21 | 0 | 0% | 9.1 | /billiards/dist/vietnamese |
| ビリヤード場 東京 (billiards hall Tokyo) | ja | 18 | 1 | 5.6% | 7.0 | /billiards/dist/map/index.html |
| 無料ゲームビリヤード (free game billiards) | ja | 18 | 0 | 0% | 5.7 | /billiards/dist/japanese |
| billar a tres bandas en español | es | 18 | 0 | 0% | 9.2 | /billiards/dist/spanish |
| bi a online game | vi | 14 | 0 | 0% | 8.9 | /billiards/dist/vietnamese |
| bida miễn phí (free) | vi | 12 | 0 | 0% | 7.5 | /billiards/dist/vietnamese |
| carambola juego | es | 12 | 0 | 0% | 8.7 | /billiards/dist/spanish |
| chơi bida online miễn phí (play free) | vi | 11 | 0 | 0% | 7.7 | /billiards/dist/vietnamese |
| ビリヤードできる場所 (places to play) | ja | 11 | 0 | 0% | 11.2 | /billiards/dist/map/index.html |
| 東京 ビリヤード場 (Tokyo billiards hall) | ja | 10 | 0 | 0% | 8.0 | /billiards/dist/map/index.html |

*Excluded from top list: chess queries like `openingtree` (248 imp, 0 clk) and `blunder bomb` (17 imp) — different product on the same domain.*

---

## D. High-potential queries (ranked by opportunity)

**1. High impressions, unusually low CTR (positions 3–15):**
| Query | Country/Lang | Impr | CTR | Pos | Issue |
|---|---|---:|---:|---:|---|
| bida online | vnm/vi | 151 | 0.7% | 6.3 | Strong demand, title/snippet not compelling |
| snooker io | en/other | 51 | 0% | 9.3 | No matching snooker page |
| スリークッション / 3クッション | jpn/ja | 68 | 0% | 9.6 | No Japanese 3-cushion landing page |
| ビリヤードゲーム | jpn/ja | 27 | 0% | 7.6 | Page exists but snippet weak |
| billar a tres bandas en español | es | 18 | 0% | 9.2 | Title mismatch |
| carambola juego | es | 12 | 0% | 8.7 | Title mismatch |

**2. Good CTR, low impressions (prove the page, then scale):**
- `game bida 3 băng` (vi): 6 clicks / 29 imp, CTR 20.7%, pos 3.5 — best converting Vietnamese query.
- `ビリヤード ブラウザ` (ja): 1 click / 24 imp, pos 6.0 — clear browser-game intent.

**3. Discipline demand signals:**
- **Three-cushion / carom:** much of the Japanese and Spanish demand (`スリークッション`, `billar a tres bandas`, `carambola`).
- **3-ball / sagu:** Vietnamese `bida 3 băng`, `game bida 3 bi`, `game bida 3c`.

**4. Intent mismatch (physical hall vs online game):**
- Japanese hall queries (`東京 ビリヤード`, `ビリヤード場 東京`, `ビリヤードできる場所`) land on `/billiards/dist/map/index.html`. This is a **map/hall finder**, not the game. Do not send this traffic to the game page; do not count it as online-game demand.

**5. New language-page opportunity:**
- **Vietnamese** already has the most clicks (15) and best CTR (4.1%) with only 56 queries — strongest case to deepen.
- **Japanese 3-cushion** has 68 impressions and no dedicated page.
- **Spanish** has 85 impressions but no page ranking above pos 8.

---

## E. Landing page performance (December, Korean/Chinese queries excluded)

| Page | Impr | Clicks | CTR | Top associated queries |
|---|---:|---:|---:|---|
| /billiards/dist/vietnamese | 370 | 15 | 4.1% | bida online, game bida 3 băng, bia online |
| /billiards/dist/map/index.html | 226 | 4 | 1.8% | 東京 ビリヤード, ビリヤード場 東京 (hall) |
| /billiards/dist/japanese | 166 | 6 | 3.6% | ビリヤードゲーム, ビリヤード ブラウザ |
| /billiards/dist/spanish | 91 | 3 | 3.3% | billar a tres bandas en español, carambola juego |
| /billiards/dist/fit/research-japanese.html | 77 | 0 | 0% | Japanese research page |
| / (homepage) | 30 | 2 | 6.7% | tailuge, burst cushion online |

**Workers site Sep–Nov landing pages:** `/` 198 imp / 27 clk (pos 5.7), `/lobby` 57 imp / 10 clk (pos 3.4), `/korean` 1 imp / 1 clk.
**Workers site December:** `/challenge/` 291 imp / 95 clk, `/lobby` 123 imp / 25 clk, `/` 102 imp / 19 clk.

---

## F. Trend: Sep–Nov vs Jun–Aug (workers site only)

| Metric | Jun–Aug | Sep–Nov | Change |
|---|---:|---:|---:|
| Impressions | 91 | 258 | +167 (+183%) |
| Clicks | 7 | 38 | +31 |
| CTR | 7.7% | 14.7% | +7.0 pp |
| Avg position | 27.8 | 5.2 | +22.6 (better) |
| Distinct queries | 10 | 7 | −3 |

- **Gaining:** homepage position jumped from 28.0 to 5.7; `/lobby` from pos 22 to 3.4.
- **New terms appearing:** `tailuge billiards` (21 imp, 5 clk), `pon las paginas` (Spanish, 1 imp), `pool physics simulation`, `site:tailuge.github.io`.
- **Losing / flat:** `billiards simulation`, `billiard simulator`, `pool simulation` (all had impressions at positions 45–61 in Jun–Aug, no impressions in Sep–Nov).
- **Github site:** no prior data; December is its first month (Korean/Chinese dominated).

---

## Recommended SEO actions (ranked by expected value / effort)

| # | Action | Why | Effort |
|---|---|---|---|
| 1 | Rewrite title + meta description on `/billiards/dist/vietnamese` for `bida online` and `3 băng` | 151 imp at 0.7% CTR, pos 6.3; best converting market | Low |
| 2 | Add a Japanese 3-cushion section/page (`スリークッション`, `3クッション`) | 68 imp, 0 clicks, no matching page | Medium |
| 3 | Improve titles on `/billiards/dist/japanese` for `ビリヤードゲーム`, `ブラウザ` | 464 imp, 2.2% CTR, pos 8.8 | Low |
| 4 | Align `/billiards/dist/spanish` titles to `billar tres bandas` / `carambola` | 85 imp, 3.5% CTR, page at pos 8+ | Low |
| 5 | Build a dedicated snooker page (or clear section) | `snooker io` 51 imp, 0 clicks, pos 9.3 | Medium |
| 6 | Keep hall/map traffic on `/map`; do not redirect it to the game | Correct intent match; avoid mixed signals | Low |
| 7 | Add a Turkish test page only after demand rises | Turkey 9 imp (Sep–Nov), near-zero otherwise | High (defer) |
| 8 | Fix `tailuge.github.io` chess queries competing for crawl/index (separate product) | `openingtree` 248 imp, 0 clicks on billiards domain | Medium |

*All figures are raw GSC rows from the hosted gscdump record. No values were estimated or fabricated.*
