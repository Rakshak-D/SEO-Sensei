# SEO Sensei

SEO Sensei audits a public HTTP or HTTPS page and shows the evidence behind each suggested fix. The React workbench includes a prioritized Fix list, Page X-ray, on-page metadata, approximate search and social previews, and same-page recheck comparison. The dashboard and Chrome extension use the authenticated API. Optional Gemini suggestions are separate from the deterministic score and findings.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `backend/app/` | FastAPI routes, SafeFetcher, SEO rules and scoring, security controls, and Gemini integration |
| `backend/dashboard.py` | Streamlit dashboard and private API client entry point |
| `web/` | React and Vite workbench, checked-in example fixtures, and browser tests |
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

# React, from the repository root in another terminal
Set-Location web
npm ci
npm run dev
```

The standalone Vite app offers the clearly labeled Northstar Solar example. For live browser audits, use the [local HTTPS integration workflow](docs/development.md#authenticated-https-integration-test) or a [configured same-origin Caddy deployment](docs/deployment.md). Load `frontend/` through **Load unpacked** at `chrome://extensions`, then configure the API origin and bearer token in the [extension options](docs/extension.md).

For local containers, after setting `.env`, run `docker compose -f compose.yaml -f compose.dev.yaml up -d --build`. The development overlay binds the API and dashboard to loopback. See the [deployment guide](docs/deployment.md) for the production topology and health checks.

## Security and limitations

- The engine inspects the returned HTML for one page. It does not render JavaScript, crawl a whole site, or measure live rankings, backlinks, field performance, or index status. The [scoring guide](docs/seo-scoring.md) explains the versioned heuristic.
- Guest recheck history lives in the current tab. There is no report database or schema migration.
- Keep the API and dashboard private behind the reviewed ingress. Preserve SafeFetcher destination checks, exact origin settings, scoped extension permissions, and the single-process assumptions for in-memory rate limits. See the [security model](docs/security.md).
- Live Gemini output and latency, production Turnstile and ingress, physical mobile devices, and broader screen-reader coverage remain unverified. See the [handover](docs/HANDOVER.md) for the tested scope and known deployment issues.

[Development checks](docs/development.md) · [Operations](docs/operations.md) · [AI integration](docs/ai-integration.md) · [MIT license](LICENSE)
