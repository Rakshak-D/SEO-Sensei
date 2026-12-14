# SEO Sensei

> Written from the repository and the owner's takeover brief of 12 December 2026. Items marked (assumed) were inferred, not confirmed.

## What it is

SEO Sensei walks a public website the way a search crawler does, shows how its pages are connected, and explains what stops them from being found. Every claim points at something in the fetched HTML, the response, robots.txt or the sitemap.

## Who uses it

- People who own or build a site and have to fix it themselves: developers, content editors, small agencies. (assumed)
- They arrive with one address and a worry, usually at a desk in daylight, often with the site's code or CMS open in the next window. (assumed)

## What it does that a page checker does not

1. Crawls up to a fixed number of pages on one host and draws the structure it found.
2. Groups problems by cause, so a template fault on forty pages is one job.
3. Finds sentences that already mention another page and should link to it.
4. Drafts replacement titles and descriptions with the source quote beside each draft, and checks that quote against the page.
5. Keeps past crawls in the visitor's browser and shows what changed, including fixes marked done that did not land.

## Limits that must stay visible

- Reads HTML returned by the server. It does not run JavaScript.
- Does not measure rankings, traffic, backlinks, index status or Core Web Vitals.
- AI drafts are optional, need a server key and a person's review.

## Constraints

- Existing controls stay: SafeFetcher destination checks, exact origin, CSRF, bot verification, process-local limits.
- No invented customers, figures or claims. The sample site is fictional and labelled.
- WCAG 2.1 AA, keyboard operable, reduced motion respected.

## Voice

Plain and specific. Names the page, the number and the fix. No growth talk.
