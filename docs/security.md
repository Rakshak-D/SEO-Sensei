# SEO-Sensei Fetch Security Model

This document describes the URL-fetching boundary implemented for the SEO crawler and the authentication boundaries around API work. It does not claim that the crawler is a general web browser or that the dashboard is authenticated.

## Supported URLs

Only `http` and `https` URLs are accepted. URLs with credentials/userinfo, malformed authorities, invalid ports, control characters, or unsupported schemes are rejected. Hostnames are normalized with IDNA/punycode handling. Fragments are stripped because browsers do not send them to an HTTP origin and they cannot affect the fetched HTML.

## SSRF and DNS/IP validation

Before each connection, the hostname is resolved with `getaddrinfo`. Every returned address is inspected with Python's `ipaddress` module. The request is rejected if any answer is private, loopback, link-local, multicast, reserved, unspecified, documentation/test-only, or an IPv4-mapped address whose IPv4 destination is unsafe. Numeric and alternate textual IP representations are rejected when they cannot be safely canonicalized.

The fetcher pins the first validated global address into a custom `httpcore` network backend. TCP uses that literal address, while the original hostname supplies the HTTP Host header and HTTPS TLS SNI and certificate identity. Each audit holds one exclusive client through all redirects and response cleanup. A reusable connection belongs to the exact validated scheme, hostname, port and address. If that tuple changes, the client closes its previous pool before dialing. `trust_env=False` disables environment proxy configuration for this path.

`MAX_FETCH_CONNECTIONS` caps simultaneous fetch clients in one API process. The overall request timeout includes waiting for a client. At most `MAX_FETCH_KEEPALIVE_CONNECTIONS` of those clients can retain one idle connection each. The client clears cookies before every hop and before it returns to the available pool.

This is a process-local mitigation. It assumes the selected HTTP client/httpcore transport and the operating system route traffic directly to the requested literal address. It does not protect against a compromised host kernel, a malicious network middlebox, or future code that bypasses `SafeFetcher`. Any new outbound HTTP feature must use this fetcher or implement an equivalent reviewed policy.

### Test addresses and blocked destinations

Two different controls mention addresses, and passing one says nothing about the other.

| | What it decides | Examples |
| --- | --- | --- |
| `tests/test_web_security.py` | Which hosts may be *written* in browser source. It stops shipped code from calling an outside service. | Shipped code: an exact list of four. Test files: names reserved by RFC 2606 and RFC 6761, such as `saltmarsh.example`, `a.test`, `example.com` |
| `SafeFetcher` | Which destinations the server may *contact*, whatever was typed. | Always refused: private, loopback, link-local (including cloud metadata), multicast and reserved addresses, and names that resolve to any of them |

A visitor's address is never approved by its name. `localhost`, `127.0.0.1`, `10.0.0.5`, `169.254.169.254` and a public name with a private DNS answer are all refused before a connection. Reserved names such as `site.example` are safe in tests because no real website can own them, and the tests that use them replace the fetcher.

The source check had been loosened to a pattern that also let names like `example.com.evil.net` through. It now compares whole hosts, uses an exact list for shipped code, and has its own tests. `SafeFetcher` was not changed by that edit.

The incomplete-body test sets a 0.05 second limit in place of 0.01. Windows measures time in steps of about 0.016 seconds, so a 0.01 limit could expire on the first tick, before the second read that the test checks for. The production limit (5 seconds) and the assertions, a 408 reply, a cancelled read and no session created, are the same.

## Redirect policy

Automatic redirects are disabled. Redirects are followed manually up to `MAX_REDIRECTS` (default three). Each `Location` is resolved relative to the current URL and revalidated. Cross-host redirects are rejected by default, as are unsupported schemes, credentials, unsafe destinations, malformed locations, and redirect loops that exhaust the limit. The returned redirect chain is bounded.

## Response limits

The fetcher rejects a declared `Content-Length` above `MAX_CRAWL_RESPONSE_SIZE_BYTES` and then streams the response with `stream=True`. The actual decoded bytes returned by HTTPX are counted, so chunked responses and decompressed content cannot exceed the same budget. The body is abandoned and classified as `response_too_large` once the limit is crossed.

