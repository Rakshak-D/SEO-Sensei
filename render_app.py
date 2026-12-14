"""Single-worker Render entry point. Only expose the operator namespace."""

import asyncio
import json
import os
import secrets
import re
import tempfile
from pathlib import Path

import uvicorn
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.responses import JSONResponse
from starlette.staticfiles import StaticFiles


def build():
    host = os.environ["RENDER_EXTERNAL_HOSTNAME"]
    if not host.endswith(".onrender.com"):
        raise RuntimeError("Expected the Render public host")
    accounts = Path(tempfile.mkdtemp()) / "users.json"
    user = {"username": "operator", "password_hash": os.environ.pop("OPERATOR_VERIFIER")}
    accounts.write_text(json.dumps({"version": 1, "users": [user]}))
    accounts.chmod(0o600)
    os.environ.update(
        APP_ENV="production",
        BROWSER_AUTH_ENABLED="true",
        BROWSER_AUTH_ACCOUNTS_FILE=str(accounts),
        BROWSER_APP_ORIGIN="https://" + host,
        ALLOWED_CORS_ORIGINS="https://" + host,
        TRUSTED_PROXY_NETWORKS="",
        API_ACCESS_TOKEN=secrets.token_urlsafe(48),
        GUEST_AUDITS_ENABLED="false",
        GEMINI_MODEL="gemini-3.1-flash-lite",
        GUEST_AI_ENABLED="false",
        AI_RETRY_COUNT="0",
        AI_MAX_CONCURRENCY="1",
        AI_REQUEST_TIMEOUT_SECONDS="20",
        MAX_AI_INPUT_SIZE="16000",
        MAX_AI_OUTPUT_SIZE="12000",
        MAX_REQUEST_BODY_SIZE_BYTES="16384",
        MAX_FETCH_CONNECTIONS="3",
        MAX_FETCH_KEEPALIVE_CONNECTIONS="2",
        MAX_CRAWL_RESPONSE_SIZE_BYTES="1000000",
        MAX_REDIRECTS="3",
    )
    from backend.app.main import app

    from backend.app.api.operator_site import router

    app.include_router(router)

    static = StaticFiles(directory="web/dist", html=True)
    busy = asyncio.Lock()

    async def serve(scope, receive, send):
        if scope["type"] == "lifespan":
            return await app(scope, receive, send)
        path = scope["path"]
        if path == "/release":
            # Only unpacked Chromium extensions may probe this public revision.
            headers = {"Vary": "Origin", "Cache-Control": "no-store"}
            origin = dict(scope["headers"]).get(b"origin", b"")
            if re.fullmatch(rb"chrome-extension://[a-p]{32}", origin):
                headers["Access-Control-Allow-Origin"] = origin.decode("ascii")
            return await JSONResponse({"commit": os.getenv("RENDER_GIT_COMMIT")}, headers=headers)(scope, receive, send)
        if not path.startswith("/api/"):
            return await static(scope, receive, send)
        if not path.startswith("/api/browser/v1/"):
            return await JSONResponse({}, 404)(scope, receive, send)
        # Render terminates TLS. Reject ambiguous schemes and ignore forwarded identities.
        if [v for k, v in scope["headers"] if k == b"x-forwarded-proto"] != [b"https"]:
            return await JSONResponse({}, 403)(scope, receive, send)
        scope = dict(scope, scheme="https", client=("127.0.0.1", 0))
        if busy.locked():
            return await JSONResponse({}, 429)(scope, receive, send)
        async with busy:
            await app(scope, receive, send)

    return TrustedHostMiddleware(serve, allowed_hosts=[host])


if __name__ == "__main__":
    uvicorn.run(
        build(),
        host="0.0.0.0",
        port=int(os.getenv("PORT", "10000")),
        proxy_headers=False,
        access_log=False,
        ws="none",
        limit_concurrency=32,
    )
