# Production ingress and container deployment

SEO-Sensei uses Caddy as the only ingress and keeps API and dashboard
containers private. **Phase 2D adds the React interface and protected browser
analysis path, but does not approve an internet-accessible deployment.**

```mermaid
flowchart LR
    Browser[Browser] --> Caddy[Caddy :80/:443]
    Browser -->|same-origin /api/browser/v1| Caddy
    Caddy --> Web[React static assets]
    Caddy --> API[api container :8000]
    Extension[Chrome extension] -->|API_DOMAIN bearer contract| Caddy
    Dashboard[Private Streamlit container] --> API
    API --> Fetcher[SafeFetcher]
    API --> Gemini[Optional Gemini service]
```

The API and dashboard remain separate processes and images. The extension is a
browser-loaded artifact and is not part of either image. Caddy serves the Vite
build at `APP_DOMAIN` and forwards `/api/browser/v1` without stripping its
prefix to FastAPI. The app route is usable only when browser authentication is
explicitly enabled with operator-managed accounts. `API_DOMAIN` preserves the
extension's existing bearer routes and denies the browser-session namespace.
Streamlit remains available as an internal rollback service and has no Caddy
route.

## Images and startup

Both images use the pinned Python 3.11 slim Trixie base, install only their
service-specific runtime requirements (`requirements-api.txt` or
`requirements-dashboard.txt`), run as the non-root `seo-sensei` user, and log to
stdout or stderr. The commands are:

```text
python -m uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000}
streamlit run backend/dashboard.py --server.address 0.0.0.0 --server.port ${PORT:-8501} --server.headless true
```

The images contain no `.env` file or credentials. Configuration is injected at
container start.

Rebuild the API and dashboard images without the Docker build cache when
qualifying a release against newly published Debian package updates.

```bash
docker compose --env-file .env -f compose.yaml build --no-cache api dashboard
```

The Dockerfiles keep the base image digest fixed. Scan the resulting images
for the target platform before promoting them.

## Local Compose

Create a local environment file and set the local credentials and fake hostnames
to appropriate values:

```bash
copy .env.example .env  # PowerShell; use cp on Linux/macOS
# Set API_ACCESS_TOKEN, CONTAINER_APP_ENV=production, and optionally GEMINI_API_KEY in .env.
docker compose -f compose.yaml -f compose.dev.yaml build
docker compose -f compose.yaml -f compose.dev.yaml up -d
curl http://127.0.0.1:8000/health
```

The development overlay keeps Streamlit at `http://127.0.0.1:8501` and the API
on host loopback for local testing; it disables Caddy and does not provide the
browser app's HTTPS integration. The authenticated browser flow requires the
separate trusted-local-CA harness documented in `development.md`. Inside the
Compose network, the dashboard reaches the API at `http://api:8000`;
`127.0.0.1` inside the dashboard container would refer to the dashboard itself.

The production `compose.yaml` publishes only Caddy on ports 80 and 443. API and
dashboard ports are exposed only to the Compose network. `compose.dev.yaml`
adds loopback-only API and dashboard ports and disables Caddy for local HTTP
development. Do not use that overlay as a public deployment. The dashboard
container has no public ingress in the production Compose topology.

Caddy uses the fixed address `172.30.0.2`, which is the API's only trusted
proxy in this topology. API and dashboard addresses are allocated from
`172.30.0.128/25`. If upgrading an existing stack with the older network
allocation, schedule a stop and recreate the Compose network using
`docker compose down` followed by the normal startup command. Keep both
Caddy volumes by omitting `--volumes`.

When `APP_DOMAIN` and `API_DOMAIN` resolve to the host, Caddy automatically
obtains certificates through ACME and redirects HTTP to HTTPS. `APP_DOMAIN`
serves the static React application; `API_DOMAIN` remains the extension API
origin. Browser authentication is disabled by default, and public deployment
or multi-user use is not approved. Enabling browser analysis requires the
separately reviewed account-file overlay and explicit restricted-user setup;
do not infer deployment approval from these instructions.

## Configuration and secrets

