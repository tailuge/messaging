# Google Search Console — International Opportunity Report

**Sites (same content, combined):** `billiards.tailuge.workers.dev` + `tailuge.github.io`
**Data source:** gscdump hosted record, search type `web` (read-only, no GSC changes).
**Latest 3 complete months:** 2026-09-01 → 2026-11-30
**Preceding 3 months:** 2026-06-01 → 2026-08-31
**December snapshot:** 2026-12-01 → 2026-12-30 (current, incomplete month)

## Data limits (read first)
- **Never conclude that `xyz` and `xyz.html` should be unified.** They are already unified. When the gscdump shows both (for example `/billiards/dist/chinese` and `/billiards/dist/chinese.html`, or `/billiards/dist/vietnamese` and `/billiards/dist/vietnamese.html`), that split comes from external sites only. Do not report it as cannibalization and do not recommend a merge or redirect.
- `tailuge.github.io` has GSC rows **only from 2026-12-01**. It has zero rows in Jun–Nov 2026.
  Therefore the Sep–Nov vs Jun–Aug trend comes from `billiards.tailuge.workers.dev` only.
- December (incomplete) is included because it holds the main international queries and almost all `tailuge.github.io` traffic.
- Hosted tables are single-dimension families (`queries`, `countries`, `pages`, `page_queries`). A `query × country` cross-tab is **not available**; query↔page links come from `page_queries`.
- GSC hides low-volume rows. Only returned rows are shown. Korean/Chinese queries are excluded from sections A–F and covered in section G. Romanized Korean (e.g. `ekdrnrpdla`) is also treated as Korean.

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

## G. Korean and Chinese markets (December, both sites)

These two markets hold ~93% of `tailuge.github.io` December impressions. Tables are from the hosted gscdump record, 2026-12-01 → 2026-12-30, Web search.

### G1. Country performance (December)

| Country | Site | Impr | Clicks | CTR | Pos |
|---|---|---:|---:|---:|---:|
| Korea (kor) | tailuge.github.io | 20,063 | 8,783 | 43.8% | 2.6 |
| Korea (kor) | billiards.tailuge.workers.dev | 307 | 101 | 32.9% | 2.8 |
| Taiwan (twn) | tailuge.github.io | 4,138 | 367 | 8.9% | 4.0 |
| Taiwan (twn) | billiards.tailuge.workers.dev | 2 | 0 | 0% | 5.0 |
| Hong Kong (hkg) | tailuge.github.io | 70 | 3 | 4.3% | 6.8 |
| Hong Kong (hkg) | billiards.tailuge.workers.dev | 2 | 2 | 100% | 1.0 |
| China (chn) | tailuge.github.io | 42 | 2 | 4.8% | 5.5 |
| China (chn) | billiards.tailuge.workers.dev | 1 | 1 | 100% | 1.0 |

### G2. Top Korean queries (December, tailuge.github.io; 99 Hangul queries)