## Content types

Only `text/html` and `application/xhtml+xml` are processed. A missing or unknown `Content-Type` is rejected rather than guessed from bytes. Images, PDFs, archives, executables, audio, video, and arbitrary binary content therefore never reach BeautifulSoup.

## Timeouts and resource limits

`REQUEST_TIMEOUT_SECONDS` is the overall operation deadline and the basis for the HTTPX connect, read, write and pool timeouts. The API owns the bounded client pool for its lifetime. Redirects are handled explicitly and failed requests have no automatic retries.

## Error handling and logging

Fetch failures use typed internal categories such as `blocked_destination`, `dns_resolution_failed`, `connection_timeout`, `unsafe_redirect`, `unsupported_content_type`, and `response_too_large`. The crawler returns only bounded status/error metadata to its callers; the API maps failures to safe public errors. Raw exception text, response bodies, arbitrary remote headers, credentials, and query strings are not returned or logged by the fetcher.

The bearer-authenticated `/analyse-url` and `/boost-seo` routes use the same public fetch-error mapping as browser analysis: invalid URLs and unsupported schemes return sanitized `422` errors; explicit `blocked_destination` and `unsafe_redirect` categories return `422 destination_blocked`; remote fetch failures return sanitized `502 resource_unavailable`. Unknown or malformed failure metadata is treated as unavailable and never as proof of a policy block. The error envelope and request-ID headers remain unchanged.

## No arbitrary proxy behavior

The analysis API accepts a target URL only to obtain bounded HTML for SEO analysis. It does not return arbitrary response objects, headers, binary payloads, redirect histories beyond the bounded internal result, or unrestricted network protocols. The Streamlit dashboard calls the authenticated FastAPI API through its typed client; only the API path reaches the crawler and `SafeFetcher`. There is no second `requests`, `urllib`, or direct page-fetching implementation in the dashboard.

## API access and resource limits

`/health` and `/` are public lightweight endpoints. The existing URL analysis, AI recommendation, SEO boost, and article-generation operations require `Authorization: Bearer <API_ACCESS_TOKEN>`. Tokens are compared with a constant-time comparison, are never accepted in query parameters, and are never included in logs, responses, or browser-extension source. Production startup fails when `API_ACCESS_TOKEN` is missing; development and tests must supply an explicit local/test token.

Protected operations use an in-process limiter keyed by a non-reversible token fingerprint and the direct peer IP address. Default limits are configured separately for analysis, AI work, article generation, and boost operations with per-minute and per-hour windows. Rejections return `429`, `Retry-After`, and the standard request-ID error contract. Expired entries are cleaned up and the key store is bounded. The limiter is intentionally single-instance; multiple API instances require a shared limiter in a future phase.

Forwarded client-IP headers are trusted only through the explicit proxy policy documented below. Direct or untrusted peers use the direct socket address. CORS origins are configuration-driven, wildcard origins are rejected, and the `Authorization` header is explicitly allowed for configured origins. Authenticated API responses are marked `Cache-Control: no-store`.

The Chrome extension holds no credential and never calls this API. It reads the open page after the user clicks its icon, and hands only an address to the web app. It has no host permission. See the [extension guide](extension.md).

## Restricted browser-session foundation

Browser authentication is **disabled by default**. With `BROWSER_AUTH_ENABLED=false`, the `/api/browser/v1/session` routes are not mounted and the existing bearer routes retain their prior behavior. Enabling it requires all of the following: `BROWSER_AUTH_ENABLED=true`, an absolute `BROWSER_AUTH_ACCOUNTS_FILE` path outside the repository, and one canonical HTTPS `BROWSER_APP_ORIGIN`. The browser origin is an exact configured value; wildcards, paths, default ports written explicitly, non-HTTPS schemes, and malformed authorities are rejected. Secure cookies are used in every environment. Local development therefore needs local HTTPS with a trusted certificate; no HTTP cookie fallback exists.

