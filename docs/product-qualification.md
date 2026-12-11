# SEO Sensei product qualification

## Release assessment

SEO Sensei is a single-page audit and remediation workbench. A guest enters a public URL, sees the returned HTML and HTTP evidence behind each prioritized finding, and can re-audit that URL to compare observed changes. Page X-ray and the search and sharing previews use the same validated report. Operators retain the authenticated browser workflow, Streamlit and the Chrome extension. Optional Gemini responses remain advisory.

| Brief phase | Status | Evidence and remaining scope |
| --- | --- | --- |
| A. Repository and baseline | PASS | The tracked repository, architecture, scoring rules, startup paths and defects were inventoried. The qualification branch uses a dedicated worktree. [Repository baseline](baseline-audit.md) |
| B. Product investigation | PASS | The product review compared crawl suites, Search Console and lab performance tools. The local inspection and recheck workflow uses evidence available from a single audited page. See **Product decisions** below. |
| C. Creative direction | PASS | The original inspection bench uses self-hosted type, an audit-first form and interactive page layers. Full-page 1440 and 390 CSS px renders were inspected. [Design](../DESIGN.md) |
| D. SEO engine | PASS | All 23 inherited checks were audited at baseline. Scoring 1.7 keeps stable check IDs and records source order, crawler scope, canonical sources and encoding decisions. Known limits cover arbitrary malformed HTML and rendered JavaScript. [Scoring rules](seo-scoring.md) |
| E. Product features | PASS | Verified Audit, Fix list, Page X-ray, approximate previews and same-page comparison. The separate extension uses the authenticated API. See **Feature inventory** below. |
| F. AI | PARTIAL | Structured SDK boundary, malformed results, deterministic evidence and graceful failure verified. Live Gemini generation, latency and representative output quality require an available provider credential. [AI integration](ai-integration.md) |
| G. Security and privacy | PARTIAL | URL and redirect checks, authentication, CSRF, limits, secret handling, repository checks and image package scans verified locally. High Debian advisories and hosted controls remain open. [Threat model](security.md) |
| H. Functional controls | PASS | Audit and recheck invoke the engine, report controls use returned observations, and the fictional example identifies its provenance. Provider-dependent features return explicit availability states. |
| I. Copy | PASS | The application uses observation-specific evidence and remediation wording, marks approximation and explains error recovery. Evidence is preserved in the rendered workflows below. |
| J. Architecture | PASS | Shared fetch and score pipeline, compatible clients, bounded concurrency, explicit configuration and checked APIs. There is no database migration. [Architecture and operations](operations.md) |
| K. Performance and accessibility | PARTIAL | Lab rendering, sustained HTTPS load, native extension startup, real Chrome zoom, keyboard navigation and selected Narrator announcements are recorded. Live AI latency, physical mobile, field data and broader assistive-technology coverage remain open. |
| L. Workflows | PASS (local) | Local guest and operator journeys, fixture-based failure and recovery, real public-page audits, Streamlit and the installed extension are recorded. Test scope and platform evidence are listed below. |
| M. Visual review | PASS (local) | Real desktop and mobile captures and a recorded audit walkthrough were reviewed. See **Visual evidence** below. |
| N. Deployment and operation | PASS (local) | Production-mode Compose, local TLS, private API and dashboard, target image builds and verification are recorded. Hosted rollout awaits an authorized target and its credentials. [Deployment](deployment.md) |

Product decisions followed the evidence available to the application. Same-page comparison stays in the tab so users can verify fixes without creating a persistent store of audited URLs. Site-wide crawling, competitor comparisons and exports were considered. A crawl would expand the fetch policy and require explicit site scope, resource budgets and robots handling. Competitor metrics would require sources this app does not have. The current remediation workflow offers copyable fixes and evidence without adding an export format before a concrete sharing workflow is established. Lab and field performance remain distinct from server fetch time.

## Release verification

The Windows Python 3.11.18 and 3.12.16 runs for the AI deadline change each passed 494 tests with one POSIX-only skip. The Windows 3.11.18 coverage run measured 91% API coverage. The earlier Linux Python 3.12.10 run passed all 486 tests as UID 10001 with Node and Git available, also at 91% coverage. Ruff lint and formatting, mypy and repository security checks passed. Mypy uses the active interpreter's version, and the HTTP transport and exception registrations model the dependency contracts without per-line suppressions.

The rebuilt AMD64 production-mode stack returned 23 scoring 1.7 checks for both Example Domain and W3C, with scores of 70 and 91. Streamlit rendered ten metrics using the real API. The standard six-case HTTPS integration suite passed and cleaned up its disposable images. The frontend lockfile audit reported zero advisories. A fresh Python runtime and audit-tool environment reported zero known package advisories across 82 installed distributions. These package checks supplement the separate OS inventory results. [Docker storage audit](docker-storage-audit.md)

A December 11 Windows run used the current API with the production fetcher.
Readiness returned HTTP 200 and a bearer-protected audit without a token
returned 401. Authenticated audits of Example Domain and W3C each returned
23 version 1.7 checks, with scores of 69 and 90. Gemini reported its
configuration-dependent state and both deterministic reports remained available.
A separate guest browser run at 390 × 844 CSS px served the built React app
and real API from one loopback HTTPS origin. It audited and rechecked
Example Domain, rendered the comparison, expanded a finding and opened
Page X-ray. Both audits returned 23 checks and score 69. Chromium trusted the
disposable server key for that session. Guest test mode supplied the local
Turnstile path. The host and browser observations are separate from the earlier Caddy runs.

## Optional AI deadline in authenticated audits

The extension and Streamlit now pass their remaining response budget to the
authenticated URL endpoint. Fetching and scoring consume part of that budget.
The API cancels optional Gemini work when the budget runs out and returns
the completed SEO report with a separate AI timeout state.

A local Windows loopback HTTP run used the real Uvicorn application, controlled
page HTML and a Gemini SDK transport configured to wait 12 seconds. The
extension's JavaScript API client ran with simulated Chrome settings, tab
and permission APIs. It returned 23 checks and score 88 in 9.08 seconds. The
dashboard's HTTP client returned the same report in 1.83 seconds against a
two-second test deadline. Each Gemini attempt was cancelled before a retry.
The configured extension origin's CORS preflight returned HTTP 200.
Two separately run installed-Chromium tests passed for options and storage
failure handling. The Windows Python 3.11 and 3.12 suites each passed 494
tests and skipped one POSIX-only test. The delayed-provider run excluded
the native toolbar.
Live Gemini and hosted ingress remain unverified.
[Client and server contract](ai-integration.md)

