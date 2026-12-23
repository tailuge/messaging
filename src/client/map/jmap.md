# Plan: migrate `index.html` to the `kmap.html` look (in place)

This plan changes `src/client/map/index.html` in place. It does not create a
new page. After the change, `/map/` (`index.html`) uses the same code and the
same look as `kmap.html`, with the Tokyo clubs it holds today.

- Look: identical to `kmap.html`. Same masthead, floating side list, map, SNES
  hall, add-club dialog. No story panel over the map and no Yamanote line.
- Fields: only the fields `kmap.html` uses, plus one addition: the story text.
- No target points. Do not keep `data-race-to`, the 目標 text, or the solo
  "race to N points" button logic.
- The page stays Japanese (`lang="ja"`), at `/map/`, with its current head
  tags and canonical `https://billiards.tailuge.workers.dev/map/`.
- The footer directory stays the source of the data (crawlers read it with no
  script).
- Keep the footer sections: the closing note `最後に`, the language list, and
  `Mentions`.
- No code change yet. This file is only the plan.

## 1. Decisions to settle before coding

1. **Which name is shown and which is the key.** `index.html` has two names:
   English (`name`) and Japanese (`japaneseName`). `kmap.html` has one name
   (`data-field="name"`), and it uses that name as its key:
   - the `?club=` value sent to the game,
   - the key in `GET /api/clubs/points`,
   - the value stored in `localStorage` under `map:visited`,
   - the label on the SNES hall shop sign.

   `index.html` sends `club: hall.japaneseName` to the game today. So the Tokyo
   points records in the API and the saved stars are keyed by the Japanese
   name (for example `ビリヤードクラブナビー`). Recommendation: put the Japanese
   name in `data-field="name"` and drop the English name. This gives the same
   code path as `kmap.html`, keeps the game URL and the points key unchanged,
   and keeps existing stars. The cost: the English name is no longer shown.
2. **District.** `kmap.html` has no district field in the article. It reads the
   district from part 2 of the comma address (country, region, street). Tokyo
   addresses in `index.html` are one line (for example
   `1-18-11 Kita-Otsuka, Otsuka KY Bldg, Toshima-ku, Tokyo`).
   Recommendation: change each address to the three-part shape `Japan,
   Toshima-ku, 1-18-11 Kita-Otsuka, Otsuka KY Bldg, Tokyo`. The parser stays
   identical. The `Ward` row goes away; the ward shows under the name in the
   side list, as on `kmap.html`.
3. **Links.** `index.html` has one link per club (the website). `kmap.html`
   has up to three rows: YouTube, website, map. Copy the website row where it
   exists. Leave YouTube out (no data). Recommendation: build the map row
   from `data-lat` and `data-lng`
   (`https://www.google.com/maps/search/?api=1&query=LAT,LNG`), so the row set
   matches `kmap.html`. No new source data is needed.
4. **Game buttons.** `kmap.html` builds four buttons: 3쿠션 solo, 사구 solo,
   and the two ×10 opponent games. Recommendation: keep all four, translated
   (`3クッション (11点)`, `四つ球 (5点)`, and the two `対戦 (×10)`). This
   keeps the code and the look identical.
5. **Where the story shows.** `kmap.html` already parses `.club-story` into
   `hall.story` but never renders it. Recommendation: show it in the expanded
   side-list row, as a full-width row in the existing `<dl class="details">`.
   The footer article keeps the story too. Remove the old `#story` panel and
   its SVG link.
6. **Footer sections kept.** Keep the closing note `最後に`, the language list
   (`Play Billiards in Your Language`), and `Mentions` as they are. They are
   `section.clubs-help`, not `.club`, so the `kmap.html` script ignores them.
   Keep the `clubs-help` CSS from `index.html` for these sections.
7. **Yamanote line.** Drop the line layer and its station labels, to match
   `kmap.html`. Keep `data-lat` and `data-lng` on each club.

## 2. Changes to the footer directory data

The 16 `<article class="club">` entries stay in `#clubs`. Edit each one to the
`kmap.html` article shape:

