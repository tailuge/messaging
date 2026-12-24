# `<won-counter>` — design

A panel under the hall that shows a running total of Korean won earned by people
entering the hall and by noodles eaten. Anonymous arrivals add to the anonymous
line; named arrivals add to the named line; each eating cycle adds to the food
line. The total at the bottom is the sum of all three. Totals are stored in
`localStorage` in the viewer's browser and are kept across page loads and visits.

Decisions already made:

- Client-side only. The total is per browser.
- Two tabs or collectors writing to the same key are accepted. No locking.
- Cheating is out of scope.

## 1. Component

A Lit component in `src/client/map/won-counter.js`, registered as
`<won-counter>`. Lit is a good fit because the site already uses it for
`snes-hall` and `lobby-session`.

Attributes:

| Attribute      | Default                 | Meaning                                                       |
| -------------- | ----------------------- | ------------------------------------------------------------- |
| `amount`       | `3600`                  | Won added for an anonymous arrival (name starts with `Anon`). |
| `named-amount` | `24000`                 | Won added for a named arrival.                                |
| `food-amount`  | `1800`                  | Won added when an avatar starts eating noodles.               |
| `storage-key`  | `billiards:hall-won:v1` | `localStorage` key for the running total.                     |
| `cooldown`     | `60000`                 | Milliseconds before the same user counts again.               |
| `label`        | `당구장 매니저`         | Heading above the breakdown.                                  |

## 2. How an arrival is detected

`snes-hall` already sees the full presence list in `syncAvatars(users)` and
creates an avatar for each new user. It is the only place that knows the
difference between "this user was already in the room" and "this user just
appeared".

1. `syncAvatars(users, initial)` takes a flag. The first presence list after
   the hall starts is always the snapshot, so it passes `initial: true`. That
   list can arrive in two ways: the startup seed from `sessionEl.users`, or the
   first `users-change` event after `joinLobby` when the seed was empty (for
   example after a page reload). A `__seeded` flag on the host records that
   the first list was seen; later `users-change` calls pass `initial: false`.
2. When `createAvatar` runs inside a live sync (`initial: false`), `snes-hall`
   dispatches a bubbling, composed event on `document`:

   ```js
   new CustomEvent("hall-avatar-enter", {
     detail: { userId, name, named },
     bubbles: true,
     composed: true,
   });
   ```

3. The initial snapshot sends no event. Users present at load time add nothing.

When an avatar in state `to_stool` reaches its stool and switches to `eating`,
`snes-hall` also dispatches `hall-avatar-eat` on `document` with the same
detail shape. Avatars eat repeatedly while in the room; each eating cycle
counts. Eating has no cooldown, because it cannot be triggered by a reload.

Arrivals of avatars whose state is `leaving` are ignored. A user who leaves and
joins again later creates a new avatar and counts as a new arrival, unless the
cooldown below blocks it.

## 3. Component behaviour

- On connect: read the stored total and render it. This never adds anything.
- Listen for `hall-avatar-enter` on `document` (same pattern as `snes-hall`
  listening for `users-change`). No direct link to `lobby-session`.
- On each event:
  1. Skip if `detail.userId` was counted within `cooldown` milliseconds.
     Keep a small in-memory `Map<userId, lastCountedAt>`.
  2. Read the total from `localStorage`, add `amount`, write it back.
  3. Update the display.
  4. Show a short floating `+3,600원` or `+24,000원` pop next to the total (about 1 second).
- On each `hall-avatar-eat`: add `food-amount` to the stored total and show a
  food pop, `🍜 라면 +1800원`, in an orange tint.
- On disconnect: remove the listener.

Own user: the local user's avatar also enters the room and counts, same as
anyone else.

Bots: count them the same as people. The hall already draws them.

## 4. Storage

- One key, JSON value:
  `{ "total": 1200, "anon": 360, "named": 300, "food": 540, "updatedAt": 1766670000000 }`.
  `total` is always `anon + named + food`. Old values without `anon`/`named`
  count their stored `enter` or `total` as anonymous entries, with no named or
  food amounts.
- Read and write on each entry, not once in memory. This keeps open tabs mostly
  in sync without extra work.
- Listen for the `storage` event and re-read the total when another tab changes
  it. This is a nicety, not a requirement.
- Wrap `localStorage` access in `try/catch`. If storage fails, keep the total in
  memory for this page only.
- Show numbers with `toLocaleString("ko-KR")` and a `₩` prefix, for example
  `₩1,234`.
- No reset action in v1.

## 5. Cooldown

Purpose: stop one person reloading the page in a loop from ticking the counter
for every other viewer. On reload the page sends `leave`, then joins again, so
each reload looks like a new arrival to other open pages.

- Keyed by `userId` in memory only.
- Default 60 seconds.
- A first arrival always counts.

## 6. Look

Match the other panels on the page: `#1f2427` background, `1px solid #343b3f`
border, radius from `--won-radius` (`12px` default, `4px` on `kmap.html`),
`0 18px 36px -30px #000` shadow. Monospace font, accent
`#f2c94c` for entry amounts and `#ffb36b` for food amounts. The box is full width up to
`min(30rem, 100%)`, centred under the hall. Lines, top to bottom: heading
(`당구장 매니저`), anonymous entry line (`👥 익명 손님`), named entry line
(`👧 단골 손님`), food line (`🍜 라면 판매`), and a separated total line
(`오늘의 매출`) at
the bottom. The pop animation uses the same accent colours and lasts 3.6 s.

## 7. Where it sits

- `src/client/map/snes.html`: below `<snes-hall>`, centred, with a maximum
  width of `30rem`. The hall gets `fill` and fills the space above the panel.
  Add placeholder CSS (min-height) so the layout does not jump before the
  module loads.
- `src/client/map/kmap.html`: in `.hall-row`, to the right of `<snes-hall>`.
  The panel fills the rest of the 900px column. On narrow screens
  (`width <= 700px`) the row stacks and the panel sits below the hall.
- Keep it outside `<snes-hall>`: that host has `overflow: hidden` and would
  clip the pop animation.

## 8. Files to change

- New: `src/client/map/won-counter.js`
- Edit: `src/client/map/snes-hall.js` — `initial` flag on `syncAvatars`,
  dispatch `hall-avatar-enter` for live arrivals.
- Edit: `src/client/map/snes.js`, `src/client/map/map.js` — import the new
  component.
- Edit: `src/client/map/snes.html`, `src/client/map/kmap.html` — markup and
  placeholder CSS.

## 9. Checks

- `npm run lint`
- `npm run build:lit` (or `npm run crossdeploy`)
- Manual: open the page, confirm the stored total shows; have a second browser
  join and confirm the total goes up; reload and confirm the total stays and
  does not jump.