The account source is operator-managed JSON with version `1` and at most 64 records. Each record contains a normalized ASCII `username` and an Argon2id `password_hash`; plaintext passwords are never stored. The source is loaded and validated during startup, and changing it requires restarting the API process. Keep the file outside the Git worktree. On POSIX systems, use a private parent directory (for example mode `0700`), make the file readable by the API service identity, and use mode `0600` (the loader also accepts owner-read-only `0400`); the application rejects group/world access, executable or special permission bits, and files without owner-read access. On Windows, grant read access to the API service identity and write access only to the operator using a restricted NTFS ACL. The provisioning utility does not attempt to rewrite Windows ACLs.

`tools/provision_browser_user.py` accepts the account identifier as an argument and reads the password twice using a non-echoing prompt. It adds accounts atomically and refuses to replace an existing username. Example:

```bash
python tools/provision_browser_user.py site-editor \
  --accounts-file /etc/seo-sensei/browser-users.json
```

The utility requires an existing, protected parent directory. It sets POSIX account-file permissions to `0600`; operators must create the parent directory with restrictive permissions. Never commit the resulting account file or copy real verifiers into fixtures.

Password verifiers use the pinned `argon2-cffi` implementation with Argon2id `m=19456 KiB`, `t=2`, `p=1`, matching the [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). The loader accepts only bounded Argon2id parameters, capped at 32 MiB per verifier. The API permits at most two simultaneous verifier operations; hashes created by the utility use about 19 MiB each (about 38 MiB of KDF working memory at maximum concurrency), while the loader's upper bound permits about 64 MiB, in addition to normal process memory. Do not increase concurrency or accepted verifier bounds without measuring the deployed container memory limit.

Sessions are opaque 32-byte random values in the `__Host-seo_sensei_session` Secure, HttpOnly, SameSite=Lax, Path=/ cookie. The process-local session map stores only the SHA-256 digest of that value, a username, timestamps, and the synchronizer CSRF token. Idle expiry defaults to 30 minutes, absolute expiry to 8 hours, and capacity to 64 sessions. Expiry is enforced by the API; capacity exhaustion rejects a new login and does not evict an active session. Restarting the single API process invalidates sessions. Multiple workers or instances are unsupported.

Login and logout require the exact configured `Origin`. Logout also requires the session's synchronizer token in `X-CSRF-Token`. Missing, `null`, or mismatched origins and missing or incorrect CSRF tokens are rejected. This follows the [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) guidance; SameSite and CORS are not treated as authorization. Login attempts are bounded to five per minute per trusted client IP, five per normalized account identifier, and 30 process-wide, with at most 4,096 IP/account limiter keys and at most two simultaneous Argon2 operations. The session-bootstrap GET does not refresh the idle deadline. The browser-analysis operation refreshes only after authorization, request validation, and successful budget admission.

The browser namespace is mounted only when `BROWSER_AUTH_ENABLED=true`. When enabled, `POST /api/browser/v1/analyse-url` accepts a URL-only JSON object, requires HTTPS, the exact configured Origin, a live browser session, and that session's CSRF token. It calls the existing `SafeFetcher` and deterministic SEO engine, returns the existing `SEOAnalysis` contract, and never requests Gemini. Unknown or extra request fields are rejected; browser sessions still do not authenticate the legacy bearer routes, and a bearer token does not authenticate browser-session routes.

The shared FastAPI request middleware reads and counts actual ASGI request-body bytes before invoking a route. It rejects bodies above the configured `MAX_REQUEST_BODY_SIZE_BYTES` ceiling, including streamed requests without `Content-Length`, and rejects duplicate, malformed, conflicting, or mismatched framing. Retained request payload is capped at the applicable limit; replay coalesces ASGI chunks using a fixed 64 KiB staging buffer. The authenticated browser-analysis path has a stricter 4 KiB limit; the global configured ceiling does not replace it. Oversized requests receive a bounded `request_too_large` response with request correlation and `Cache-Control: no-store`.