| Query (as returned) | Meaning | Impr | Clicks | CTR | Pos | Page |
|---|---|---:|---:|---:|---:|---|
| 당구게임 | billiards game | 6,485 | 3,338 | 51.5% | 2.0 | /billiards/dist/challenge/index.html |
| 당구 게임 | billiards game | 3,390 | 1,537 | 45.3% | 2.2 | /billiards/dist/challenge/index.html |
| 4구 당구 게임 | 4-ball billiards game | 1,378 | 513 | 37.2% | 2.3 | /billiards/dist/challenge/index.html |
| 4구 게임 | 4-ball game | 745 | 369 | 49.5% | 1.8 | /billiards/dist/challenge/index.html |
| 4구게임 | 4-ball game | 463 | 277 | 59.8% | 2.0 | /billiards/dist/challenge/index.html |
| 4구당구게임 | 4-ball billiards game | 407 | 139 | 34.2% | 2.3 | /billiards/dist/challenge/index.html |
| 4구 | 4-ball | 778 | 93 | 12.0% | 5.7 | /billiards/dist/challenge/index.html |
| 당구 4구 게임 | billiards 4-ball game | 181 | 82 | 45.3% | 1.9 | /billiards/dist/challenge/index.html |
| 4구 당구 무료 게임 | free 4-ball billiards game | 151 | 70 | 46.4% | 2.1 | /billiards/dist/challenge/index.html |
| 당구4구게임 | billiards 4-ball game | 113 | 63 | 55.8% | 2.5 | /billiards/dist/challenge/index.html |
| 4구 당구게임 | 4-ball billiards game | 131 | 56 | 42.7% | 1.9 | /billiards/dist/challenge/index.html |
| 4구 게임 사이트 | 4-ball game site | 122 | 39 | 32.0% | 1.8 | /billiards/dist/challenge/index.html |
| 당구게임 4구 | billiards game 4-ball | 98 | 39 | 39.8% | 1.8 | /billiards/dist/challenge/index.html |
| 무료 당구 게임 | free billiards game | 252 | 35 | 13.9% | 4.1 | /billiards/dist/challenge/index.html |
| 사구게임 / 사구 게임 | 4-ball game (sound-spelling) | 108 | 58 | 53.7% | 1.1 | /billiards/dist/challenge/index.html |
| 한국음식탐험 (with and without space) | Korean food exploration (unrelated) | 438 | 361 | 82.4% | 1.7 | /billiards/dist/challenge/index.html |

**Romanized Korean on the same page:** `ekdrnrpdla` (typed 당구게임) 271 imp / 162 clk, `ekdrn rpdla` 48 imp / 27 clk, `4rnrpdla` 9 imp / 4 clk. These are keyboard-typing forms of the Korean queries above.

**Workers site Korean queries (December, small):** `당구게임` 98 imp / 1 clk, `당구 게임` 45 imp / 2 clk, `4구 당구 게임` 11 imp / 0 clk, `4구 당구게임` 2 imp / 0 clk, `4구 게임` 2 imp / 0 clk. The workers site also ranks 1st–2nd for `한국 음식 탐험` (46 imp / 41 clk) and `한국음식탐험` (39 / 33).

### G3. Top Chinese/Taiwan queries (December, tailuge.github.io; 117 Han queries)

*Japanese Kanji queries that also contain Han characters (e.g. `東京 ビリヤード`) are excluded here; they belong to section C.*

| Query (as returned) | Meaning | Impr | Clicks | CTR | Pos | Page |
|---|---|---:|---:|---:|---:|---|
| 撞球遊戲 | billiards game | 2,184 | 175 | 8.0% | 3.5 | /chinese.html + /chinese |
| 撞球遊戲線上玩 | play billiards game online | 112 | 14 | 12.5% | 3.1 | /chinese.html + /chinese |
| 斯諾克遊戲 | snooker game | 79 | 31 | 39.2% | 4.9 | /chinese.html + /chinese |
| 線上斯諾克 | online snooker | 41 | 25 | 61.0% | 3.4 | /chinese.html + /chinese |
| 斯諾克線上玩 | play snooker online | 49 | 10 | 20.4% | 5.6 | /chinese.html + /chinese |
| 撞球線上 | billiards online | 54 | 7 | 13.0% | 3.6 | /chinese.html + /chinese |
| 撞球io / 撞球.io | billiards io | 36 | 11 | 30.6% | 2.7 | /chinese.html + /chinese |
| 線上撞球 | online billiards | 133 | 4 | 3.0% | 3.3 | /chinese.html + /chinese |
| 免費撞球遊戲 | free billiards game | 72 | 4 | 5.6% | 2.4 | /chinese.html + /chinese |
| 司諾克遊戲 | snooker game (alt spelling) | 61 | 4 | 6.6% | 5.7 | /chinese.html + /chinese |
| 撞球小遊戲 | mini billiards game | 54 | 3 | 5.6% | 7.1 | /chinese.html + /chinese |
| 撞球線上玩 | play billiards online | 46 | 1 | 2.2% | 4.1 | /chinese.html + /chinese |
| 線上撞球遊戲 | online billiards game | 17 | 5 | 29.4% | 3.2 | /chinese.html + /chinese |
| io撞球 | io billiards | 49 | 1 | 2.0% | 4.0 | /chinese.html + /chinese |
| 台球遊戲線上 | billiards game online (Simplified) | 23 | 2 | 8.7% | 4.9 | /chinese.html |

