# SEO Sensei handover

## Current product, 12 December 2026

SEO Sensei checks one page or a whole website, explains each issue and rechecks fixes. [PRODUCT.md](../PRODUCT.md) says what it is for and [DESIGN.md](../DESIGN.md) how it looks and speaks.

- `backend/app/site/` holds the crawler, robots and sitemap parsing, page reading and site analysis. `wording.py` holds every title, reason and fix. `backend/app/api/guest_site.py` holds the routes. `web/src/site/` holds the app.
- To add a site-wide rule, add an issue in `analysis.py` and its words in `wording.py`, then rebuild the example with `python -m tools.build_example_site`.
- The useful parts of the retired Page X-ray, On-page, Previews and Fix list screens are now in each page's report and each issue.
- The [Chrome extension](extension.md) is version 2. It checks the open page itself, holds no token and hands addresses to the app.
- The new routes were exercised through the shipped Caddyfile with Caddy 2.11.9 and a production web build, with only host names, upstream address and file path changed. Not yet verified: the container images with these routes, production Turnstile with crawls, physical phones, screen readers, and checks above 60 pages.

The sections below describe the state before that change.

The implementation in this checkout preserves qualification commit `573ef7125487a796e0cada306bacb744d8bb3794` and its history. This cleanup removed generated evidence and consolidated historical notes. Previous reports and captures remain available from that commit in Git history.

## Working system

- Use the [README](../README.md) for startup, the [development guide](development.md) for fixtures and HTTPS integration, and the [deployment guide](deployment.md) for Caddy and Compose. The API and dashboard run as non-root in their production images.
- React validates the guest and operator report contracts before displaying the evidence. FastAPI applies authorization and limits before dispatching URL retrieval to SafeFetcher. The pure analyzer emits scoring 1.8 results with 23 inherited check IDs, including parser, canonical, robots, heading, encoding, and JSON-LD observations.
- Streamlit uses the authenticated API. The AI deadline header reserves part of the client timeout for the response and lets the server stop optional Gemini work while preserving the deterministic report. [AI contract](ai-integration.md)
- There is no audit database. Preserve any deployed Caddy volumes and private account configuration. Do not weaken redirect destination checks, same-origin session rules, or the process-local limit assumptions. [Operations](operations.md) · [Security](security.md)

## Qualification and open limits

- Before cleanup, the local candidate passed 75 browser cases across Chromium, Firefox and WebKit, 91 frontend unit tests, and 494 tests on each supported Windows Python version with one POSIX-only skip. Local Compose, live public-page audits, authenticated HTTPS workflows, and the installed extension had separate verification. These are pre-cleanup results.
- Production ingress, live production Turnstile, Gemini with provider credentials, physical mobile devices, and broader screen-reader use remain unverified. The analyzer works on server-returned HTML and cannot inspect client-rendered content. General malformed HTML recovery remains limited.
- Previous image scans reported no critical OS advisories and 47 high Debian advisories per API and dashboard image with no reported fixed versions at scan time. Reassess them before a public rollout.
- The S1-A static proof is independent work on `design/s1-a-xray-proof`. Its four unique commits and draft PR #10 remain available for review.