Admitted browser analysis is limited to 6 requests/minute and 30/hour per configured username, 12/minute and 60/hour per trusted client IP, and 30/minute and 150/hour process-wide. At most two analyses run at once, with one per user. Admission is atomic and non-queuing, tracking is bounded, and a denied request does not refresh session idle activity. A request admitted to work refreshes idle activity without extending its absolute expiry. Budgets and sessions are process-local: restarts clear them, and multiple workers/instances are unsupported. Admitted audits use the shared bounded `SafeFetcher` client pool.

The browser namespace rejects requests carrying an Origin other than the configured browser origin before the global CORS middleware can expose a response. This prevents the legacy extension CORS allowlist from exposing browser-session bootstrap data; CORS is not authentication. The browser-analysis route exposes only deterministic `SEOAnalysis` fields, not AI recommendations, business severity, ranking/index status, DOM locations, saved reports, or external performance measurements. `blocked_destination` is returned only for fetcher categories that explicitly identify blocked destinations or unsafe redirects; other fetch failures use a generic unavailable response.

## Opt-in site crawls and visitor AI

`GUEST_CRAWL_ENABLED` and `GUEST_AI_ENABLED` are off by default and need
`GUEST_AUDITS_ENABLED=true`. They add `crawl`, `recheck`,
`drafts`, `ask`, `advise` and `plan` under `/api/guest/v1/` behind the same session cookie,
CSRF value, exact origin and trusted HTTPS checks described below.

- **Destinations.** Each page, robots.txt file and sitemap goes through
  SafeFetcher as its own request. The crawler stays on one host. SafeFetcher
  still refuses a cross-host redirect and now reports the refused address. Only
  a change of leading `www` is then crawled, as a new request with every check
  repeated. Any other host is offered to the visitor and not contacted.
- **Courtesy.** The crawler obeys robots.txt as `seo-sensei`, makes at most
  `GUEST_CRAWL_CONCURRENCY` requests at once, drops to one when a site returns
  429 or 503, and stops after three.
- **Cost.** A crawl is bounded by pages, seconds, visitor, address and a daily
  total. Its bot check is the same single-use Turnstile token as an audit. AI
  routes need a session that has passed that check, and have their own limits.
  One crawl can cause `GUEST_CRAWL_MAX_PAGES` outgoing requests, so review the
  daily total before enabling it.
- **Rechecks.** A recheck reads up to 10 named pages of one origin and follows no
  links. It and the single-page check share their own hourly budget.
- **Leaving.** When a visitor stops or disconnects, outgoing requests are
  cancelled first and the concurrency slot is returned after.
- **AI input.** The browser sends back page text from its own stored crawl, so
  that text is untrusted. It is bounded, passed to the model as data, and the
  reply is plain text. A quote that is not in the submitted page is removed,
  and an answer with no verified quote is not shown. A draft containing a number
  that is absent from the page is flagged. Fix steps that contain a web address
  the visitor did not supply are dropped.
- **Storage.** The server keeps no crawl. Results are in the visitor's
  IndexedDB, readable by anyone using that browser profile.

## Opt-in anonymous guest audits

The guest contract is a separate, deterministic-only capability. It is disabled
by default. When `GUEST_AUDITS_ENABLED=false`, neither
`/api/guest/v1/session` nor `/api/guest/v1/analyse-url` is mounted, and no guest
session store, limiter, replay guard, or Turnstile verifier is created. This
does not change the legacy bearer or authenticated browser contracts.

When enabled, `GUEST_APP_ORIGIN` must be one canonical HTTPS origin. The
bootstrap route checks trusted HTTPS, the configured Host, and any supplied
Origin; the analysis POST requires the exact configured Origin, a valid guest
cookie, and its `X-CSRF-Token` synchronizer value. A path-specific middleware
rejects foreign origins and preflights before the general CORS middleware, so a
configured extension origin cannot read the guest namespace. Origin and CORS
are not treated as authentication.