### G4. KO/ZH landing pages (December, tailuge.github.io)

| Page | Impr | Clicks | CTR | Pos |
|---|---:|---:|---:|---:|
| /billiards/dist/challenge/index.html | 19,857 | 8,739 | 44.0% | 2.6 |
| /billiards/dist/chinese.html | 2,744 | 227 | 8.3% | 4.2 |
| /billiards/dist/chinese | 1,742 | 168 | 9.6% | 4.1 |
| /billiards/dist/korean.html | 226 | 32 | 14.2% | 2.6 |
| /billiards/dist/map/kmap | 182 | 1 | 0.5% | 7.6 |
| /billiards/dist/fit/research-korean | 1 | 0 | 0% | 9.0 |

**Notes:**
- **Korean demand is almost all for the `/challenge/` page** (`challenge/index.html`). `/korean.html` gets only 226 impressions.
- **`4구` (4-ball) and `撞球線上` / `免費撞球遊戲` sit at positions 3.3–5.7 with low CTR**; snippet/title wording may be the gap.
- **Snooker queries (`斯諾克遊戲`, `線上斯諾克`, `司諾克遊戲`) convert at 20–61% CTR** but have small volume (230 imp total).
- **`한국음식탐험` (Korean food exploration) is unrelated** to billiards and lands on `/challenge/`; it adds ~438 imp and 361 clicks that are not billiards demand.

---

## H. Extra gscdump checks (December, both sites; hosted record)

All rows below are from the hosted gscdump record. Query windows: 2026-12-01 → 2026-12-30, search type `web`, coverage `complete` for both sites. Reports compare with 2026-11-01 → 2026-11-30 where noted. Lists marked *truncated* keep only the rows shown.

### H1. Page mapping for queries with blank Page in section C
From `query -d query,page`. The github list is capped at 500 query-page pairs (*limited list*).

| Query | Page | Impr | Clicks | CTR | Pos |
|---|---|---:|---:|---:|---:|
| snooker io | /billiards/dist/chinese.html | 28 | 0 | 0% | 9.7 |
| snooker io | /billiards/dist/chinese | 22 | 0 | 0% | 8.6 |
| snooker io | / (homepage) | 1 | 0 | 0% | 10.0 |
| スリークッション | /billiards/dist/fit/research-japanese.html | 39 | 0 | 0% | 10.7 |
| 3クッション | /billiards/dist/fit/research-japanese.html | 29 | 0 | 0% | 8.5 |
| スリークッション 取り方 | /billiards/dist/fit/research-japanese.html | 4 | 0 | 0% | 9.5 |
| スリークッション トレーニング | /billiards/dist/fit/research-japanese.html | 3 | 0 | 0% | 9.0 |
| スリークッション ルール | /billiards/dist/fit/research-japanese.html | 1 | 0 | 0% | 19.0 |
| snooker 遊戲 | /billiards/dist/chinese.html | 16 | 0 | 0% | 7.9 |
| snooker 遊戲 | /billiards/dist/chinese | 11 | 1 | 9.1% | 6.1 |

- **`snooker io` (51 imp, 0 clicks) is split across three URLs.** None of them is `snooker.html`. The Chinese pages rank for it, not the English snooker page. This weakens Action #5: the page exists, but Google does not show it for this query.
- **Japanese 3-cushion queries already land on `fit/research-japanese.html`**, not on `japanese.html`. That is why the CTR is 0% at pos 8.5–10.7. Action #2 should target this page (or link from it), not a new page only.
- **`billiards simulation` / `pool simulation` have no December rows on `tailuge.github.io`.** On the workers site they are tiny: `pool simulator` 1 imp / 0 clk pos 10 on `/`, `billiards simulator` 1 imp / 1 clk pos 6 on `/`, `realistic pool simulator` 1 imp / 0 clk pos 11 on `/`. This matches section F (they had impressions in Jun–Aug only).
- **`bida online` (151 imp) lands only on `/billiards/dist/vietnamese`.**

