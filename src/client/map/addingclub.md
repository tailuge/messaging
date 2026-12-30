# Adding a club to a map page

This note tells you how to add a billiards club to:

- `src/client/map/kmap.html` (Korea, Korean text)
- `src/client/map/index.html` (Tokyo, Japanese text)

Both pages use the same article shape and the same page script. You start with
only the club name. You use search to fill the rest of the fields. You must not
guess or invent data.

All club data stays in the page's own language: the name, the address, the
story, and the link labels (`유튜브`/`웹사이트`/`지도` on kmap.html,
`ウェブサイト`/`地図` on index.html). Only the page text around the clubs is
Japanese or Korean.

## What you need first

- The club name as players write it (for example `까치당구클럽` on kmap.html,
  `ビリヤードクラブナビー` on index.html). Ask the player, or read it from a
  video or a listing.
- A web search you can use. A map (Google Maps, Naver Map).

## 1. Search for the club

The goal is to show that the club is a real, identifiable billiards venue and
to find one useful reference for visitors. A club does not need an official
website to be included. A credible independent reference is fine.

**Do not over-search. Adding a club must be fast.** Use the smallest number of
searches that gives the name, address and map pin. Treat the counts below as a
limit, not a target:

- **1 search** for the club name plus the region is usually enough.
- **At most 2 or 3 searches** in total, plus the map lookup in step 2.
- **Stop at the first credible match.** Do not open more directories, blog
  posts or social pages to confirm what you already know.
- **Do not search for a YouTube channel or a website** unless the first result
  page shows one. A club with only a map link is valid.

Use this short process:

1. Search the club name together with `당구장`, `당구클럽` or `당구` (Korea),
   or `ビリヤード` (Tokyo). Add the supplied region if you have it.
2. Check the most relevant result. Prefer Rankue, Dangumap or Ipsitalk for
   Korea, or a Naver, Kakao or Google place listing. A blog post or local
   article is also fine.
3. When a result matches the name and location, stop searching.
4. Then go to step 2 and find the map pin. Do not return to searching for
   links after you have the pin.

Check that the result is the same club. Club names repeat. Compare the city,
district, street address, building name, photographs or signage with the name
the player gave you.

Decide the exact name to show on the page. Use the name on the sign or on the
main listing. If the sources differ, use the most common one.

The name is the key for the club's points, its game link and its star in the
cutover list. Use the same name in the article.

### Same name, several branches

Some names belong to more than one venue (for example `123당구장`,
`큐맨당구장` or `나이스당구클럽`). When the search shows several real matches
with the same name, pick one branch like this:

1. **Main branch first.** If one listing says `본점`, `본관` or `headquarters`,
   or the brand's own page names one branch as the main one, use that branch.
2. **Biggest city next.** If no branch is marked as the main one, use the
   branch in the biggest city. Order: `서울`, then `부산`, then other
   metropolitan cities (`대구`, `인천`, `광주`, `대전`, `울산`), then smaller
   cities. If several branches are in the same city, use the one with the most
   reviews or the most central location.
3. **Ask when still tied.** If a region was supplied by the player and a branch
   is in that region, use that branch. If the choice is still not clear, or a
   main-branch listing contradicts it, ask the player for the branch or a map
   link. Do not pick a branch by guessing.

When the branch has its own name, write the full branch name in
`data-field="name"` and in the article (for example `큐맨당구클럽 가수원점`).

### Schools and academies

A billiards venue can also be a school or a lesson studio (`당구교실`,
`당구학원`, `당구레슨`, `당구아카데미`). When the searches for a club or a hall
find nothing, search the name again with those words and check school and
academy directories.

A school is a valid entry only when it is a real venue at a real place: the
name, the address and the map pin must match, and the place must still run.
Use the name on the listing in `data-field="name"`. If you still find nothing,
ask the player.

Keep the search small. One or two useful searches are often enough. The aim is
reliable club information, not exhaustive research.

## 2. Find the location

You need four things: the address, the latitude, the longitude, and a map
link.

1. Search the club name on **Google Maps**. If a pin shows, open it.
2. If Google Maps has no pin, search the name on a local map service (Naver
   Map for Korea). Get the address from the place page. Then search that
   address on Google Maps to get the pin.
3. Check that the pin is on the right building. Compare the road name and the
   nearby streets with the address. Do not trust the first search hit.
4. On Google Maps, right-click the pin and copy the coordinates. They look like
   `37.5341489, 126.8472234`: latitude first, longitude second. Keep all the
   digits Google gives. Do not round them by hand.
