<picture>
  <source media="(prefers-color-scheme: dark)" srcset="web/public/brand/wordmark-on-dark.svg">
  <img src="web/public/brand/wordmark.svg" alt="SEO Sensei" width="298" height="64">
</picture>

[Explore the hosted report](https://seo-sensei-rd.onrender.com/?crawl=example) · [Operator sign-in](https://seo-sensei-rd.onrender.com/?access=operator) · [Chrome extension](https://github.com/Rakshak-D/SEO-Sensei/releases/tag/v2.0.1)

The public portfolio opens a recorded 53-page example. It works without a key.
Choose **Sign in** in the yellow workspace to inspect one public HTML page,
review the measured evidence, preview search and social snippets and recheck
fixes. Whole-site crawling requires the local studio.
The server does not execute page JavaScript or measure rankings, backlinks
or indexing. Previews are estimates.

![Hosted workspace](docs/release/1440.png)
<img src="docs/release/sample390.png" width="260" alt="Mobile example findings">

## Local workspace capabilities

- **Check one page or a whole website.** Problems are sorted by importance and grouped by cause, so a fault repeated on forty pages is one issue.
- **Every issue explains itself**: what is wrong, why it matters, which pages, how to fix it, and a **Check again** button that reads only those pages.
- **A report for every page**, with search and sharing previews, headings, links and images.
- **Links to add**: sentences that already mention another page and don't link to it.
- **History** shows what was fixed and what is new since the last check.
- **Share** a readable report, a spreadsheet, or instructions for a developer.
- **AI help where it fits** (optional, Gemini): steps for your platform, draft titles and descriptions, a suggested order, and answers about your site. Quotes are checked against the page. Everything else works without it.
- **A [Chrome extension](docs/extension.md)** that checks the page you have open.

Reports and saved drafts stay in this browser. Signing out does not erase local
history. Use Delete this report on shared devices. The hosted operator API keeps
the most recent report for each of at most four sessions in process memory.
Only the last 20 minutes of measured evidence can be used for AI help.

## Optional hosted Gemini assistance

Set GEMINI_API_KEY only in Render environment settings using a verified free-tier
project without billing. Omit it to run deterministic checks alone. The hosted
model is gemini-3.1-flash-lite. There is no automatic inference. Generate AI
recommendations for measured issues, request platform-specific steps, edit
a title or description, or ask about quoted content. These actions transmit
bounded page evidence or your question to Google. Free-tier content may be
used for product improvement. Do not submit confidential information.

The server chooses evidence from the authenticated report and validates
structured responses. Priorities refer to measured findings, draft quotes
are checked against page text and Q&A requires matching source quotations.
Review generated advice before publishing. A matching quote cannot guarantee
every inference is correct. AI errors leave the measured checks intact.

The single worker admits one operation at a time. AI allows three attempts
per minute and ten per hour with a 20-second timeout and no retries.
Google may apply tighter limits. Sessions and counters are process-local.
The extension uses the same hosted page and holds no credentials.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `backend/app/` | FastAPI routes, SafeFetcher, SEO rules and scoring, security controls, and Gemini integration |
| `backend/dashboard.py` | Streamlit dashboard and private API client entry point |
| `web/` | React and Vite app, brand files, the recorded example, and browser tests |
| `frontend/` | Unpacked Chrome Manifest V3 extension |
| `tests/`, `tools/`, `scripts/` | Automated checks, local integration harnesses, and operational utilities |
| `design/`, `DESIGN.md` | Design references and fixture source files |
| Dockerfiles, Compose files, `Caddyfile` | Container builds, local development, and deployment ingress |

## Local startup

Use Python 3.11 or 3.12 and Node.js 24. Run the following from the repository root in PowerShell. Reuse an existing Python environment if it already has the pinned requirements.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
```

Set `API_ACCESS_TOKEN` locally in `.env`. For the dashboard, set `DASHBOARD_API_ACCESS_TOKEN` to that same local token and `API_BASE_URL=http://127.0.0.1:8000`. Keep `.env` out of Git. Set `GEMINI_API_KEY` on the server only if you want optional AI features.

Start each service in its own terminal.

```powershell
# API, from the repository root
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000

# Dashboard, from the repository root in another terminal
.\.venv\Scripts\python.exe -m streamlit run backend/dashboard.py

# Web app and API together, from the repository root in another terminal
Set-Location web
npm ci
npm run studio
```

Open http://localhost:5173. `npm run studio` starts its own API on port 8000 with live crawling on, so stop any other API on that port first. AI drafting works if `.env` has a `GEMINI_API_KEY`. `npm run dev` starts the web app alone, with the fictional Saltmarsh Ferries example. To add the Chrome extension, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select `frontend/`. For local use, set its server address to http://localhost:5173 in Settings.

For local containers, after setting `.env`, run `docker compose -f compose.yaml -f compose.dev.yaml up -d --build`. The development overlay binds the API and dashboard to loopback. See the [deployment guide](docs/deployment.md) for the production topology and health checks.

## Security and limitations

- The crawler reads the HTML a server returns, on one host, up to a fixed number of pages. It does not render JavaScript or measure live rankings, backlinks, field performance, or index status. The [scoring guide](docs/seo-scoring.md) explains the versioned heuristic.
- Reports, fix states and drafts live in the visitor's browser (IndexedDB, 30 most recent). Clearing site data removes them. There is no report database.
- Keep the API and dashboard private behind the reviewed ingress. Preserve SafeFetcher destination checks, exact origin settings, and the single-process assumptions for in-memory rate limits. See the [security model](docs/security.md).
- Production Turnstile and ingress, physical mobile devices, and broader screen-reader coverage remain unverified. See the [handover](docs/HANDOVER.md) for the tested scope and known deployment issues.

[Development checks](docs/development.md) · [Operations](docs/operations.md) · [AI integration](docs/ai-integration.md) · [MIT license](LICENSE)

## Hosted release and recovery

One Render Free Docker web service in Singapore builds React with Node 24,
then runs FastAPI with one Python worker. No external database, paid services,
Streamlit or public crawling. The service sleeps when idle.
Wait for startup if the first load takes a minute. All requests share one
operator budget. Sessions and counters reset on restart. Only inspect pages
you have permission to fetch.

To recover, clone this repository at v2.0.2 and follow Local startup.
For hosting, use the root Dockerfile on Render Free. Set the production branch to
`main` and enable automatic deploys after verifying the release commit. Set OPERATOR_VERIFIER privately to an Argon2id
verifier for a random password using the parameters in tools/provision_browser_user.py.
Only the username operator is provisioned. Render supplies the hostname, port
and commit. Keep the workspace free of payment methods to prevent overages.

Verify /release against the Git SHA, sign in and check a controlled page.
Updates to the service branch deploy automatically. Roll back in Render to
a known good deploy, then revert the offending commit on the service branch.
Changing the host also requires updating the extension default and its test.

## Chrome

Download the ZIP from the release above, extract it, open chrome://extensions,
enable Developer mode and choose Load unpacked on the folder containing
manifest.json. Keep that extracted folder. See [permissions and settings](docs/extension.md).