### H2. Indexing coverage (hosted `indexing` checks, captured 2026-12-31)

Coverage check: both sites `complete` for 2026-12-01 → 2026-12-30 (`lastRowDate` 2026-12-30). Index checks cover **sitemap members only**.

**`tailuge.github.io` — 32 sitemap URLs inspected, 8 indexed (25%), 24 not indexed**

| State | Count | URLs |
|---|---:|---|
| Indexed (in sitemap) | 8 | `/`, `/spanish`, `/vietnamese`, `/japanese`, `/chinese`, `/fit/research`, `/fit/research-japanese`, `/fit/research-korean` |
| Crawled, not indexed | 3 | `/turkish`, `/german`, `/dutch` |
| Unknown to Google | 21 | `/korean`, `/snooker`, `/threecushion`, `/nineball`, `/eightball`, `/practice`, `/about`, `/blog1`–`/blog4`, `/exam/*`, `/itch/*`, `/diagrams/diamond`, and others |

- Funnel: inspected 32 → crawled 11 → indexable 11 → indexed 8. All 8 indexed URLs were crawled with the mobile agent. Rich results: 3 `Breadcrumbs`.
- Canonical mismatches: **0** on both sites. The `map/index.html` canonical override is not in this check because that URL is not a sitemap member on `tailuge.github.io`.
- **The English snooker and 3-cushion pages are not yet known to Google:** `/snooker` and `/threecushion` are in the 21 unknown URLs. So are all 4 blog posts.
- **The blog posts exist on `tailuge.github.io`:** `/billiards/dist/blog1` ("Why Most Pool Games Feel Wrong — And What Realistic Cushion Physics Actually Looks Like"), `/blog2` ("Finally Cleared the Line Up — Billiards Practice Log"), `/blog3` ("Implementing Mathavan Cushion Physics"), and `/blog4` ("Snooker & Three Cushion — Amateur Feeling Threads"). All four are in the sitemap with self-canonicals on `tailuge.github.io`, and all four were unknown to Google at capture time.
- `turkish`, `german`, `dutch` were crawled but not indexed. This fits the low demand seen in sections C–D.

**`billiards.tailuge.workers.dev` — 10 sitemap URLs inspected, 3 indexed (30%), 7 not indexed**

| State | Count | URLs |
|---|---:|---|
| Indexed (in sitemap) | 3 | `/`, `/challenge/`, `/lobby` |
| Discovered, not indexed | 5 | `/arena`, `/diagrams/three`, `/map/`, `/reveal/`, `/speedrun/` |
| Unknown to Google | 2 | `/map/kmap`, `/map/snes` |

- Rich results: 1 `Videos`. Canonical mismatches: **0**.
- **`/map/`, `/map/kmap`, and `/map/snes` are not indexed on the workers site.** The Tokyo hall queries in section C still land on `tailuge.github.io/billiards/dist/map/index.html`, not on the workers `/map/`.

### H3. Reports and analyzers (December)

**`report opportunities` — `tailuge.github.io`:** 84 potential clicks. All sections have full coverage.

| Section | Query | Impr | Clicks | CTR | Pos | Page | Note |
|---|---|---:|---:|---:|---:|---|---|
| Striking distance | openingtree | 248 | 0 | 0% | 8.6 | /chess-o-tron/public/openings/openingtree.html | chess, not billiards; 37 potential clicks |
| Striking distance | 당구장 (billiards hall) | 157 | 0 | 0% | 7.5 | /billiards/dist/map/kmap | 24 potential clicks; **new finding** |
| Striking distance | bida online | 151 | 1 | 0.7% | 6.3 | /billiards/dist/vietnamese | 23 potential clicks |
| Low CTR | 撞球遊戲 | 1,278 | 94 | 7.4% | 3.3 | /billiards/dist/chinese.html | score 43; 128 potential clicks; **biggest CTR gap** |
| Low CTR | pc 4구 당구 게임 | 132 | 8 | 6.1% | 4.1 | /billiards/dist/challenge/index.html | score 31; 13 potential clicks |

