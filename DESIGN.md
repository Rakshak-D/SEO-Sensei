# SEO Sensei visual direction

The mark is a tied black belt: something has been checked and put right. The landing page is yellow, with a black band tied across it. The workspace has a black header and is otherwise white and quiet.

## Rules

- **Yellow is the brand; ink does the work.** Yellow fills the landing page and marks the selected issue. Reading and working surfaces are white. Pale yellow marks evidence and hover.
- **Red means a problem and green means fixed.** Neither is decoration. Primary buttons are ink.
- **One next step per screen.** The overview names the first thing to fix. Everything else is quieter.
- **State has a shape and a word**, so colour is never the only signal: tick, red no-entry disc, red cross.
- **Structure comes from rules and space.** The example report on the landing page is the one raised sheet. No gradients, no cards inside the workspace. Corners are 4px or square.
- **No label above a heading.** If a heading needs one, rewrite the heading.
- **The map is an advanced view** under Pages. Line colours belong to it and to section names. Nothing can be done only on the map.

## Logo

| File | Use |
| --- | --- |
| `web/public/brand/wordmark.svg` | Light or yellow backgrounds |
| `web/public/brand/wordmark-on-dark.svg` | Dark backgrounds |
| `web/public/brand/logo-mark.svg` | The mark alone |
| `web/public/brand/logo-mono.svg` | One colour |
| `web/public/favicon.svg`, `frontend/icons/` | Browser tab and extension |

The wordmark's letters are outlines, so it needs no font. In the app, use `Wordmark` from `web/src/site/Logo.tsx`. Don't recolour the belt, tilt the mark or add effects.

## Colour

| Role | Value |
| --- | --- |
| Yellow | `#ffc91f` |
| Pale yellow, evidence and hover | `#fff3c4` |
| Ink | `#16150f` |
| Secondary ink | `#4a483d`, `#66634f` |
| Paper, second paper | `#ffffff`, `#f6f4ec` |
| Rule | `#d8d4c5` |
| Problem | `#cf2318` |
| Fixed or improved | `#00694f` |
| Map lines 1 to 8 | `#0a4da2` `#00735c` `#b3136b` `#7b4416` `#5a379b` `#006d94` `#5b6400` `#57544a` |

Tokens live in `web/src/site/styles/base.css`. `web/src/styles/tokens.css` maps the same palette onto the signed-in page review, and `frontend/style.css` onto the extension.

## Type

Sofia Sans for headings and text. Sofia Sans Semi Condensed for tables, counts and map labels, where width matters. JetBrains Mono only for code the reader may copy. All are self-hosted under the SIL Open Font License.

## Motion

Short state changes only, plus pages appearing as they are read. With reduced motion, results appear at once.

## Words

| Say | Not |
| --- | --- |
| Check a website | Crawl a host |
| Issue, problem | Job, barrier |
| Can't appear in search | Non-indexable |
| Page description | Meta description, without explanation |
| Preferred address | Canonical, without explanation |
| Urgent, Important, Worth fixing, Minor | Blocking, high, medium, low |

Give the technical name once, where the reader may need to search for it. Name the page, the number and the fix. Label the example as fictional and AI text as a draft wherever they appear.

## Hosted operator access

Keep the yellow inspection desk for the operator who needs to check one public page.
Use the existing ink (#16150f), muted ink (#66634f), yellow (#ffc91f) and white
paper tokens. Keep Sofia Sans and Sofia Sans Semi Condensed, the existing
1.25 scale, 4px spacing rhythm, thin rules and 4px corners. Preserve the
asymmetric example sheet beside the headline. Use an inline session action
in the header and a native sign-in dialog. No extra dashboard, gradient,
decorative cards or new type system. Show Gemini consent beside the report.