Required for legacy protected API operation:

- `API_ACCESS_TOKEN`
- `ALLOWED_CORS_ORIGINS` with the exact extension origin (the React app uses
  same-origin requests and does not require CORS)
- `APP_DOMAIN`, `API_DOMAIN`, and `ACME_EMAIL` for Caddy-managed HTTPS
- `TRUSTED_PROXY_NETWORKS`, containing only the configured Caddy peer/network

`GEMINI_API_KEY` is optional. If it is empty, deterministic analysis remains
available and AI functionality reports a controlled unavailable/configuration
state. `DASHBOARD_API_ACCESS_TOKEN` must match the API token and remains only in
the dashboard container environment; it is never rendered to browser state.

The complete application/resource/rate-limit settings remain in `.env.example`.
Browser accounts are separate: the normal Compose stack sets
`BROWSER_AUTH_ENABLED=false` and mounts no account file. The explicit
`compose.browser-auth.yaml` overlay requires a protected external account file
and is limited to one API process.
Never commit `.env`, put secrets in a Dockerfile, or pass credentials in image
build arguments.

Site crawls and visitor AI are switched on separately with
`GUEST_CRAWL_ENABLED` and `GUEST_AI_ENABLED`; both need guest audits enabled.
See the [security model](security.md#opt-in-site-crawls-and-visitor-ai) for
their limits before allowing public traffic.

Anonymous guest audits also remain disabled by default. Enabling them requires
an exact HTTPS `GUEST_APP_ORIGIN`, production Turnstile credentials, and a
separate review of the guest quota and capacity settings. Production startup
rejects Cloudflare's dummy sitekeys and secrets. Guest quota state is
process-local; production configuration additionally requires
`WEB_CONCURRENCY=1` and `GUEST_PROCESS_LOCAL_LIMITS_CONFIRMED=true`. The
confirmation variable is an operator attestation only. Verify the actual
runtime has exactly one API worker and one replica before setting it; the
application cannot inspect the container orchestrator's replica count. If the
single-process topology cannot be verified, leave `GUEST_AUDITS_ENABLED=false`
or introduce a separately reviewed shared coordination system. The shipped
Caddyfile forwards the guest session and audit endpoints on the application
host and returns 404 for the guest namespace on the extension API host. The
application mounts the endpoints only when guest audits are enabled. Verify the
deployment hostnames and complete the production Turnstile and capacity checks
before enabling public traffic.

## Health and resources

The API liveness check calls the lightweight public `/health` endpoint. Compose
uses the separate `/ready` endpoint to confirm local SafeFetcher initialization.
Neither endpoint authenticates, crawls, performs DNS resolution, or calls
Gemini. The dashboard health check uses Streamlit's local `/_stcore/health`
endpoint. Compose waits for API health before starting the dashboard and Caddy;
Caddy no longer waits for or proxies the dashboard. Services restart according
to the container runtime policy.

The application is stateless: it has no database, SQLite file, generated file,
or required persistent volume. SafeFetcher response limits, connection pools,
Gemini concurrency, and process-local rate limits remain controlled by the
existing environment settings. The in-memory limiter is not global across
multiple replicas.

The containers use read-only root filesystems, a `/tmp` tmpfs, dropped Linux
capabilities, and `no-new-privileges`. These settings assume a normal container
runtime; no privileged mode, host networking, or Docker socket is required.

Caddy stores ACME certificates and its runtime configuration in the named
`caddy_data` and `caddy_config` volumes. These are the only persistent volumes;
back them up as deployment metadata, protect them like infrastructure state,
and do not place application secrets in them. The API and dashboard have no
persistent application state.

## Proxy trust, CORS, and limits

Caddy preserves method, body, and status while reverse-proxying. FastAPI remains
responsible for browser-session or legacy bearer authorization; the two
contracts are not interchangeable. The API trusts forwarded client identity
only from the static Caddy address configured in `TRUSTED_PROXY_NETWORKS`;
arbitrary client headers are ignored. Caddy disables app-domain access logs and
removes Authorization, Cookie, and CSRF headers plus selected query values from
API-domain logs. The application never accepts query-string authentication.

Set `ALLOWED_CORS_ORIGINS` to the exact extension origin that needs legacy API
access. Do not use `*`; CORS is not authentication. The app-domain browser
namespace has exact Origin, session, and CSRF checks in FastAPI, plus an 8 KiB
Caddy body ceiling and a stricter actual streamed-body limit for URL requests.
The legacy API host retains its 1 MB proxy and application request-body limits.
SafeFetcher, Gemini, and API timeouts remain application-controlled; Caddy
does not impose a shorter
request timeout on normal API operations.

## What this phase does not provide

This phase provides a Caddy-based ingress configuration but is not a complete
cloud deployment. It does not provide DNS automation, cloud infrastructure, a
registry, automatic deployment, persistent users, distributed rate limiting,
public multi-user authorization, or approval to deploy the new browser UI.
Real DNS records and ports 80/443 must reach the host before public ACME HTTPS
can succeed. TLS terminates at Caddy; internal API traffic remains HTTP on the
private Docker network.

## Historical paid AWS single-host deployment notes

These steps describe pre-existing infrastructure mechanics, not authorization
to deploy the Phase 2D browser interface. Public deployment remains
unapproved. Browser authentication is disabled in the default Compose setup;
the one-process restricted-user overlay is not a public multi-user access
model.

The preferred free target is documented in
[`free-deployment.md`](free-deployment.md). If AWS is selected instead, one
Ubuntu LTS x86_64 EC2 instance
running the existing production `compose.yaml`:

```text
Internet → security group → EC2 → Docker Compose → Caddy → React/API
```

### Recommended instance and operating system

Start with a `t3.small` (2 vCPU, 2 GiB RAM) using a current Ubuntu LTS 64-bit
AMI. The topology has one API process, one internal Streamlit process, Caddy,
bounded SafeFetcher pools, and bounded Gemini concurrency; this is a sensible small
portfolio deployment size. Move to a larger instance only after observing real
memory/CPU usage. No AWS price is assumed by this recommendation.

The host needs outbound DNS and HTTPS access for package updates, Caddy ACME,
and optional Gemini calls. The application itself does not require an IAM role
or AWS API permissions. If an operator uses AWS CLI, keep those credentials
outside the application host/container environment.

### Security group and SSH

Configure the EC2 security group with only:

- TCP 80 from `0.0.0.0/0` for HTTP redirect and ACME HTTP validation.
- TCP 443 from `0.0.0.0/0` for HTTPS application traffic.
- TCP 22 only from the administrator's fixed public IP or restricted range.

Do not open 8000, 8501, Docker's API socket, or arbitrary high ports. Use
key-based SSH with an administrator-owned private key. Do not enable password
SSH authentication or place private keys in this repository.

### Host layout and Docker installation

Use `/opt/seo-sensei` for the Git checkout and keep the production environment
file outside Git, for example `/etc/seo-sensei/seo-sensei.env`:

```bash
sudo install -d -m 0755 /opt/seo-sensei /etc/seo-sensei
sudo chown -R "$USER":"$USER" /opt/seo-sensei
git clone <repository-url> /opt/seo-sensei
cp /opt/seo-sensei/.env.example /etc/seo-sensei/seo-sensei.env
sudo chmod 600 /etc/seo-sensei/seo-sensei.env
```

Install Docker Engine and the Compose plugin using the official Docker Ubuntu
repository instructions for the selected Ubuntu LTS release. The required
packages are Docker Engine, Docker CLI, containerd, Buildx, and the Compose
plugin. Do not use an unverified third-party installer. Confirm with:

```bash
docker version
docker compose version
```

### Environment and DNS

Edit `/etc/seo-sensei/seo-sensei.env` without printing it. Set
If a separate deployment is authorized, set `APP_ENV=production` and
`CONTAINER_APP_ENV=production`, random values for
`API_ACCESS_TOKEN` and `DASHBOARD_API_ACCESS_TOKEN`, and the optional
`GEMINI_API_KEY`. Set `APP_DOMAIN` and `API_DOMAIN` to the reviewed hostnames,
`ACME_EMAIL` to the certificate contact, and keep
`TRUSTED_PROXY_NETWORKS=172.30.0.2/32` unless the Compose network is
deliberately changed. Set `ALLOWED_CORS_ORIGINS` to the exact extension origin;
never use `*`. The standard Compose configuration keeps
`BROWSER_AUTH_ENABLED=false`. Browser enablement requires a separately reviewed
external account file and remains limited to one API process.

Create DNS A records pointing both hostnames to the EC2 public address:

```text
app.example.com  A  <EC2 public address>
api.example.com  A  <EC2 public address>
```

DNS records, the EC2 address, SSH key, security group, and secrets are operator
actions and are not stored in Git.

### Deploy and verify

The repository provides `scripts/deploy.sh`. It validates the environment file
without sourcing or printing it, validates Compose, builds the API, dashboard,
and combined static-web/Caddy images, starts the stack, waits for service
health, and prints status:

```bash
cd /opt/seo-sensei
ENV_FILE=/etc/seo-sensei/seo-sensei.env ./scripts/deploy.sh
```

To update a clean checkout from `origin/main`, explicitly opt in:

```bash
UPDATE_SOURCE=true ENV_FILE=/etc/seo-sensei/seo-sensei.env ./scripts/deploy.sh
```

The script refuses to update a dirty working tree. It never enables Uvicorn
reload, Streamlit development mode, shell tracing, or public API/dashboard
ports. Public HTTPS checks can be enabled after DNS and certificates are ready:

```bash
VERIFY_PUBLIC_URLS=true ENV_FILE=/etc/seo-sensei/seo-sensei.env ./scripts/deploy.sh
```

Verify the public endpoints manually as well:

```bash
curl -I http://api.example.com/health       # should redirect to HTTPS
curl https://api.example.com/health
curl https://api.example.com/ready
```

The API health endpoints are public and lightweight. Legacy work routes remain
bearer-authenticated; browser work routes use the separate cookie-session,
Origin, and CSRF contract only when explicitly enabled. Without that opt-in,
browser authentication and analysis routes are not mounted. Use a controlled
test target for an authenticated analysis smoke test rather than making a
deployment crawl an arbitrary site solely for validation.

`APP_DOMAIN` serves the React static application. With default settings,
sign-in and live analysis are unavailable and only the clearly labelled local
example works. `API_DOMAIN` remains the extension's legacy API origin.
Streamlit has no public Caddy route. Do not use these instructions for a public
demonstration without a separate access-control and deployment review.

### TLS, persistence, and recovery

Caddy terminates TLS, redirects HTTP to HTTPS, and obtains certificates
automatically once DNS and ports 80/443 are correct. The named `caddy_data` and `caddy_config` volumes persist certificate
and Caddy state across container recreation. Back up those two Docker volumes
as infrastructure state if recovery of existing ACME state matters; the API and
dashboard have no application data that requires backup.

All services use `restart: unless-stopped`, so Docker restart policy recovers
them after a daemon or EC2 reboot. The host should have Docker enabled at boot.
Test recovery with `docker compose restart` and, during a maintenance window,
an EC2 reboot. If the API fails readiness, Compose health output and JSON
container logs identify the failing service without exposing secrets.

### Implemented, operator actions, and future work

Implemented in this repository: production Compose, private API/dashboard
services, Caddy HTTPS topology for the React assets and protected browser
namespace, legacy extension routing, health/readiness probes, non-root
containers, restart policies, persistent Caddy volumes, and the deployment
helper. Public deployment and multi-user browser access are not approved.

Operator actions: create the EC2 instance and security group, install Docker,
configure SSH, create DNS records, generate secrets, set the environment file
permissions, and verify public TLS.

Future infrastructure work: infrastructure-as-code, a registry/prebuilt-image
pipeline, managed secret storage, autoscaling, load balancing, centralized
metrics/logs, and distributed rate limiting. The current limiter remains local
to the single API process/container.