- **`당구장` (billiards hall) is a new opportunity.** It has 157 impressions and 0 clicks on `/map/kmap`. A hall-finder query landing on the map page fits the intent (see D4), but the title still does not earn a click.
- **`撞球遊戲` on `/chinese.html` sits at pos 3.3 with 7.4% CTR.** The site gets 49% CTR at pos 2 and 24% at pos 3 (see the CTR curve below), so this query is far below the site's own average. The same query on `/chinese` gets 81 clicks from 1,000 impressions (8.1% CTR). Both pages are below the curve.
- `report opportunities` on `billiards.tailuge.workers.dev`: 0 findings in every section.

**`report risks` — `tailuge.github.io`:**
- **Decay:** 0 clicks lost (flat).
- **Cannibalization:** 23 queries compete across 2 pages each (5 shown, *truncated*): `撞球遊戲` (2 pages, 175 clk / 2,278 imp), `4구 당구 무료 게임` (70 / 184), `4구 게임 사이트` (39 / 142), `당구게임 사이트` (37 / 182), `斯諾克遊戲` (31 / 80). For `撞球遊戲` the URLs are `/chinese.html` and `/chinese` (confirmed in H1). **Note: these pairs are already unified. The split comes from external sites in the gscdump only. Do not treat this as a problem to fix.**
- **Dark traffic (clicks with no reported query):** 1,281 clicks across 19 pages (5 shown, *truncated*). `/challenge/index.html` 1,140 clicks (13.0% of 8,739); `/billiards/dist/index.html` 48 of 55 (87.3%); `/chinese.html` 45 (19.8%); `/chinese` 33 (19.6%); `/vietnamese` 15 (50%).
- **Device gap (desktop vs mobile, daily):** desktop CTR is much higher than mobile on the same days. 2026-12-15: desktop 45.6% vs mobile 19.4% (gap 26.2 pp, pos gap 7.3). 2026-12-14: desktop 40.9% vs mobile 7.9%. 2026-12-13: 33.8% vs 7.3%. 5 of 25 dates shown (*truncated*).
- **`report risks` — `billiards.tailuge.workers.dev`:** decay flat; no cannibalization; dark traffic 57 clicks: `/lobby` 24 of 25 (96.0%), `/challenge/` 17 of 95 (17.9%), `/` 16 of 19 (84.2%). Device gap: desktop CTR above mobile on the same days, e.g. 2026-12-28 desktop 79.5% vs mobile 0% (pos gap 48.0); 5 of 30 shown.

**`report movers` (compared with November):**
- `tailuge.github.io`: site-change unavailable because both windows need complete daily data (November has no github rows). Rising queries: 32 (5 shown, *truncated*), all +100% because they have no November data: `당구게임` +3,338 clicks, `당구 게임` +1,537, `4구 당구 게임` +513, `4구 게임` +369, `4구게임` +277. Decliners: 0 clicks lost.
- `billiards.tailuge.workers.dev`: Clicks 20 → 138 (+118). Impressions 123 → 491. CTR 16.26% → 28.11%. Average position 6.42 → 5.64. Rising and declining query sections are flat; 0 striking-distance opportunities.

**`analyze position-distribution` (rows by position bucket per day):**
- `tailuge.github.io`: data runs 2026-12-06 → 2026-12-30 (25 days). Rows grow from 63 (Dec 6) to 209 (Dec 30). Pos 1–3 rows grow 21 → 59; pos 4–10 rows grow 36 → 138; pos 11–20 rows stay small (5 → 11); pos 20+ rows are 0–5 per day.
- `billiards.tailuge.workers.dev`: very small (1–12 rows per day), mostly pos 1–3. Rows rise late in the month (1–3 rows on Dec 28–30: 1–3 = 6–8, 4–10 = 2–3).

**`analyze ctr-curve` (queries grouped by position bucket, December):**

| Bucket | Median pos | Queries | Impr | Clicks | Avg CTR |
|---|---:|---:|---:|---:|---:|
| 1 | 1.3 | 77 | 2,002 | 1,183 | 59.1% |
| 2 | 1.9 | 100 | 11,086 | 5,417 | 48.9% |
| 3 | 2.9 | 89 | 3,221 | 773 | 24.0% |
| 4–5 | 4.2 | 150 | 3,238 | 474 | 14.6% |
| 6–10 | 7.3 | 242 | 2,547 | 134 | 5.3% |
| 11–20 | 13.4 | 67 | 178 | 2 | 1.1% |
| 20+ | 34.3 | 29 | 53 | 2 | 3.8% |

