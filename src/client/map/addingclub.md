# Adding a club to kmap.html

This note tells you how to add a Korean billiards club to
`src/client/map/kmap.html`. You start with only the club name. You use search
to fill the rest of the fields. You must not guess or invent data.

All club data stays in Korean: the name, the address, the story, and the link
labels (`유튜브`, `웹사이트`, `지도`). Only the page text around it is English.

## What you need first

- The club name in Korean, as players write it (for example `까치당구클럽`).
  Ask the player, or read it from a video or a listing.
- A web search you can use (Google, Naver). A map (Google Maps or Naver Map).

## 1. Search for the club

Search the Korean name plus `당구` or `당구장`. Open the results that look like
the club: a map listing, a Naver place page, a YouTube channel, a club listing
(for example billiboard.co.kr or daangn.com).

Check that the result is the same club. Club names repeat across Korea. Compare
the city or district with the name the player gave you.

Decide the exact Korean name to show on the page. Use the name on the sign or
on the main listing. If the sources differ, use the most common one.

## 2. Find the location

You need four things: the Korean address, the latitude, the longitude, and a
map link.

1. Search the club name on **Google Maps**. If a pin shows, open it.
2. If Google Maps has no pin, search the name on **Naver Map**. Get the Korean
   address from the place page. Then search that address on Google Maps to get
   the pin.
3. Check that the pin is on the right building. Compare the road name and the
   nearby streets with the address. Do not trust the first search hit.
4. On Google Maps, right-click the pin and copy the coordinates. They look like
   `37.5341489, 126.8472234`: latitude first, longitude second. Keep all the
   digits Google gives. Do not round them by hand.
5. Get the map link. Use the Google Maps place URL from the address bar or the
   `Share` link. If there is no place page, use a search link with the
   coordinates:
   `https://www.google.com/maps/search/?api=1&query=LAT,LNG`
6. Write the address on one line, in Korean, in three parts that commas
   separate: country, region, street address.

   ```
   대한민국, 서울특별시 강서구, 화곡동 339-15 2층
   ```

   - Part 1 is always `대한민국`.
   - Part 2 is the region: the city and the district (시/구). The side list of
     the page shows this part under the club name.
   - Part 3 is the rest of the address, as the map shows it: street, number,
     floor.

If you cannot find the pin or the exact address, stop. Ask the player. Do not
pick a nearby point or a similar address.

## 3. Find the links

Look for these links:

- **YouTube**: search the club name plus `유튜브` or `TV`, or look at the videos
  that show the club. Use the channel URL (`https://www.youtube.com/@...` or
  `https://www.youtube.com/channel/...`), not a single video.
- **Website**: look for an official site, a Naver place page, a Daangn profile,
  or a club listing page.

Rules for links:

- If a link does not exist, or you are not sure it is the same club, leave the
  row out. An entry can have only YouTube and the map link, or only the map
  link.
- If the only "website" you find is the YouTube channel, leave the website row
  out. Do not show the same link twice. The page script also drops a website
  link that equals the YouTube link.
- Do not invent a URL, a channel name, or a place ID. Search until you find the
  real page, or leave the field out.
- Copy the link exactly as the browser shows it. In the HTML attribute, write
  `&` as `&amp;`.

## 4. Add the club to the structured data

Near the top of `src/client/map/kmap.html`, add one `SportsActivityLocation`
item to the `@graph` list (`ItemList`). Copy the shape of an existing item:

```json
{
  "@type": "ListItem",
  "position": 6,
  "item": {
    "@type": "SportsActivityLocation",
    "name": "클럽 이름",
    "sameAs": ["https://www.youtube.com/@channel"],
    "hasMap": "https://www.google.com/maps/place/...",
    "address": {
      "@type": "PostalAddress",
      "streetAddress": "화곡동 339-15 2층",
      "addressRegion": "서울특별시 강서구",
      "addressCountry": "KR"
    },
    "geo": {
      "@type": "GeoCoordinates",
      "latitude": 37.5341489,
      "longitude": 126.8472234
    }
  }
}
```

- `position`: use the next number. Increase `numberOfItems` by one.
- `sameAs`: the YouTube link first, then the website or profile link. Leave out
  any link you did not find.
- `hasMap`: the same Google Maps link as the `지도` row.
- `streetAddress`: part 3 of the address. `addressRegion`: part 2.
- Do not add `@id`, `alternateName`, or `addressLocality`.
- Keep the items in the same order as the articles in the footer.

## 5. Add the club to the footer list

In the footer, inside `<div class="clubs-panel">`, add one `<article>` after the
last club. It must come before the closing note:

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
    <dt>Address</dt>
    <dd data-field="address" lang="ko">
      대한민국, 서울특별시 강서구, 화곡동 339-15 2층
    </dd>
  </dl>
</article>
```

- Remove a `youtube` or `website` row if you have no link for it.
- The `data-lat` and `data-lng` values must match `latitude` and `longitude` in
  the structured data.
- The name inside `data-field="name"` must match `name` in the structured data.
  The script uses the name as the key for the club's points and for the game
  link, so use the exact same text in both places.
- Each `<dl>` row is a `<dt>` label with the link inside it, followed by a
  `<dd>` with the address. Do not print a URL as text.
- A story is optional. Add it as
  `<p class="club-story" lang="ko">...</p>` inside the article, after the
  `<dl>`. Write it in Korean and do not add claims you cannot source.

## 6. Build and check

```bash
npx prettier --write --trailing-comma es5 --no-semi src/client/map/kmap.html
npm run lint:html
npm run lint
npm run build:all
```

`build:all` copies the page to `docker/html/map/kmap.html`, bumps
`CLIENTVERSION`, and restarts the local server. Then open
`http://localhost/map/kmap.html` and check:

- The new club is in the side list with the region under its name.
- Its star sits on the correct point of the map.
- The footer entry shows only the links you found.
- Each link opens the expected page.

## Do not do this

- Do not add a field you could not find.
- Do not repeat the YouTube link as the website.
- Do not guess coordinates from a street name. Take them from the map pin.
- Do not translate Korean names or addresses into English on the page.
- Do not use a link to a different club with a similar name.