The server issues a cryptographically random 32-byte cookie named
`__Host-seo_sensei_guest`. It is Secure, HttpOnly, SameSite=Lax, host-only, and
Path=/. The cookie is not an API credential and cannot authorize any existing
operator or browser-session route. The server retains only a SHA-256 digest and
expiry in a fixed-capacity in-memory session table. The CSRF synchronizer value
is HMAC-derived and is not stored. Sessions expire after one hour by default;
the table admits at most 2,048 live entries and does not evict a live session.
Restarting the process invalidates all guest sessions.

The guest-session bootstrap response includes the public `turnstile_action`
alongside `bot_check_required` and `turnstile_sitekey`. When challenge
verification is required, the action is the validated server configuration;
when verification is disabled for the restricted test mode, both the sitekey
and action are `null`. The action is public widget metadata, not an
authorization value. The analysis POST still accepts only `url` and the
optional `challenge_token`; the verifier compares Siteverify's result against
the server-held expected hostname and action.

The POST accepts only `url` and, when production verification is enabled,
`challenge_token`. The body ceiling is 4,096 actual ASGI bytes, duplicate JSON
keys and extra fields are rejected, and the URL is validated by the existing
URL policy. A literal unsafe IP is rejected before fetching; hostname DNS,
address pinning, redirects, response caps, and connection safety remain the
responsibility of the existing `SafeFetcher`. The existing crawler and typed
`SEOAnalysis` v1.1 response are used. The response is capped at 256 KiB by
default, request-body receipt has a five-second deadline, and the guest
operation has a 15-second overall deadline. No raw HTML,
AI recommendation, paid operation, or arbitrary proxy action is exposed.

### Default in-process budgets

| Budget | Default |
| --- | ---: |
| Session bootstrap per trusted client IP | 20/minute, 120/hour |
| Bot-verification attempts per trusted client IP | 5/minute, 30/hour |
| Accepted audits per visitor | 2/minute, 8/hour |
| Accepted audits per trusted client IP | 5/minute, 20/hour |
| Accepted audits process-wide | 8/minute, 60/hour, 250/rolling 24 hours |
| Concurrent audits | 2 process-wide, 1 per visitor |
| Live sessions / visitor keys / IP keys | 2,048 / 2,048 / 1,024 |

Admission is atomic, does not queue, and returns `429 rate_limited` with
`Retry-After` when a budget or concurrency slot is exhausted. Bot attempts are
counted before token verification. Audit reservations are rolled back if
verification fails; once verified, the request consumes the audit budget even
if the remote fetch later fails. Every success, failure, timeout, and
cancellation releases its concurrency slot. IP attribution uses the existing
trusted-proxy implementation; direct `X-Forwarded-For` spoofing is ignored.

All guest session, quota, replay, and concurrency state is process-local. These
limits are **not global across workers, containers, or replicas**. Production
configuration therefore requires `WEB_CONCURRENCY=1` and the explicit
`GUEST_PROCESS_LOCAL_LIMITS_CONFIRMED=true` operator attestation. That setting
does not inspect an orchestrator: before enabling production traffic, the
operator must separately verify exactly one API worker and one replica, or use
a separately reviewed shared coordination system. The normal Compose
configuration does not enable guest audits. Public enablement remains blocked
until the deployment topology and capacity have been reviewed.

The shipped Caddyfile forwards the guest session, analysis, crawl, recheck and
AI routes on the application host, each with its own request body ceiling.
They set `Cache-Control: no-store`.
Other guest paths on the application host and the entire guest namespace on
the extension API host return 404.

### Turnstile and cost boundary

Outside explicit local/test mode, every audit requires a Turnstile token. The
browser receives only `GUEST_TURNSTILE_SITEKEY`; the server-held secret is a
`SecretStr` and is sent only to the fixed Cloudflare Siteverify endpoint with a
three-second timeout, no redirects, no environment proxy, and a 16 KiB response
cap. Verification requires `success: true` and exact configured hostname and
action. A bounded five-minute digest replay guard rejects token reuse. Provider
errors, timeouts, replay, mismatched host/action, and failed challenges are
handled before any page fetch. Test bypass is restricted to `APP_ENV=test`, or
development with a loopback HTTPS origin; it cannot be selected in production.
Production startup also rejects Cloudflare's documented dummy sitekeys and
secrets. A dummy Siteverify reply omits the configured action and uses a fixed
hostname, so production hostname and action verification requires a real
widget and its matching secret. [Cloudflare testing guidance](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)