- **Underperformers (below the curve for their position) include:** `打彈珠遊戲線上` (56 imp, 0 clk, pos 3.3), `線上撞球` (133, 4, pos 3.3), `免費撞球遊戲` (72, 4, pos 2.4), `撞球遊戲` (2,184, 175, pos 3.5), `撞球遊戲線上玩` (112, 14, pos 3.1), `pc 4구 당구 게임` (160, 10, pos 3.4), `당구장` (157, 0, pos 7.5), `하이런 당구게임` (47, 0, pos 6.5, **new query**), `bida online` (151, 1, pos 6.3), `snooker io` (51, 0, pos 9.3), `3クッション` (29, 0, pos 8.5), `ビリヤードゲーム` (27, 0, pos 7.6). The analyzer returned 25 underperformers.
- **Overperformers (above the curve):** 22 queries, e.g. `한국음식탐험` (226 clk / 261 imp, pos 1.7; unrelated food query), `斯諾克遊戲` (31 / 79, pos 4.9), `사구게임` (32 / 46, pos 1.0), `당구 웹게임` (13 / 43, pos 4.3), `4구 당구 온라인` (11 / 38, pos 4.1), `線上斯諾克` (25 / 41, pos 3.4), `ekdrnrpdla` (162 / 271, pos 1.6).
- **Workers site CTR curve:** pos 1 83.0% (10 q, 94 imp, 78 clk), pos 2 0% (7 q, 18 imp), pos 3 0% (8 q, 9 imp), pos 4–5 2.1% (4 q, 145 imp, 3 clk), pos 6–10 14.3% (6 q, 7 imp, 1 clk), pos 11–20 0% (3 q, 4 imp), pos 20+ 0% (5 q, 12 imp).

*These results name candidates for review. They do not prove why traffic changed. No values were estimated or fabricated.*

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

## Verification notes: live HTML, sitemaps & canonicals (2026-12-31)