5. Get the map link. Use the Google Maps place URL from the address bar or the
   `Share` link. Prefer a link to the named place page, such as
   `https://www.google.com/maps/place/...` or
   `https://www.google.com/maps/place?q=place_id:...`. The place page names the
   club, while a search link does not. If there is no place page, use a search
   link with the coordinates:
   `https://www.google.com/maps/search/?api=1&query=LAT,LNG`

   A search link is a last resort. Use it only when the pin has no place page.
   When the pin has a named place page, put that page in the map row.

6. Write the address on one line in three parts that commas separate: country,
   region, street address.

   ```
   대한민국, 서울특별시 강서구, 화곡동 339-15 2층
   Japan, Toshima-ku, 1-18-11 Kita-Otsuka, Otsuka KY Bldg, Tokyo
   ```

   - Part 1 is the country (`대한민국` or `Japan`).
   - Part 2 is the region: the city and the district (시/구, or the ward such as
     `Toshima-ku`). The side list of the page shows this part under the club
     name.
   - Part 3 is the rest of the address, as the map shows it: street, number,
     floor, and the city or postal code.

A reference that confirms the club exists does not confirm its exact map
location. Use the evidence to establish the correct venue and branch before
you add coordinates. Pay special attention to clubs with common names or
multiple branches. Recent evidence is better: an old blog post can show that a
venue existed, but does not prove that it still runs at that place.

If the club is identifiable but you cannot establish its exact location, do
not guess coordinates or choose a nearby building. Ask the player for a Naver
Map or Kakao Map link, or leave the club out until the location is confirmed.
Do not reject a plausible club just because it has little online presence. Do
not invent details to make an incomplete submission fit the map.

If you cannot find the pin or the exact address, stop. Ask the player. Do not
pick a nearby point or a similar address.

## 3. Find the links

Look for these links:

- **YouTube**: search the club name plus `유튜브` or `TV`, or look at the videos
  that show the club. Use the channel URL (`https://www.youtube.com/@...` or
  `https://www.youtube.com/channel/...`), not a single video.
- **Website**: put the best reference you found in this row, even if it is a
  blog post or a directory listing rather than an official site. Use this
  order of preference:
  1. Official club website or official club page.
  2. Established billiards directory listing.
  3. Naver or Kakao place listing.
  4. A specific, informative blog post or local article about the club.

  A blog post is usable when it clearly describes the same club: the name, the
  address or area, and photos or details of the venue. Do not reject a useful
  blog post just because it is unofficial. A player's visit report with photos
  and location details can be a useful reference for other players. Use the
  specific page for the club, not a general directory home page, a search
  results page or an unrelated article.

**Do not use `duli.co.kr`.** That site is dead and its links do not load.
Do not copy an old `duli.co.kr` link from another entry or from search
results. If the only listing you find is on `duli.co.kr`, replace it with the
club's page on Ipsitalk (`https://pool.ipsitalk.net/detail/...`), Rankue,
Dangumap, or a Naver/Kakao place listing. If there is no replacement, leave
the website row out.

- **Rankue (Korea only)**: try the Rankue billiard directory before you give
  up on a website link. Rankue is a listing page (see the Rankue section
  below).

### Rankue (Korea only)

Rankue (`https://www.rankue.co.kr/stores`) lists about 15,000 billiard halls
in Korea, built from licensed venue data.

- Search the web for the club name plus `rankue`. The directory page has no
  name search in its URL: `q=` and `search=` do nothing.
- You can also browse the region list (`서울`, `경기`, and so on). The list is
  long and loads in parts.
- Match the address on the Rankue page, not just the name. Names often differ:
  for example `BC당구장` is listed as `B&C당구장`, and `킹콩빌리어드` as
  `킹콩가브리엘`.
- A Rankue club page has the form `https://rankue.co.kr/stores/C01035`. Use
  that page URL, and write it as `https://www.rankue.co.kr/stores/C01035` if
  that is what the browser shows.
- Not every club is listed. Community groups (`동호회`) and some small halls
  may be missing. If you cannot find the club, leave the website row out.

### Other Korean directories (Korea only)

- **Rankue** (`rankue.co.kr/stores`): licensed venue data, about 15,000 halls.
- **Dangumap** (당구맵): searchable database of thousands of halls, strong for
  대대 (three-cushion) venues.
- **Ipsitalk** (당구장 찾기, `pool.ipsitalk.net`): search by name or address,
  or browse by region. Its club pages (`https://pool.ipsitalk.net/detail/ID`)
  are a good replacement for dead `duli.co.kr` links. For example,
  `당구치는날` in 천안 uses `https://pool.ipsitalk.net/detail/13665`.
