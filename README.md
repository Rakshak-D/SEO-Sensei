# SEO-Sensei

SEO Sensei audits one public page and shows the HTML evidence behind the fixes.
The React workbench includes a prioritized fix list, Page X-ray, on-page
observations and approximate search and social previews. Guest users can
recheck the same page and compare actionable findings across two runs in the
current tab.

The FastAPI service uses one SafeFetcher and a versioned deterministic analyzer.
The Streamlit dashboard and Chrome extension are authenticated API clients.
Gemini is optional for supported authenticated API features. Browser audits
continue to work without a Gemini key.

## Open the workbench

Use Node 24 and run these commands from the repository root.

```powershell
Set-Location web
npm ci
npm run dev
```

Open the loopback address Vite prints, then select **Example: Northstar Solar**
to inspect the bundled fictional report. A standalone Vite server serves the
example. Live audits require the web app and API behind the same HTTPS origin.

For live local integration, follow the [HTTPS integration workflow](docs/development.md#authenticated-https-integration-test).
For a managed deployment, use the [Caddy and Compose setup](docs/deployment.md).
Guest audits are opt-in and require the exact HTTPS origin, a reviewed
single-process configuration and Turnstile credentials in production.
See [Security](docs/security.md) for the deployment boundaries.

## Read a report

1. Enter a public HTTP or HTTPS URL and select **Check page**.
2. Open **Fix list** to inspect evidence and recommended actions.
3. Use **Page X-ray** to locate the relevant page element, and **Previews** to review approximate search and sharing text.
4. After changing the website, choose **Recheck this page** in Summary, submit the prefilled URL and review **Verify fixes**.

Comparison covers checks present in both reports when the final URL and scoring
version match. The reports remain in memory. The analyzer inspects fetched HTML
and response signals. Its [score](docs/seo-scoring.md) is an engineering
heuristic. PageSpeed measurements, rankings, backlinks and live index status
are outside the input data.

For the Chrome extension, load `frontend/` unpacked and configure its
approved API origin and token as described in the [extension guide](docs/extension.md).
The extension is maintained separately from the React bundle.

## Developer setup

Supported Python versions are 3.11 and 3.12. The reproducible development install
includes runtime and pinned test/tooling dependencies:

```bash
python -m venv .venv
# Linux/macOS: source .venv/bin/activate
# Windows PowerShell: .venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements-dev.txt
copy .env.example .env  # PowerShell; use cp on Linux/macOS
```

Set `API_ACCESS_TOKEN` for protected API calls. `GEMINI_API_KEY` is optional for
deterministic analysis and tests. Never commit `.env` or real credentials.

Run the API and dashboard from the repository root:

```bash
python -m uvicorn backend.app.main:app --reload --port 8000
streamlit run backend/dashboard.py
```

The dashboard requires `API_BASE_URL` and
`DASHBOARD_API_ACCESS_TOKEN`. Load `frontend/` unpacked in Chrome, then set its
API origin and token through the extension options page. The token is stored as
local extension configuration and is never bundled in source control; this is
appropriate for a self-hosted/private deployment, not a multi-user identity
system. See [`docs/extension.md`](docs/extension.md).

## Quality checks

```bash
python -m pytest --cov --cov-report=term-missing
python -m compileall -q backend tests tools
python -m ruff check backend tests tools
python -m ruff format --check backend/app tests tools
python -m mypy backend/app
python tools/security_checks.py
node --check frontend/popup.js
node --check frontend/api-client.js
node --check frontend/options.js
python -c "import json; json.load(open('frontend/manifest.json', encoding='utf-8'))"
```

GitHub Actions runs these checks on pushes to `main` and pull requests to
`main` without live websites, Gemini credentials, or browser credentials.
Details are in [`docs/development.md`](docs/development.md).

## Container development

The API and dashboard can run as separate non-root containers. For local
Compose, copy `.env.example` to `.env`, set `API_ACCESS_TOKEN`, then run:

```bash
docker compose -f compose.yaml -f compose.dev.yaml build
docker compose -f compose.yaml -f compose.dev.yaml up -d
curl http://127.0.0.1:8000/health
```

The dashboard is available at `http://127.0.0.1:8501`; inside Compose it calls
the API at `http://api:8000`. The development overlay publishes the API and
dashboard on host loopback. Production Compose publishes only Caddy on ports 80
and 443. Detailed topology, health checks, secrets, and ingress assumptions are
documented in [`docs/deployment.md`](docs/deployment.md). The preferred
single-VM free deployment is documented in
[`docs/free-deployment.md`](docs/free-deployment.md).

## Free deployment

The preferred $0-first deployment is one Ubuntu LTS ARM64 VM from Oracle Cloud
Infrastructure Always Free running Docker Compose behind Caddy. Configure the
OCI networking, DNS, and an instance-side environment file, then run
`ENV_FILE=/etc/seo-sensei/seo-sensei.env ./scripts/deploy.sh`. See the
[OCI Always Free deployment guide](docs/free-deployment.md).

The general [deployment guide](docs/deployment.md) documents the shared
topology and an optional paid AWS single-host alternative.

## Architecture

```mermaid
flowchart LR
    Web[React workbench] --> API[FastAPI]
    Client[Dashboard or extension] --> API
    API --> Fetch[SafeFetcher]
    Fetch --> Engine[Deterministic SEO analyzer and score]
    Engine --> AI[Optional Gemini for authenticated clients]
    Engine --> API
    AI --> API
```

Security and operational details:

- [`docs/security.md`](docs/security.md)
- [`docs/ai-integration.md`](docs/ai-integration.md)
- [`docs/dashboard.md`](docs/dashboard.md)
- [`docs/extension.md`](docs/extension.md)
- [`docs/development.md`](docs/development.md)
- [`docs/operations.md`](docs/operations.md)
- [Product qualification](docs/product-qualification.md)

## License

This project is licensed under the MIT License; see [`LICENSE`](LICENSE).
