# SEO Sensei

SEO Sensei crawls a public website, draws its structure as a transit map and turns what it finds into a ranked list of jobs. Each job names the pages, the evidence and the fix.

- **Map**: every page, how many clicks it is from the start, and which pages search engines are kept out of.
- **Jobs**: faults grouped by cause, so a template fault on forty pages is one job. Mark each one done or not worth doing.
- **Links to add**: sentences that already name another page and don't link to it.
- **Drafts and answers** (optional, Gemini): replacement titles and descriptions, and answers about the site. Each carries a quote that the server has checked against the page text.
- **Changes**: crawl again and see what was fixed, what is new, and what was marked done but is still there.

Crawls are kept in the visitor's browser, not on the server. The dashboard, the Chrome extension and the signed-in page review (`/?access=operator`) use the single-page API.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `backend/app/` | FastAPI routes, SafeFetcher, SEO rules and scoring, security controls, and Gemini integration |
| `backend/dashboard.py` | Streamlit dashboard and private API client entry point |
| `web/` | React and Vite app, recorded example crawls, and browser tests |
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

Open http://localhost:5173. `npm run studio` starts its own API on port 8000 with live crawling on, so stop any other API on that port first. AI drafting works if `.env` has a `GEMINI_API_KEY`. `npm run dev` starts the web app alone, with the fictional Saltmarsh Ferries example. Load `frontend/` through **Load unpacked** at `chrome://extensions`, then configure the API origin and bearer token in the [extension options](docs/extension.md).

For local containers, after setting `.env`, run `docker compose -f compose.yaml -f compose.dev.yaml up -d --build`. The development overlay binds the API and dashboard to loopback. See the [deployment guide](docs/deployment.md) for the production topology and health checks.

## Security and limitations

- The crawler reads the HTML a server returns, on one host, up to a fixed number of pages. It does not render JavaScript or measure live rankings, backlinks, field performance, or index status. The [scoring guide](docs/seo-scoring.md) explains the versioned heuristic.
- Crawls, job states and drafts live in the visitor's browser (IndexedDB, 30 most recent). Clearing site data removes them. There is no report database.
- Keep the API and dashboard private behind the reviewed ingress. Preserve SafeFetcher destination checks, exact origin settings, scoped extension permissions, and the single-process assumptions for in-memory rate limits. See the [security model](docs/security.md).
- Production Turnstile and ingress, physical mobile devices, and broader screen-reader coverage remain unverified. See the [handover](docs/HANDOVER.md) for the tested scope and known deployment issues.

[Development checks](docs/development.md) · [Operations](docs/operations.md) · [AI integration](docs/ai-integration.md) · [MIT license](LICENSE)