The two content sites are served from `../billiards/dist/` and `../tailuge.github.io/` (this repo's `docker/html/` is only the backend). Checking the live HTML and sitemaps directly clarifies several items above:

### Sitemaps, canonicals & `hreflang`
- **`../billiards/dist/sitemap.xml` (10 URLs)** — All URLs map to existing files, are indexable, and match their self-referencing canonicals on `billiards.tailuge.workers.dev`.
- **`../tailuge.github.io/sitemap.xml` (32 URLs)** — Root + 31 `/billiards/dist/*` pages; all match their files, are indexable, and match their canonicals on `tailuge.github.io`.
- **Clean split:** Zero path overlap between the two sitemaps; both `robots.txt` files point to their own sitemap. (The `robots.txt` in this repo's `src/client/` is docker-only and is not deployed to either public host.)
- **Reciprocal `hreflang`:** All 9 localized 3-cushion pages (`threecushion`, `chinese`, `spanish`, `dutch`, `korean`, `japanese`, `turkish`, `german`, `vietnamese`) share the same 10-entry reciprocal set (9 languages + `x-default`). All 3 `fit/research*` pages share the same 4-entry reciprocal set.
- **Cross-domain canonical note:** `../billiards/dist/map/index.html` canonicals to `https://billiards.tailuge.workers.dev/map/`, yet GSC still surfaces `tailuge.github.io/billiards/dist/map/index.html` for Tokyo hall queries — Google is overriding the canonical hint.
  - **Cloudflare (workers) is the wanted canonical host.** GSC cannot be forced to drop the github copy; the canonical hint is already set to workers. The plan is to keep it, get the workers `/map/` indexed (request indexing, link to workers `/map/`), and wait for Google to switch.
  - **`src/client/robots.txt` is not deployed to Cloudflare or GitHub.** It is only copied into `docker/html/` by `build:lit` (local Docker backend), and it contains `Disallow: /map/$`. The Cloudflare and GitHub sites are served from `../billiards/dist/robots.txt`, which allows crawling and points to the workers sitemap. So the docker-only `robots.txt` does not block `/map/` on the live sites. Do not treat it as a blocker.

### Minor sitemap nits
- **Stale `<lastmod>` dates** in `../tailuge.github.io/sitemap.xml`:
  - `vietnamese.html`: file modified `2026-12-31`, sitemap says `2026-11-16`.
  - `german.html`: file modified `2026-12-16`, sitemap says `2026-11-16`.
  - `japanese.html` & `snooker.html`: files modified `2026-12-07`, sitemap says `2026-11-16` / `2026-11-17`.
- **Intentionally excluded dev pages:** `2p.html`, `embed.html`, and `multi.html` are dev-centric pages, not meant for `../tailuge.github.io/sitemap.xml` (though they currently carry `index,follow` and self-canonicals).

### Corrections to the table & diagnoses above
- **Action #1 (`vietnamese.html`) — already updated:** Current `<title>` is `Bida Online Miễn Phí | Game Bida 3 Băng Trên Trình Duyệt` (modified `2026-12-31`). Bump its `<lastmod>` and wait 3–4 weeks to measure CTR before editing again.
- **Action #2 (Japanese 3-cushion) — still valid:** `japanese.html` targets general billiards, 3-cushion, 9-ball, 8-ball, four-ball, and snooker together (`無料ビリヤードゲーム・オンライン対戦｜登録不要・ブラウザですぐプレイ`). A dedicated Japanese 3-cushion page (or stronger internal links between `fit/research-japanese` and `japanese.html`) remains the clearest gap. Also confirm in GSC which URL currently ranks for the `Page: —` queries before shipping new pages.
- **Action #4 (`spanish.html`) — no title mismatch:** Current `<title>` is `Juega al billar a tres bandas online | Carambola gratis`, which already matches `billar a tres bandas` and `carambola`. At pos 8.7–9.2, the gap is more likely content depth or authority than title wording.
- **Action #5 (`snooker.html`) — page already exists:** `snooker.html` is in `../tailuge.github.io/sitemap.xml` with `<title>Free Online Snooker — Play in Your Browser, No Download</title>`. The gap on `snooker io` (pos 9.3) is not a missing page.
- **Action #8 (`openingtree` / chess) — likely low priority:** On a multi-project GitHub Pages domain at this traffic scale, unrelated chess queries getting 0 clicks are unlikely to hurt crawl budget or billiards rankings.
- **Biggest omitted market:** Korean (20,063 imp) and Chinese/Taiwan (4,138+ imp) account for ~93% of `tailuge.github.io` impressions and were excluded from the primary tables above. A separate KO/ZH review will outweigh the non-KO/ZH gains combined.

## Internal link work on the `/arena` footer (2027-01-01)

The fold-down site index on `/arena` (`src/client/tournament/arena.html`) was rewritten and is now **open by default**. It adds descriptive internal links to pages that are unknown or not indexed:
- **GitHub Pages host** (`tailuge.github.io/billiards/dist/…`): `/snooker`, `/threecushion`, `/nineball`, `/eightball`, `/practice`, `/about`, `/blog1`–`/blog4`, `/exam/` plus `/exam/threecushion`, `/exam/snooker`, `/exam/sagu`, `/exam/libre`, `/diagrams/diagrams`, `/diagrams/diamond`, `/fit/viewer`, `/fit/common`, `/ww`, and the 8 language pages.
- **Workers host** (`billiards.tailuge.workers.dev`): `/lobby`, `/arena`, `/challenge/`, `/speedrun/`, `/map/`, `/map/kmap`, `/map/snes`, `/reveal/`, `/diagrams/three`.

Host choice follows each page's canonical URL. Three old links that pointed at the wrong host were fixed (`/practice`, `/exam/`, `/diagrams/three`). The external **Elsewhere** links are kept.

This matches actions #2, #3, #4, #5 and the internal-link step for indexing: indexed pages now pass links to the unindexed pages.

*All figures are raw GSC rows from the hosted gscdump record. No values were estimated or fabricated.*