## Browser compatibility and keyboard navigation

On December 11, 2026, the fixture-backed Playwright suite on Windows returned
25/25 Chromium, 24/25 Firefox and 25/25 WebKit. The run used
`npx playwright test --browser=all --workers=2` from `web/`. It covered guest
and operator views, keyboard navigation, comparison, controlled failures,
responsive layouts and automated accessibility checks.

Windows WebKit skipped the implicit links in its default Tab sequence. Both
bypass links now explicitly enter that sequence and keyboard activation
moves focus to the main content. Page X-ray now compares mouse and pen motion
with the last guest workspace position. The tested navigation and focus
scrolls preserve the keyboard-selected finding under a stationary pointer.
Moving the pointer still previews the newly pointed finding. The focused
desktop pin and its evidence matched in the reviewed 1440 CSS px capture.
The reviewed 390 CSS px capture retained the schematic and compact navigation.
[Desktop WebKit capture](../web/review/product-qualification/webkit-xray-focus-1440.png) · [Mobile WebKit capture](../web/review/product-qualification/webkit-xray-390.png)

Firefox 159.0 reported `Page crashed` after an axe scan when Playwright
resolved the guest input by its label. The crash reproduced on a standalone
HTML fixture with a labeled section. Playwright 1.66.0 ships a Firefox build
with the upstream fix. Firefox 162.0 passed the standalone reproduction and
the original guest test with its accessibility assertions intact.
[Upstream regression report](https://github.com/microsoft/playwright/issues/44135) · [Playwright 1.66 release](https://github.com/microsoft/playwright/releases/tag/v1.66.0)

The Playwright 1.66.0 reruns passed all 75 browser cases on Windows. Chromium
160.0.8195.19, Firefox 162.0 and WebKit 27.2 each passed 25/25 with two workers.
The fixtures, per-view accessibility scans and keyboard assertions stayed in
place. Frontend lint, type checking, the production build, 91 unit tests and
both fixture integrity checks passed. The updated development lockfile
reported zero npm advisories.

Physical iOS and macOS Safari remain unverified. Playwright captures go into
each test's output directory so reruns cannot replace archived visual evidence.

## Browser extension startup

On Windows, the unpacked extension's native toolbar action was opened in five fresh Chromium 158 profiles. Each profile had a disposable API setting and no audit request was submitted. The harness focused its browser window before timing the action API call through completion of loading and the Analyze button becoming enabled. The document's first contentful paint used the popup navigation as its time origin. [Raw samples and platform](../web/review/product-qualification/extension-startup-timing.json) · [Reproduction command](development.md#browser-extension-startup-timing) · [Chromium action API](https://developer.chrome.com/docs/extensions/reference/api/action#method-openPopup)

| Metric | First open, 5 profiles | Subsequent opens, 100 samples |
| --- | ---: | ---: |
| Action call to loaded and enabled | Median 545 ms, range 392–704 ms | Median 58 ms, p95 84 ms |
| Popup navigation to first contentful paint | Median 220 ms, range 176–380 ms | Median 80 ms, p95 100 ms |

At the measured revision, the HTML, stylesheet and two scripts totaled 23,034 packaged bytes. The manifest declares no background worker or content scripts. The startup path reads extension storage and the active tab, and the audit call is bound to Analyze. First use was slower even after the browser and options page had loaded. The timing includes Chromium's native popup work, so it cannot isolate the browser's contribution from the extension code. The measurement covers startup only. The separately recorded Linux journey verifies the permissions and real HTTPS analysis of a fixture. [Installed extension recovery results](../web/review/product-qualification/extension-recovery-checks.txt)

## Font transfer and cache validation

Hanken Grotesk and JetBrains Mono now ship as fingerprinted WOFF2 assets through Vite. The full glyph maps, weight axes, outlines, hints, font names and license records remain intact. The conversion used fontTools 4.69.1 with glyf and hmtx transforms disabled. Decoded tables matched the originals apart from the container checksum and flag and an empty JetBrains Mono signature table omitted in conversion. The original files remain available in Git history. [Font conversion evidence](../web/review/product-qualification/font-transfer.json) · [OFL webfont guidance](https://openfontlicense.org/ofl-faq/)

The combined asset size went from 320,100 to 138,992 bytes. With Caddy's existing compression enabled, Chromium measured 169,311 encoded response bytes for the original fonts and 138,992 for WOFF2, an 18% reduction on a cold load. Each version was tested through local HTTPS in 11 fresh browser contexts. Desktop lab median observed LCP moved from 180 to 116 ms. The throttled mobile median moved from 1,924 to 1,916 ms, while median form readiness was 2,275 and 2,314 ms. The mobile timings provide no consistent latency improvement in this sample. [Measurements](../web/review/product-qualification/font-transfer.json)

The before-and-after screenshots matched pixel for pixel for the desktop and mobile landings and Summaries, the mobile Fix list, and the 320 px Fix list. The final full-page landing renders were inspected at 1440 and 390 CSS px. [Desktop landing](../web/review/product-qualification/font-landing-1440.png) · [Mobile landing](../web/review/product-qualification/font-landing-390.png)

Caddy returned `font/woff2` with a one-year immutable cache policy for both fingerprinted assets. Its HTTPS probe used the disposable CA. Lint, type checking, the production build, fixture integrity, 91 unit tests, 25 local Chromium tests and six HTTPS integration tests passed.

## Browser rendering and keyboard focus at 200% zoom

The guest workflow was measured against the built React app behind local Caddy and FastAPI. The browser submitted a controlled noindex fixture and received 23 checks in all 12 runs. Five fresh Chromium contexts per performance profile yielded these medians.

| Profile | First contentful paint | Observed LCP before interaction | Form ready after session | Submit to visible Summary plus two frames |
| --- | ---: | ---: | ---: | ---: |
| Desktop, 1440 CSS px | 128 ms | 128 ms | 176 ms | 63 ms |
| Mobile emulation, 390 CSS px | 1,792 ms | 1,792 ms | 2,137 ms | 578 ms |

The mobile profile used 4× CPU slowdown, 150 ms network latency, 1.6 Mbps down and 0.75 Mbps up. The performance stack raised only its disposable per-IP and global guest minute budgets to support repeated runs. Chromium accepted the disposable Caddy certificate exception. The harness independently checked HTTPS with the generated CA. The timings describe lab runs on a Windows host with a controlled origin. Real-device and field performance remain unverified. [Browser measurements](../web/review/product-qualification/browser-rendering-and-zoom.json)

The first keyboard check at Chrome's actual 200% page zoom reached “Show on X-ray” while the control was still below the viewport. The previous smooth scroll eventually revealed it. The compact report now brings keyboard focus into view immediately and reserves space for the fixed bottom bar. After two animation frames, the focused control ended at 209 CSS px and the bar began at 382 CSS px. Enter opened the selected finding in Page X-ray. The landing, Summary and Fix list fit within 320 and 390 CSS px and within Chrome's 720 CSS px layout at 200% zoom.

Viewed the final landing and Summary renders at 1440 and 390 CSS px. The form stayed first in mobile reading order, and report priority, keyboard focus and the bottom navigation remained visually distinct. [Desktop landing](../web/review/product-qualification/rendering-landing-1440.png) · [Desktop Summary](../web/review/product-qualification/rendering-summary-1440.png) · [Mobile landing](../web/review/product-qualification/rendering-landing-390.png) · [Mobile Summary](../web/review/product-qualification/rendering-summary-390.png) · [320px Fix list](../web/review/product-qualification/rendering-fix-list-320.png) · [200% Summary](../web/review/product-qualification/zoom-200-summary.png) · [200% keyboard focus](../web/review/product-qualification/zoom-200-evidence-focus.png)

The focused-action regression failed before the CSS change and passed afterward. All 91 web unit tests, 25 Chromium tests and six HTTPS integration tests passed. Fixture integrity, lint, type checking and the production build passed.

## Debian 13 runtime qualification

The API and dashboard now use the official Python 3.11.18 slim Trixie image, pinned by its multi-architecture digest. Debian 13 fixes the critical SQLite issue still present in Bookworm. The migration rebuilds the two service images with the same Python minor version and runtime requirements. The services keep their existing container users, commands and interface contracts. [Debian 13 release](https://www.debian.org/releases/trixie/) · [Debian SQLite advisory](https://security-tracker.debian.org/tracker/CVE-2025-7458)

Trivy scanned both Linux AMD64 image archives directly with the same December 11 database as the Bookworm comparison. Each image had 87 installed OS packages, zero critical findings and 47 high findings without reported fixed versions. Bookworm had 2 critical and 69 high package matches per image. Caddy retains its prior zero-finding result. [Image scan evidence](../web/review/product-qualification/runtime-image-scan.json)

All three services became healthy in a disposable production-mode stack. The rebuilt API and dashboard started as UID 10001 and passed dependency consistency checks. The authenticated local HTTPS audit of Example Domain returned 23 checks and score 70. The Streamlit AppTest submitted the same URL to the real API on the private Compose network and rendered ten metrics. Python tests passed with 485 successes and one Windows skip. The skipped POSIX account-file permission check passed separately in the rebuilt non-root Linux API image. Ruff, the CI mypy target and repository security checks passed.

The browser harness reproduced a missing local CA immediately after Compose startup. Caddy previously had no integration healthcheck, so Compose could return after the process started while its CA was still being initialized. The shared integration healthcheck now requires the local CA and a certificate-verified HTTPS request through Caddy to API readiness before Windows and CI copy the certificate. All six browser cases passed with the final healthcheck and default timeouts in 19.9 seconds. The separate load smoke run completed 73 authenticated fixture audits and four readiness probes without errors over two two-second windows.

All three Linux ARM64 images built and started under Docker Desktop emulation on the Windows AMD64 host. Caddy served local HTTPS, and liveness and readiness returned HTTP 200. The same public-page audit returned 23 checks with score 70, and Streamlit rendered ten metrics against the ARM64 API. Both Python containers reported `aarch64`, ran under UID 10001 and passed dependency consistency checks. The direct ARM64 scans matched the current AMD64 result. Caddy had zero OS findings, and each Debian image had zero critical and 47 high findings without reported fixed versions. Native ARM64 hardware and hosted ingress remain unverified. [Image scan evidence](../web/review/product-qualification/runtime-image-scan.json)

## Sustained HTTPS load on Debian 13

Two 195-second runs used the same API and Caddy image layers and the same 60 ms loopback origin. The original probe loop waited one second after each readiness response and sent 194 probes. The revised harness scheduled one probe per second from each window's start and reported any missed slots. It completed 12,237 valid audits and all 195 planned probes without failures or missed slots.

| HTML size | Callers | Window | Audits/s | Audit p95 | Fetch p95 | Readiness p95 from scheduled time |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 5,590 bytes | 1 | 15 s | 14.72 | 69.55 ms | 62.96 ms | 20.39 ms |
| 5,590 bytes | 4 | 60 s | 51.45 | 86.05 ms | 74.29 ms | 21.01 ms |
| 5,590 bytes | 8 | 90 s | 86.30 | 100.81 ms | 83.98 ms | 24.91 ms |
| 281,597 bytes | 4 | 30 s | 38.30 | 109.00 ms | 91.30 ms | 40.70 ms |

The API used 64.74–75.31 MiB across 39 container samples and peaked at 59.07% sampled CPU. In both runs, the guest burst admitted two visitors, returned HTTP 429 with a one-second retry delay to two visitors, and accepted a retry. The large lexical fixture returned the expected 100,003 visible words and 100,001 occurrences of `solar`. These runs used closed-loop callers and a controlled origin. Hosted performance, remote-origin variability and fixed offered load through HTTPS remain unverified. [Both load runs](../web/review/product-qualification/trixie-sustained-load.json) · [Reproduction command](development.md#local-sustained-load-check)

## Runtime image refresh

The initial update moved the API and dashboard to Python 3.11.18 on Debian Bookworm. The web image uses Caddy 2.11.9 with Alpine 3.24.4. The Dockerfiles pin both multi-architecture image indexes. Both indexes include Linux AMD64 and ARM64 manifests. CI validates the Caddyfile from the same web image it builds. Local Caddy validation passed with both example deployment hostnames and loopback integration hostnames. [Python 3.11.18 release](https://www.python.org/downloads/release/python-31118/) · [Caddy 2.11.9 release](https://github.com/caddyserver/caddy/releases/tag/v2.11.9)

The Dockerfiles apply OS package updates from the distributions' signed repositories at build time. These updates can vary across fresh builds of the same base image digest.

Trivy 0.77.0 scanned Linux AMD64 API and Caddy image archives against the same December 11, 2026 database snapshot before and after the refresh. Caddy went from 2 critical and 42 high findings to zero OS package findings. The API went from 9 critical and 129 high findings to 2 critical and 69 high. The dashboard archive scan timed out. The baseline dashboard and API images had identical Debian release metadata and dpkg status checksums, as did the updated pair. The dashboard OS counts use those matched inventories. The refreshed Debian images still had critical SQLite and zlib source-package matches. Debian marks the Bookworm SQLite package affected. Debian also says its Bookworm zlib binary excludes the MiniZip code implicated by the zlib advisory. Trivy reported no available fixed versions for the remaining critical and high findings in the refreshed API. Counts are package-advisory matches for installed OS packages. [Image scan evidence](../web/review/product-qualification/runtime-image-scan.json) [Trivy release](https://github.com/aquasecurity/trivy/releases/tag/v0.77.0) · [Debian SQLite advisory](https://security-tracker.debian.org/tracker/CVE-2025-7458) · [Debian zlib advisory](https://security-tracker.debian.org/tracker/CVE-2023-45853)

All three rebuilt services became healthy in a disposable production-mode Compose project. Caddy alone published a port, bound to loopback. HTTPS returned 200 for the app, liveness and readiness. Guest session endpoints returned 404 on both hosts with guest mode disabled. An authenticated audit fetched Example Domain through the production transport and returned 23 checks with score 70. The project and its disposable volumes were removed. Python 3.11.18 passed 485 tests with one POSIX-only skip. The final container and deployment configuration checks passed all 13 tests. All six local HTTPS browser cases passed with a 60-second per-test allowance. Earlier runs hit the default 30-second deadline in the screenshot-heavy operator case. That case completed in 47.5 seconds on the final run. This initial refresh verified Linux AMD64 execution.

## Scoring 1.7 follow-up

The HTML source parser now preserves tag-shaped text in titles and textareas. This prevents that text from creating false robots, heading, link or image observations. The encoding scan uses the same tokenizer behavior, and titles that reach the end of the input retain their text. Chromium parsed the regression examples into the same title and structural counts as the analyzer. [Scoring rules](seo-scoring.md)

Python 3.11.7 and 3.12.10 each passed 485 tests with one POSIX-only skip. Python 3.11.18 passed all 82 parser and fetcher tests using its native text-element tokenizer. Ruff, mypy and repository security checks passed. All 91 web unit tests and six local HTTPS browser tests passed. The Caddy suite included a guest audit that excluded tag-shaped textarea text from heading and image counts. Live Example Domain and W3C audits returned 23 checks each, with scores of 70 and 91. [Example Domain](https://example.com/) · [W3C](https://www.w3.org/)

## Turnstile browser and startup follow-up

The live Cloudflare script loaded on loopback HTTPS, but the widget stayed empty because the browser waited for a readiness callback after the script had already loaded. The workbench now renders from the loaded API. A browser run with Cloudflare's public test keys received a token, submitted it through the guest form, and displayed the expected recovery message after HTTP 403. The live test response reported `example.com` without an action, so the application rejected it under the configured hostname and action checks. Successful verification with a production widget remains unverified. [Desktop widget](../web/review/product-qualification/turnstile-widget-desktop.png) · [Mobile widget](../web/review/product-qualification/turnstile-widget-mobile.png) · [Cloudflare test response](https://developers.cloudflare.com/turnstile/troubleshooting/testing/#validation-response)

Production startup now rejects documented dummy credentials and omits input values from configuration tracebacks. A startup probe verified the refusal and confirmed that no supplied credential values appeared in the exception. Python 3.11 and 3.12 each passed 482 tests with one POSIX-only skip. Ruff, mypy, and repository security checks passed. All 24 local Chromium tests passed. The web unit suite reported timeouts while the browser and Docker checks were running concurrently. A separate run with two Vitest workers passed all 91 tests.

## Gemini request and response follow-up

The pinned Google Gen AI SDK now sends each operation's task and application rules as a system instruction. The user message contains the serialized input data. The regression test inspects the SDK's actual request body with an isolated transport and checks that fetched text stays in the user message. The default `gemini-3.8-flash` remains a documented stable model with structured output. [AI integration](ai-integration.md) · [Google model reference](https://aistudio.google.com/docs/models/gemini-3.8-flash)

Article generation and metadata boost previously returned HTTP 500 after receiving a valid typed result. The routes now validate the serialized fields against the same public response schemas. The regression tests exercise typed service results. A separate authenticated API run used the real SDK with controlled provider HTTP responses and fetched Example Domain through the production transport. Recommendations, article generation and boost all returned HTTP 200. The dashboard client parsed both AI-only responses. The audit score was identical with and without recommendations, and the recommendation evidence matched an observed check. Python 3.11 and 3.12 each passed 477 tests with one POSIX-only skip. Ruff, mypy and repository security checks passed. Live Gemini generation and output quality remain unverified.

## Production Compose and ingress follow-up

A fresh production-mode Compose run failed because Docker assigned Caddy's fixed address, `172.30.0.2`, to the API before Caddy started. An API-first replay confirmed the address and reproduced Caddy's startup error. The Compose network now allocates dynamic addresses from `172.30.0.128/25`. The API still trusts only Caddy's fixed address. Existing installations need a scheduled network recreation that preserves Caddy's volumes. [Deployment guide](deployment.md)

The same startup sequence then assigned `172.30.0.129` to the API and `172.30.0.2` to Caddy. The API, dashboard and Caddy all became healthy. Only Caddy published a port, which the disposable test bound to loopback. HTTPS returned 200 for the app, liveness and readiness, and 404 for guest sessions on both hosts with guests disabled. A bearer-authenticated audit fetched Example Domain through the production transport and returned 23 checks with score 70. The local project and test volumes were removed.

The Windows HTTPS browser harness and CI validation now use the Caddyfile shipped in the web image. All six browser tests passed with the local test accounts and controlled responses, including the enabled guest journey, app-domain HSTS, extension API isolation and API-domain response headers. Both hostname configurations passed Caddy validation. The local run used Caddy's disposable local CA. Public DNS, public certificate issuance, hosted ingress and live Turnstile remain open. [HTTPS verification command](development.md#authenticated-https-integration-test)

## Scoring 1.6 follow-up

Inert HTML template fragments previously polluted page-level observations. A template could add an extra title, introduce a false `noindex` finding, or change the heading, link, image and structured-data evidence. Those observations now skip template fragments. The canonical check can still report a declaration inside a template as excluded evidence. The report contract stays compatible with historical audits, and comparisons require a matching scoring version. [Scoring rules](seo-scoring.md)

Both Python versions passed 475 tests with one POSIX-only skip per run. Ruff, mypy, repository security checks, 91 web unit tests, fixture integrity, lint, type checking and the production build passed. Six browser tests passed through local HTTPS with Docker and Caddy. The controlled guest audit retained one active title and passed the robots check even though its template declared `noindex`. The resulting report was inspected at 1440px and 390px. The production fetcher returned 23 checks on Example Domain and W3C, with scores of 70 and 91. [Example Domain](https://example.com/) · [W3C](https://www.w3.org/)

## Scoring 1.5 follow-up

The production fetcher now selects and records the document encoding before the analyzer reads text. Supported sources include the byte-order mark, HTTP charset, early HTML meta and XML encoding signals. The report explains the selection and flags byte replacement. Undeclared responses retain a deterministic UTF-8 fallback. [Scoring rules](seo-scoring.md)

Pytest passed 468 tests on Python 3.11 and 3.12, with one POSIX-only test skipped on Windows. Ruff, mypy, the repository security check, 90 web unit tests, web lint, type checking and the production build passed. All six local Docker/Caddy browser tests passed. The controlled Windows-1252 audit rendered the accented title, en dash and euro sign at 1440 and 390 px. The production fetcher also returned the Japanese title and Shift_JIS HTML declaration on Aozora Bunko and the UTF-8 HTTP charset on Example Domain. [Desktop report](../web/review/product-qualification/legacy-encoding-desktop.png) · [Mobile report](../web/review/product-qualification/legacy-encoding-mobile.png) · [HTTPS integration results](../web/review/product-qualification/encoding-caddy-checks.txt) · [Aozora Bunko page](https://www.aozora.gr.jp/cards/000148/files/789_14547.html)

## Scoring 1.4 follow-up

Canonical evidence now includes eligible declarations from the HTML head and the final HTTP `Link` response fields. Conflicting targets create a high-priority finding with both sources visible in Page X-ray. Matching duplicates and declarations outside the supported context have their own review findings. A declared URL is an observation about the fetched source. [Scoring rules](seo-scoring.md)

Pytest passed 458 tests on each of Python 3.11 and 3.12, with one Windows skip per run. The 90 web unit tests, 24 local Chromium tests, lint, type checking, production build, Ruff, mypy and repository security checks passed. The production fetcher returned a same-host canonical on MDN's Link reference and a missing declaration on Example Domain. All six local HTTPS integration tests passed behind Caddy, including a browser assertion that checks the two canonical sources in the existing guest audit request.

[Desktop conflict evidence](../web/review/product-qualification/canonical-conflict-desktop.png) · [Mobile conflict evidence](../web/review/product-qualification/canonical-conflict-mobile.png) · [HTTPS integration results](../web/review/product-qualification/canonical-caddy-checks.txt)

## Scoring 1.3 follow-up

The robots check now preserves the crawler scope and source of supported directives. Googlebot-specific and generic indexing restrictions can produce blocking findings. Restrictions aimed at Google News or another crawler produce a separate review item. The reported scope survives from independently received header fields through the engine, findings resolver, and Page X-ray. The bundled historical report retains its original scoring version. [Scoring rules](seo-scoring.md)

Fresh verification used the existing lockfiles. Pytest passed 453 tests on Windows under both Python 3.11 and 3.12, with one POSIX permission-test skip per run. Ruff, mypy, repository security checks, web lint, type checking, and the production build passed. The web suites passed 90 unit tests and 24 local Chromium tests. All six disposable Docker/Caddy browser tests passed. The analyzer returned version 1.3 with 23 checks for both Example Domain and W3C through the production fetcher. The new regression cases cover News and other crawler scope, generic `none`, Googlebot-specific `noindex`, and distinct response headers.

[Desktop Page X-ray](../web/review/product-qualification/robots-xray-desktop.png) · [Mobile Page X-ray](../web/review/product-qualification/robots-xray-mobile.png) · [Caddy verification](../web/review/product-qualification/robots-caddy-checks.txt)

The following sections retain the version 1.2 qualification record. Production qualification remains partial.

## Candidate and acceptance

Baseline `fc588cdbfb0b751b607bc540b5ffe306bac26d8c`, the S2-C1 branch with the Evidence Ledger and guest report. Candidate branch `codex/product-qualification` lives in an isolated worktree. The original branch and its four untracked paths were preserved. No remote branch or public deployment was changed.

| Gate | Status | Evidence |
| --- | --- | --- |
| Product and UX | PASS | Audit-first opening, interactive inspection layers, live evidence, actionable fixes and same-page comparison. Removed unwired controls. |
| Deterministic engine and contracts | PASS | Scoring 1.7 over the same stable 23 checks. Findings and scores reconcile in the validated response. The historical fictional fixture retains its own scoring version. |
| Guest and operator workflows | PASS | Built React app through same-origin FastAPI over loopback HTTPS with production fetching. Two public pages, same-page rerun, missing-page error, operator sign-in, protected analysis and sign-out. |
| Streamlit | PASS | Streamlit AppTest submitted a public URL to the live HTTPS API using a disposable bearer credential and rendered ten report metrics. |
| Chrome extension | PASS (local) | Installed unpacked in Chromium 158. Windows verified options and storage failure handling. Linux verified native permission grant and denial, authenticated audit and recovery over local HTTPS. |
| AI | PARTIAL | 28 Gemini boundary tests, including unknown and passing check IDs and deterministic evidence. Live provider credentials were unavailable in the qualification environment. |
| Security | PARTIAL | Repository checks, local auth/session/CSRF/redirect/fetch-limit fixtures and current dependency scans. API, dashboard and Caddy OS inventories were scanned on Linux AMD64 and ARM64. Debian Trixie has no critical OS findings and retains 47 high findings per image. Those findings, production Turnstile, ingress and abuse limits remain open. |
| Accessibility and performance | PARTIAL | Inspected 1440px and 390px renders, keyboard interaction, automated landing checks, and sustained local API load. Windows Narrator confirmed selected guest audit announcements. Remaining assistive-technology journeys, real phones and hosted performance stay open. |
| Containers and local HTTPS routing | PASS | API, Caddy and dashboard images built. Six disposable Caddy browser integrations passed after a transient npm registry connection reset. |
| Public readiness | PARTIAL | Local release candidate. Live infrastructure, production provider configuration and operational sign-off remain open. |

## Product decisions

SEO Sensei serves the developer who has one URL and needs to know what to fix and whether the change worked. Screaming Frog provides wide crawling and extraction. Ahrefs and Semrush aggregate issues across large site audits. Search Console can report Google's actual inspection and index data for authorized properties. PageSpeed Insights combines field and lab evidence, while Lighthouse runs a lab audit. Those inputs would require additional crawling, accounts, real test infrastructure or all three. The existing one-page fetch, evidence schema and prioritized report made a recheck workflow the strongest incremental addition. [Screaming Frog](https://www.screamingfrog.co.uk/seo-spider/) · [Ahrefs Site Audit](https://ahrefs.com/site-audit) · [Semrush Site Audit](https://www.semrush.com/siteaudit/) · [Search Console URL Inspection](https://support.google.com/webmasters/answer/9012289) · [PageSpeed Insights](https://developers.google.com/speed/docs/insights/v5/about) · [Lighthouse](https://developer.chrome.com/docs/lighthouse/overview)

The landing page borrows the idea of making a system's layers visible from Zajno's OPTIKKA concept. The audit form leads the page, and adjacent controls reveal what the engine checks. The isolated Northstar example supplies a complete fictional result with provenance. The visual review shortened the desktop title wrap, removed the duplicate entry action, repaired the mobile skip-link presentation and kept the report schematic honest about the header and footer. [Design brief](../DESIGN.md) · [Zajno reference](https://dribbble.com/shots/26057663-Landing-Page-for-an-AI-Powered-Design-System)

## Feature inventory

| Feature | Disposition and data | Verification |
| --- | --- | --- |
| Audit intake and inspection layers | Improved. HTTPS guest session, URL form and interactive descriptions of checks. Fictional example remains a deliberate choice. | Desktop and mobile Chromium, keyboard selection, error recovery and real guest audit. |
| Fix list and Page X-ray | Preserved and clarified. FastAPI findings supply priority, evidence and suggested actions. X-ray draws supported source signals without loading audited page markup into the browser. | Fixture navigation and live evidence from Example Domain and W3C. |
| On-page and previews | Preserved. Returned metadata, headings and social attributes. Approximate text samples. | Playwright browser coverage across narrow and wide layouts. |
| Verify fixes | New. The previous and latest successful guest reports stay in the current tab. Matches stable check IDs when requested URL, final URL and scoring version permit comparison. Changed findings expose the observed evidence from both runs. | A live recheck detected stable results. Controlled Playwright coverage verified the formerly failing check becoming a pass after a failed recheck. |
| SEO checks | Improved. Source-order H1–H6, strict JSON-LD, scoped robots directives, HTTP and HTML canonical evidence, declared encoding and text-only or inert element boundaries improve the observations. | Engine regressions and scoring 1.7 responses from public HTML through authenticated HTTPS. |
| Gemini recommendations | Improved. Candidate fixes cite a known warning or failure; the server supplies the issue title and evidence. Generated explanation, priority and action stay advisory. | Controlled SDK responses and failure-path tests cover recommendations, article drafts and metadata suggestions. Live provider execution remains open. |
| Streamlit and Chrome extension | Authenticated clients. Streamlit uses a server bearer credential. The extension uses the selected API origin and a locally configured token. | Live Streamlit audit. Installed Chromium verified permission grant and denial, a manual retry after a controlled rate-limit response, and a successful HTTPS audit after restoring a valid token. |

## Architecture and issue register

React validates the guest or operator response before creating its in-memory report. FastAPI applies the appropriate origin, session or token authorization, request and resource bounds, then dispatches the single-page fetch through SafeFetcher. SafeFetcher checks destinations and redirects before returning HTML and response metadata. The pure engine constructs observations and scores. The findings resolver assigns impact, source categories and suggested fixes. Optional Gemini calls are a separate authenticated operation. Caddy serves the compiled React app and proxies the relevant namespaces. Streamlit and the Chrome extension use the authenticated API service. The project has no audit database or report migration.

| Severity | Issue | Resolution |
| --- | --- | --- |
| High | Fresh Python dependency audit reported advisories in installed packages used by the API and dashboard. | Updated FastAPI, Uvicorn, Streamlit, python-dotenv and pytest. Clean 69-package environment passed `pip-audit`. Addressed Starlette's exception traceback reset by allowing the application exception object to carry normal Python traceback state. |
| High | Frontend development toolchain reported critical, high and moderate advisories. | Updated the ESLint and TypeScript ESLint pins and the transitively resolved packages. Full and production npm audits reported zero. |
| High | Generated recommendations could supply an arbitrary evidence string. | Validation ties each result to a measured warning or failure. The API derives evidence and issue labels from the matched check. |
| Medium | A configured Gemini provider could outlast the extension's combined analysis request. | Resolved on the updated API and clients. Controlled real HTTP verified optional cancellation and preservation of the report before the client deadlines. |
| Medium | Heading hierarchy was inferred from the presence of levels across the document. | Observe H1–H6 in source order, retain existing grouped response fields and version the changed scoring behavior. |
| Medium | Scalar/nonstandard JSON-LD could pass the parseability check. | Compare strict object and array document roots. Isolate malformed blocks. |
| Medium | Default transport logs could include a full URL. | Disable transport logging below warning. Normal request and fetch metadata remain available through bounded structured application logs. |
| Medium | Fixed mobile navigation obstructed a specialist report action. | Reserve layout clearance for the fixed navigation. Browser reflow and bottom clearance pass across tested widths. |
| Medium | Dead keyword input and future module entries created false affordances. | Removed them. The retained controls navigate to supported routes or invoke real operations. |
| Medium | Header and footer explanations inferred absence from missing inspection data. | Report that those areas are outside the checks. |
| Partial | HTML parser fidelity. | Versions 1.4 through 1.6 add HTML and HTTP canonical evidence, bounded encoding selection and inert template handling. General malformed HTML recovery and browser-rendered content remain open. [Robots directives](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag) · [JavaScript SEO](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics) |
| Resolved locally | A single fetch lock serialized concurrent audits. | SafeFetcher now leases one exclusive client per audit, up to the existing connection limit. Each revalidated origin and address controls its own reusable connection. Eight local callers reached 85.80 audits/s at 101 ms p95. |
| Open | SSRF and resource behavior in hosted infrastructure. | Existing per-hop validation, private-address rejection, DNS pinning and budgets are covered by local fixtures. Deployment-specific egress, proxies and load require a staged environment. |

## Verification

| Command or check | Result |
| --- | --- |
| `uv pip install --python <fresh-python> -r requirements-dev.txt` and `uv pip check` | 69 packages installed, compatible. Python 3.11.7 on Windows. |
| `python -m pytest -q` | 448 passed and 1 POSIX mode-check skip on both Python 3.11.7 and 3.12.10. Two upstream deprecation warnings from AnyIO and Starlette testing. |
| `python -m ruff check backend tests tools`, `python -m ruff format --check backend/app tests tools`, `python -m mypy backend/app`, `python tools/security_checks.py` | Passed. |
| `uvx --python 3.11 pip-audit --path <fresh-env>/Lib/site-packages --progress-spinner off` | No known vulnerabilities found. |
| `npm ci`, `npm run lint`, `npm run build`, `npm test` | Clean install, lint and typecheck/build passed. 90 Vitest tests and both fixture equality checks passed. |
| `npm run test:e2e -- --workers=3` | 24 Playwright tests passed. Includes reflow, long findings, keyboard and evidence navigation, controlled guest and operator behavior, example provenance, recheck and failure handling. |
| `npm audit`, `npm audit --omit=dev` | Zero reported vulnerabilities. |
| `node --check` on three extension scripts, five extension static tests, and installed-browser Playwright tests | Static checks and both Windows options tests passed. The baseline Linux replay passed 4 of 5 and timed out after reopening the popup. The revised test waits for settings and focus before sending a native key. All five cases passed on two fresh stacks, including on supported Node 24.14.0, behind disposable Caddy and FastAPI with certificate validation enabled. The API used controlled page fixtures. [Baseline excerpt](../web/review/product-qualification/extension-linux-checks.txt) · [Recovery test results](../web/review/product-qualification/extension-recovery-checks.txt) |
| `pwsh -NoProfile -File tests/integration/run_phase2d_local.ps1` | 6 passed on Docker Desktop. The API and Caddy reported healthy. HTTPS probes covered configured CORS, foreign-origin rejection and legacy authorization. The disposable project was removed. |
| `docker compose --env-file .env.example -f compose.yaml config --quiet` with `ENV_FILE=.env.example` | Production and development overlay interpolation passed. `caddy validate` passed with disposable production-shaped host settings. |

The live browser run served the built frontend at `/index.html` alongside the real FastAPI routes on a disposable loopback HTTPS listener. Chromium was scoped to that server certificate's public key; the machine trust store was unchanged. Guest Turnstile test mode applied only to this listener. Example Domain returned 23 checks with eight actionable findings and score 70. The recheck returned the same actionable states. W3C returned 23 checks with three actionable findings and score 91. A missing page returned the safe unavailable result, and the operator audit returned HTTP 200. See [runtime measurements](../web/review/product-qualification/runtime.json) and [dashboard runtime](../web/review/product-qualification/dashboard-runtime.json).

Browser submit-to-summary took 75–184 ms across those three successful sampled guest runs. Fetch durations were about 14–78 ms. The 416-character parser fixture had a 1.067 ms median, 1.612 ms p95 and 93,785 bytes of peak traced Python allocation in the local microbenchmark. The Vite production build produced 125.78 kB gzip JavaScript and 11.89 kB gzip CSS. These are local observations from a small run. [Parser measurements](../web/review/product-qualification/analyzer-timing.json)

## Sustained local load

The Windows Docker Desktop run completed 2,891 authenticated HTTPS audits over four windows totaling 195 seconds of submission time. Every response passed the report checks, and all 195 readiness probes succeeded. The production transport fetched fixed HTML from a 60 ms loopback origin using a test-only resolver. Four guest visitors submitted concurrently with default guest limits. Two received valid reports and two received 429 with a one-second `Retry-After`. A rejected visitor retried after that interval and received a valid report.

| HTML size | Callers | Window | Valid audits/s | Audit p95 | Fetch p95 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 5,590 B | 1 | 15 s | 14.79 | 69.39 ms | 62.77 ms |
| 5,590 B | 4 | 60 s | 15.35 | 264.61 ms | 258.62 ms |
| 5,590 B | 8 | 90 s | 15.31 | 538.83 ms | 531.66 ms |
| 281,597 B | 4 | 30 s | 11.84 | 349.82 ms | 323.28 ms |

The baseline fetch timing included waiting for the shared request lock. The eight-caller run concentrated almost all of its added latency in that interval. The larger HTML fixture returned approximately 16.6 KB per report. Across 39 API container samples, Docker reported 64–76 MiB in use and a peak sampled CPU reading of 31%. The local Docker engine had 12 virtual CPUs and 7.58 GiB of memory. [Baseline load results](../web/review/product-qualification/local-load.json) · [Reproduction command](development.md#local-sustained-load-check)

### Concurrent fetch clients

The updated fetcher holds one bounded client for the full audit, including redirect validation and response cleanup. Connections are reused only for the same scheme, hostname, port and validated address. Cookie state is cleared between hops and callers. Waiting for a client counts against the request deadline. Regression tests cover independent pins for concurrent calls to the same origin, a fresh connection after a DNS address change, cookie isolation and cancellation while queued. [Transport and request limits](security.md#ssrf-and-dnsip-validation)

The same local fixtures, caller counts and submission windows produced 11,907 valid audits and 193 successful readiness probes. The guest burst again admitted two visitors, limited two and accepted a retry. The benchmark overlay raised the authenticated limit to accommodate the higher request rate. The baseline stayed below its lower test limit and recorded zero rate-limit errors.

| HTML size | Callers | Baseline audits/s | Updated audits/s | Baseline audit p95 | Updated audit p95 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 5,590 B | 1 | 14.79 | 14.76 | 69.39 ms | 68.94 ms |
| 5,590 B | 4 | 15.35 | 52.79 | 264.61 ms | 78.80 ms |
| 5,590 B | 8 | 15.31 | 85.80 | 538.83 ms | 100.94 ms |
| 281,597 B | 4 | 11.84 | 26.08 | 349.82 ms | 163.61 ms |

Across 39 API container samples, Docker reported 64–77 MiB of memory and 62% peak sampled CPU. Readiness p95 during the larger-HTML window rose from 13 to 79 ms. Python 3.11 and 3.12 each passed 471 tests with one POSIX-only skip. All six default HTTPS browser tests passed, and single live HTTPS audits of Example Domain and W3C returned valid reports through the revised fetcher. Sustained remote-origin load and production ingress remain unverified. [Updated load results](../web/review/product-qualification/parallel-fetch-load.json)

### Large-page text analysis

Profiling the 281,597-byte fixture identified whitespace normalization and two separate token scans as the main analyzer costs. The analyzer now counts tokens once per visible text chunk, normalizes distinct terms and selects the top ten. Long tokens still contribute to the word count. Terms longer than 80 Unicode code points are omitted from the frequency list, and the API and web validator accept lexical counts up to the configurable fetch-size ceiling.

Fifty alternating runs per version produced identical serialized reports on four fixtures. On the 281,597-byte fixture, median analysis time fell from 40.86 to 12.44 ms and traced peak Python allocation fell from 5.27 to 2.59 MB. A 300 KB fixture with 30,000 distinct terms improved from 42.64 to 32.98 ms at the median. The 109-byte Unicode fixture measured 1.20 and 1.26 ms at the median. [Paired analyzer measurements](../web/review/product-qualification/lexical-paired-timing.json)

The repeated local HTTPS run returned 9,547 valid audits and passed all 193 readiness probes. The larger-document window delivered 27.10 audits/s, compared with 26.08 previously. Its readiness p95 was 83.06 ms, compared with 78.59 ms previously. Short-document throughput was lower across all three caller counts on this repeat. A separate audit through the same local HTTPS stack returned HTTP 200, 100,003 visible words, an exact frequency of 100,001 for `solar`, and a valid 80-code-point Unicode term. Python 3.11 and 3.12 each passed 474 tests with one POSIX-only skip. All 91 web unit tests and six default HTTPS browser tests passed. [HTTPS run](../web/review/product-qualification/lexical-load.json)

An in-process diagnostic exercised the FastAPI routes at a fixed 20 large audits/s with a simulated 60 ms fetch. Readiness latency included time lost when the event loop missed a probe's scheduled start. The two baseline windows recorded 3.98 and 5.74 s p95. The two updated windows recorded 138 and 50 ms p95. This diagnostic isolates the analyzer under fixed offered load. The Debian 13 HTTPS run above provides a separate closed-loop readiness check. [Fixed-rate readiness diagnostic](../web/review/product-qualification/lexical-paired-readiness.json)

## Screen reader evidence

Windows Narrator in Chrome announced the page-address label and help text, the busy submit button, the report score disclosure, the Fix list heading and the expanded noindex finding. The test used a real guest submission with controlled page HTML in a disposable local stack. The immediate success announcement and spoken finding evidence remain unverified. A browser regression assertion separately checks DOM focus on the Summary and Fix list headings. [Narrator transcript and coverage](../web/review/product-qualification/narrator-audit.md)

## Visual evidence

- [Desktop landing, 1440px](../web/review/product-qualification/landing-desktop.png)
- [Mobile landing, 390px](../web/review/product-qualification/landing-mobile.png)
- [Desktop audit summary](../web/review/product-qualification/summary-desktop.png) and [expanded evidence](../web/review/product-qualification/evidence-desktop.png)
- [Recheck comparison](../web/review/product-qualification/comparison-desktop.png)
- [Mobile report](../web/review/product-qualification/summary-mobile.png) and [mobile X-ray](../web/review/product-qualification/xray-mobile.png)
- [Unavailable page](../web/review/product-qualification/missing-page-desktop.png) and [extension options](../web/review/product-qualification/extension-options-configured.png)
- [Extension permission prompt](../web/review/product-qualification/extension-popup-origin-permission-prompt.png) and [API-backed extension audit](../web/review/product-qualification/extension-popup-permission-analysis.png)
- [Extension invalid-token message](../web/review/product-qualification/extension-invalid-token.png) and [successful audit after restoring the token](../web/review/product-qualification/extension-restored-token.png)
- [24-second desktop walkthrough](../web/review/product-qualification/audit-walkthrough.webm) shows a live Example Domain audit, expanded evidence, Page X-ray and the recheck comparison. The two runs returned 23 checks each. The score changed from 69 to 70 as fetch time fell. The comparison showed the same actionable findings.

## Operation and assessment

Use the [README](../README.md) for the local workbench and report steps, the [HTTPS integration workflow](development.md#authenticated-https-integration-test) for a disposable stack, and the [deployment guide](deployment.md) for a managed host. Configure optional AI using a supported model ID and server-side key described in [AI integration](ai-integration.md). The [extension guide](extension.md) covers unpacked installation and configured API access.

The candidate is more useful because the audit now leads to a repeatable verification step. Trust improves where source ordering, strict document parsing and measured evidence replace inferences. The interface shows its inspection model before submission and preserves the established evidence workflow. Maintainability benefits from retaining the single fetcher, existing report contracts and compatible client surfaces. A public release still requires production credential, configuration and infrastructure verification. Assistive-technology coverage is limited to the recorded guest path. Hosted load, site-wide analysis and real field performance measurements remain open.
