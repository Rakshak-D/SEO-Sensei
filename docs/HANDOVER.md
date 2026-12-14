# SEO Sensei handover

## Site crawler, 12 December 2026

The product is now a whole-site crawler. The guest single-page screens (Page X-ray, On-page, Previews, Fix list) were removed from `web/`; commit `695578f` has them. Their API route remains, and the signed-in page review, dashboard and extension still work from the single-page analyzer.

- `backend/app/site/` holds the crawler, robots and sitemap parsing, and site analysis. `backend/app/api/guest_site.py` holds the routes. `web/src/site/` holds the app.
- To add a site-wide rule, add a job in `analysis.py` and rebuild the example.
- Not yet verified: the Docker and Caddy path for the new routes, production Turnstile with crawls, physical phones, screen readers, and crawls above 60 pages.

The sections below describe the state before that change.

The implementation in this checkout preserves qualification commit `573ef7125487a796e0cada306bacb744d8bb3794` and its history. This cleanup removed generated evidence and consolidated historical notes. Previous reports and captures remain available from that commit in Git history.

## Working system

- Use the [README](../README.md) for startup, the [development guide](development.md) for fixtures and HTTPS integration, and the [deployment guide](deployment.md) for Caddy and Compose. The API and dashboard run as non-root in their production images.
- React validates the guest and operator report contracts before displaying the evidence. FastAPI applies authorization and limits before dispatching URL retrieval to SafeFetcher. The pure analyzer emits scoring 1.7 results with 23 inherited check IDs, including parser, canonical, robots, heading, encoding, and JSON-LD observations.
- The Chrome extension and Streamlit use the authenticated API. The AI deadline header reserves part of the client timeout for the response and lets the server stop optional Gemini work while preserving the deterministic report. [AI contract](ai-integration.md)
- There is no audit database. Preserve any deployed Caddy volumes and private account configuration. Do not weaken redirect destination checks, same-origin session rules, or the process-local limit assumptions. [Operations](operations.md) · [Security](security.md)

## Qualification and open limits

- Before cleanup, the local candidate passed 75 browser cases across Chromium, Firefox and WebKit, 91 frontend unit tests, and 494 tests on each supported Windows Python version with one POSIX-only skip. Local Compose, live public-page audits, authenticated HTTPS workflows, and the installed extension had separate verification. These are pre-cleanup results.
- Production ingress, live production Turnstile, Gemini with provider credentials, physical mobile devices, and broader screen-reader use remain unverified. The analyzer works on server-returned HTML and cannot inspect client-rendered content. General malformed HTML recovery remains limited.
- Previous image scans reported no critical OS advisories and 47 high Debian advisories per API and dashboard image with no reported fixed versions at scan time. Reassess them before a public rollout.
- The S1-A static proof is independent work on `design/s1-a-xray-proof`. Its four unique commits and draft PR #10 remain available for review.