| `index.html` today | after the change | Notes |
| --- | --- | --- |
| `data-id` | drop | `kmap.html` keys by name |
| `data-race-to` | drop | target points are removed |
| `data-lat`, `data-lng` | `data-lat`, `data-lng` | same values |
| `data-field="name"` (English) | drop | see decision 1 |
| `data-field="japaneseName"` (Japanese) | `data-field="name"` | `<span lang="ja">` |
| `data-field="district"` (ward) | part 2 of the address | see decision 2 |
| `data-field="address"` | `data-field="address"` | three-part shape |
| `data-field="website"` | `<dt data-field="website"><a href=...>ウェブサイト</a></dt>` | skip when there is no website |
| `data-field="phone"`, `"hours"`, `"tables"`, `"tags"` | drop | not a `kmap.html` field |
| `data-field="story"` | `<p class="club-story" lang="ja">...</p>` | keep the inner link and text exactly |
| (no emoji) | `data-emoji="🇯🇵"` | `kmap.html` uses 🇰🇷 on every club |

Story clubs today (7 of 16): `nabbi`, `matsuyama`, `soma`, `roots`, `arai`,
`kobayashi`, `lupin-kameido`. The other 9 have no story and get no
`.club-story` element. The story row is hidden for them.

Keep the story text and its inline link exactly as they are. Keep the comment
about unwrapped story lines. Keep the comments that describe the data shape,
but correct them to the new fields.

Do not move points or visitors: `kmap.html` fills those from
`GET /api/clubs/points` on load, keyed by name. With decision 1, the Tokyo
names already match that key.

Do not move `map:visited` data: the localStorage key and value (Japanese name)
stay the same, so saved stars carry over.

## 3. Code changes in `index.html`

The `kmap.html` inline script is the target. Either replace the `index.html`
script with the `kmap.html` script and adapt it, or copy the pieces below.
Check each item.

1. **Head**
   - Keep the Japanese title, description, keywords, robots, canonical
     (`/map/`), og and twitter tags, and the existing JSON-LD. Check the
     JSON-LD still matches the clubs after the data change.
   - Keep the `snes.png` card image and the `.sr-only` hall description.
2. **Masthead**
   - Keep the `index.html` title and tagline:
     `東京ビリヤード場めぐり` / `東京のビリヤード場をすべて訪ねられますか？`.
   - Help button label `ヘルプ`, title `遊び方を見る`.
   - Keep the map toggle (`jp` is this page, `kr` links to `kmap.html`).
3. **Instructions**
   - Translate the `kmap.html` 놀이 방법 steps into Japanese.
   - Remove every 目標 / 目標得点 sentence. No target points.
   - Keep the help note about the real button.
4. **Map setup**
   - Keep the Tokyo start view and the `kmap.html` tile layer.
   - Zoom control titles `拡大` / `縮小`.
   - Drop the Yamanote polyline, stations, and their labels.
5. **Game links (`games`, `gameHref`)**
   - Use the four translated buttons from decision 4.
   - In `gameHref`, change `club: hall.japaneseName` to `club: hall.name`
     (which is the Japanese name after decision 1), and keep the `🇯🇵`
     fallback emoji.
   - Keep the `raceTo` values inside `games` (11 and 5). They are fixed game
     sizes, not club targets.
6. **Hall parsing**
   - Read `halls` as `kmap.html` does: `name`, `district`, `address`,
     `website`, `story`, `emoji`, `lat`, `lng`.
   - Drop `id`, `raceTo`, `japaneseName`, `phone`, `hours`, `tables`, `tags`,
     and the old `hallField` helper if it becomes unused.
7. **List, markers, map**
   - Use `kmap.html`'s floating side list, sort, points, visitor count, and
     reward star.
   - Use `kmap.html`'s marker and `select()` code, so the hall sign shows
     `hall.name` (Japanese).
   - Check that the sign canvas (`drawShopSign`) renders the Japanese names.