With `GUEST_AI_ENABLED=false`, visitors reach no Gemini, article, boost or other
paid route. The 250/day deterministic request ceiling is
a request-count resource budget, not a dollar-accurate hosting-cost meter.
Turnstile's [server-side validation guidance](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
requires verification at the server; the [getting-started guide](https://developers.cloudflare.com/turnstile/get-started/)
describes the public sitekey/server secret distinction.

Audited URLs and reports are not persisted in guest session or limiter state.
Guest application logs use only the fixed route path, request ID, status, and
duration. They do not include the submitted URL/query, cookie, CSRF value,
challenge token, provider secret, fetched content, or analysis report. The
typed success response necessarily includes the requested/final URL fields of
the established `SEOAnalysis` contract; those fields are never placed in logs.

## Same-origin browser ingress

The production Caddyfile serves the built React assets on `APP_DOMAIN`. It forwards `/api/browser/v1` and nested paths to FastAPI without stripping the prefix and applies an 8 KiB proxy body ceiling; FastAPI still enforces the stricter 4 KiB actual streamed-body limit for URL analysis. Unknown `/api/*` paths on the app host return 404 rather than the SPA fallback. Static HTML and browser API responses use `Cache-Control: no-store`; fingerprinted Vite assets may be cached as immutable.

`API_DOMAIN` continues to proxy the legacy bearer API for the dashboard and scripts, but Caddy rejects `/api/browser/v1*` before it reaches FastAPI. FastAPI's session authorization and browser-origin middleware remain independent of this ingress rule. The browser namespace has no API-domain CORS path. App-domain access logging is disabled to avoid recording user-supplied route/search state. API-domain logs remove Authorization, Cookie, CSRF, and selected credential-like query values.

The normal Compose configuration sets `BROWSER_AUTH_ENABLED=false` and mounts no account source. `compose.browser-auth.yaml` is an explicit opt-in overlay that mounts an external account file read-only. It must meet the API's existing owner/mode checks; do not relax those checks for Windows bind-mount behavior. The API is exposed only on the Compose network. The dashboard remains an internal service without a Caddy route; the development Compose overlay binds its optional port to host loopback.

`compose.integration.yaml` binds only `127.0.0.1:8443`, uses Caddy's internal CA, and supplies a disposable runtime account plus a test-only controlled SafeFetcher. This validates browser → HTTPS Caddy → FastAPI session and analysis → deterministic engine → React result rendering without contacting an external host, DNS resolver, or Gemini. The API test container runs with UID `10001`; its account verifier is generated in a temporary filesystem. This harness does not prove public deployment safety or test a public website fetch.

The request-body limit is enforced in the FastAPI ASGI application; ingress/proxy limits remain useful defense in depth. Session, login, analysis budgets and active-work limits remain process-local and do not support multiple workers or instances. Public multi-user use remains unapproved.

## Reverse proxy headers

Production Compose places Caddy at the public boundary. FastAPI accepts
`X-Forwarded-For`, `X-Forwarded-Proto`, and `X-Forwarded-Host` only when the
immediate peer belongs to `TRUSTED_PROXY_NETWORKS`. The supplied deployment
configuration trusts only Caddy's static private address (`172.30.0.2/32`).
The Docker network allocates dynamic container addresses outside that address.
Direct clients and untrusted peers cannot spoof client IP or HTTPS state through
forwarded headers. The rate limiter continues to combine the bearer-token
fingerprint with the verified client IP and remains process-local.

Authentication errors use `auth_required` or `auth_invalid`; rate-limit errors use `rate_limited`. All preserve the request ID and expose no token, hash, limiter state, or internal diagnostics.

The public `/health` and `/ready` endpoints expose only service status,
environment label, and the configured application version. They do not expose
credentials, filesystem paths, network addresses, environment variables, or
provider diagnostics.