- **Purpleo** (전국 당구장 지도, `fbd.purpleo.co.kr`): national directory with
  addresses and regional browsing.
- **Findnuri** (파인드누리): national directory with regional browsing and some
  table-type details.
- Also check **Naver Maps** and **Kakao Maps** place listings.

Order to try: Rankue and Dangumap first. If neither finds the club, try one
public-data directory (Ipsitalk, Purpleo or Findnuri). Then use Naver or Kakao
Maps to confirm the actual location. Stop as soon as one of these gives the
club page you need. Do not try every directory.

Ipsitalk, Purpleo and Findnuri use Korean business registration data. They can
show that a business was registered, but do not prove it is still open. Treat
them as a lead. Use a recent map listing or a recent blog post with photos to
confirm the club still runs.

Do not search all six sites for every club. One good match is enough. Move on
once you have a credible reference and have confirmed the location.

Rules for links:

- If a link does not exist, or you are not sure it is the same club, leave the
  row out. An entry can have only YouTube and the map link, or only the map
  link.
- If the only "website" you find is the YouTube channel, leave the website row
  out. Do not show the same link twice. The page script also drops a website
  link that equals the YouTube link.
- A blog post that shows the club is a valid website link when no better page
  exists. If several posts describe the club, use one that clearly shows the
  club name and location.
- Include a reference only when it clearly relates to the same club. A page
  that only mentions a similar name is not enough.
- Do not invent a URL, a channel name, or a place ID. Search until you find the
  real page, or leave the field out.
- Copy the link exactly as the browser shows it. In the HTML attribute, write
  `&` as `&amp;`.

## 4. Add the club to the footer list

In the footer, inside `<div class="clubs-panel">`, add one `<article>` after the
last club. It must come before the closing note (`最後に`):

```html
<article
  class="club"
  data-emoji="🇰🇷"
  data-lat="37.5341489"
  data-lng="126.8472234"
>
  <h3 class="club-name">
    <span lang="ko" data-field="name">클럽 이름</span>
  </h3>
  <dl class="club-meta">
    <dt data-field="youtube">
      <a href="https://www.youtube.com/@channel">유튜브</a>
    </dt>
    <dt data-field="website">
      <a href="https://example.com">웹사이트</a>
    </dt>
    <dt data-field="map">
      <a href="https://www.google.com/maps/place/...">지도</a>
    </dt>
    <dd data-field="address" lang="ko">
      대한민국, 서울특별시 강서구, 화곡동 339-15 2층
    </dd>
  </dl>
</article>
```

On `index.html`, use these values instead:

- `data-emoji="🇯🇵"` (unless the club has its own emoji, such as `🏇`).
- `lang="ja"` on the name and address spans.
- The website link label is `ウェブサイト`, the map link label is `地図`.
- The name is the Japanese name (`data-field="name"`). There is no English name
  field.
- There is no YouTube row on `index.html` today. Add one only when you have a
  channel URL.

Other rules:

- Remove a `youtube` or `website` row if you have no link for it.
- The script uses the name inside `data-field="name"` as the key for the
  club's points and for the game link, so keep one exact name.
- Each `<dl>` row is a `<dt>` label with the link inside it, followed by a
  `<dd>` with the address. Do not print a URL as text.
- A story is optional. Add it as
  `<p class="club-story" data-field="story">...</p>` inside the article, after
  the `<dl>`. Write it in the page's language and do not add claims you cannot
  source. The page shows it in the club's expanded row.
- Do not add fields the page does not use (phone, opening hours, tables,
  tags). They are not shown.

## 5. Build and check

```bash
npx prettier --write --trailing-comma es5 --no-semi src/client/map/index.html
npm run lint:html
npm run lint
npm run build:all
```

`build:all` copies the page to `docker/html/map/`, bumps `CLIENTVERSION`, and
restarts the local server. Then open `http://localhost/map/` (or
`http://localhost/map/kmap.html`) and check:

- The new club is in the side list with the region under its name.
- Its star sits on the correct point of the map.
- Its expanded row shows the address, the story (if any), the links you found
  and the game buttons.
- Each link opens the expected page.

## Do not do this

- Do not add a field you could not find.
- Do not repeat the YouTube link as the website.
- Do not guess coordinates from a street name. Take them from the map pin.
- Do not use a map link that only searches by coordinates when the club has a
  named place page. The coordinate link is a fallback only.
- Do not translate the club name or address on the page.
- Do not use a link to a different club with a similar name.
- Do not add target points (`data-race-to`). They are gone from both pages.