8. **Story row (`buildHalls`)**
   - In the `<dl class="details">` template, add the story row after the
     address row and before the links row:

     ```html
     ${
       hall.story
         ? `<dt>ストーリー</dt>
            <dd class="story" lang="ja">${hall.story}</dd>`
         : ""
     }
     ```

   - The details `<dl>` uses `grid-template-columns: auto 1fr`. A long story
     in the second column is too narrow. Add CSS so the story spans the row:

     ```css
     #list li .details dd.story {
       grid-column: 1 / -1;
     }
     ```

     or make the `dt` and the `dd` each span the full width. Pick one and check
     it at the 15rem side-panel width.
   - Links inside the story need a style. `kmap.html` has `.clubs-panel
     .club-story a` for the footer only. Add an `#list li .details .story a`
     rule after it.
   - The row click handler returns early for clicks inside `.details`, so the
     story link works and does not close the row.
9. **Old elements to remove**
   - The `#story` panel, `#story-link` SVG, their CSS, and their script.
   - The `#list` and map code that only served the old layout, if it is not
     already replaced.
10. **Add-club dialog**
    - Use the `kmap.html` dialog, translated to Japanese. It posts to
      `/api/clubs/pending`. Keep the 12-character limit.
11. **Keep the footer notes.** Keep `最後に`, the language list, and
    `Mentions`, with their current markup. Keep the `.clubs-panel .club-story`
    style for the footer stories and the `.clubs-help` styles.

## 4. Labels to translate (kmap -> index)

| kmap (Korean) | index (Japanese) |
| --- | --- |
| 우리 당구장에 / 한국 당구장 온라인 클럽 대항전 | 東京ビリヤード場めぐり / 東京のビリヤード場をすべて訪ねられますか？ |
| 도움말 / 놀이 방법 보기 | ヘルプ / 遊び方を見る |
| 한국 당구장 지도 / 도쿄 당구장 지도 | 東京ビリヤード場めぐり / 韓国のビリヤード場 地図 |
| 당구장 (sr-only) | ビリヤード場 |
| 내 당구장 추가 + | お店を追加 + |
| 한국 당구장 목록 (주소・위치) / 당구장 목록 | 東京のビリヤード場一覧（住所） / ビリヤード場一覧 |
| 주소 / 방문자 / 포인트 / 링크 / 게임 | 住所 / 訪問者 / ポイント / リンク / ゲーム |
| 유튜브 / 웹사이트 / 지도 | YouTube / ウェブサイト / 地図 |
| 3쿠션 (11점) / 사구 (5점) / ×10 대전 | 3クッション (11点) / 四つ球 (5点) / 対戦 (×10) |
| add-club dialog strings | same meaning in Japanese |

## 5. Files outside `index.html`

1. `package.json`: no change. `index.html` is already in the `build:lit` and
   `crossdeploy` copy lists.
2. `src/client/map/map-toggle.css`: its header comment still applies. Check
   that the classes `index.html` keeps still match.
3. `src/client/map/addingclub.md`: update the guide to the new `index.html`
   article shape. It describes the old fields (`data-id`, `data-race-to`,
   `Phone`, `Opening hours`, `Tables`, `Tags`).
4. `src/client/map/kmap.html`: no change. If the story row CSS works, decide
   later whether to copy it there.
5. No test file covers the map pages today. `test/gameurl-custom.spec.ts` only
   imports `mapGameUrl` from `map.js`, so it needs no change.

## 6. Checks

1. `npx prettier --write --trailing-comma es5 --no-semi src/client/map/index.html`
2. `npm run lint:html`
3. `npm run lint`
4. `npm run build:all`, then open `http://localhost/map/` and check:
   - the side list shows all 16 clubs, sorted by points, with the ward under
     the name,
   - a club with a story shows the story in its expanded row, and its link
     opens in a new tab,
   - a club without a story shows no story row,
   - each game button opens the game with the right club and rule type,
   - the reward star stays filled after a win, same as on `kmap.html`,
   - the add-club dialog sends the request,
   - the footer shows `最後に`, the language list, and `Mentions`.
5. Check that a star saved before the change for a Tokyo club still shows
   filled (shared `map:visited` key, Japanese name).

## 7. Risks

- Two pages of about 2400 lines each will drift. Later, move the shared inline
  script and CSS into one module and keep only data in the HTML. Do not do
  that in this change; it would touch `kmap.html` too.
- Decision 1 changes which club name a reader sees. Confirm it before coding.
- If an existing Tokyo club has points stored in the API under its Japanese
  name, the key must stay the Japanese name. Check one club on the local
  server before and after.
