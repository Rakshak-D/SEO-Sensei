# SEO Sensei visual direction

A website is a network, and a crawler rides it. The interface borrows from printed railway information: the network map, the timetable and the station sign. Each borrowed part does a job. Lines are site sections, stations are pages, and shaded bands are clicks from the start page.

## Rules

- **Yellow is the page; ink does the work.** The landing page, the live crawl and the workspace header are timetable yellow. Reading and working surfaces are white.
- **Line colours mean sections.** They appear on the map and wherever that section is named, and nowhere else.
- **Red means a problem.** Never use it for decoration or a primary button.
- **A station's shape carries its state**, so colour is never the only signal: open ring, red no-entry disc (kept out of search), red cross (broken), dashed ring (no link leads there).
- **Structure comes from rules and space.** No shadows, gradients or floating cards. Corners are square or 2px.
- **No label above a heading.** If a heading needs one, rewrite the heading.

## Colour

| Role | Value |
| --- | --- |
| Timetable yellow | `#ffc91f` |
| Pale yellow, hover and evidence | `#fff3c4` |
| Ink | `#16150f` |
| Secondary ink | `#4a483d`, `#66634f` |
| Paper, second paper | `#ffffff`, `#f6f4ec` |
| Rule | `#d8d4c5` |
| Problem | `#cf2318` |
| Improved | `#00694f` |
| Lines 1 to 8 | `#0a4da2` `#00735c` `#b3136b` `#7b4416` `#5a379b` `#006d94` `#5b6400` `#57544a` |

Tokens live in `web/src/site/styles/base.css`. `web/src/styles/tokens.css` maps the same palette onto the signed-in page review.

## Type

Sofia Sans for headings and text. Sofia Sans Semi Condensed for tables, counts and map labels, where the width matters. JetBrains Mono only for code the reader may copy. All are self-hosted under the SIL Open Font License; the notices are in `web/public/assets/`.

## Motion

One authored moment: the map builds itself as pages arrive, with track drawn out to each new station. The landing page replays a recorded crawl of the fictional example and says so. Elsewhere, motion is limited to short state changes. With reduced motion the finished map appears at once.

## Map

`mapLayout.ts` places stations and `NetworkMap.tsx` draws them. Track is level, vertical or at 45 degrees. Below 760px, `LineStrips` shows each section as a vertical line instead. Arrow keys move between stations and Enter opens one.

## Words

Name the page, the number and the fix. Say what the crawler saw rather than what Google thinks. Label the example as fictional and AI text as a draft wherever they appear.
