"""Loopback HTML origin for the opt-in, disposable HTTPS load check."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from backend.app.security import fetcher
from backend.app.security.errors import FetchError, FetchErrorCode
from backend.app.security.url_policy import ValidatedURL
from controlled_fetcher import all_pass_document


_HOST = "phase2d-load.test"
_PORT = 8129
_DOCUMENT = all_pass_document().encode("utf-8")
_LARGE_DOCUMENT = _DOCUMENT.replace(b"</body>", b"<p>" + b"Site planning details. " * 12_000 + b"</p></body>")
_LEXICAL_DOCUMENT = (
    "<html><body><p>" + "Solar " * 100_001 + "x" * 81 + " " + "\U00010428" * 80 + "</p></body></html>"
).encode("utf-8")
_FIXTURES = {
    "/audit": (0.06, _DOCUMENT),
    "/large": (0.06, _LARGE_DOCUMENT),
    "/admission": (0.35, _DOCUMENT),
    "/lexical": (0, _LEXICAL_DOCUMENT),
}


async def _serve(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    try:
        headers = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=3)
        target = headers.split(b"\r\n", 1)[0].split(b" ")[1].decode("ascii")
        fixture = _FIXTURES.get(target)
        if fixture:
            delay, body = fixture
            await asyncio.sleep(delay)
            status = b"200 OK"
        else:
            body = b""
            status = b"404 Not Found"
        writer.write(
            b"HTTP/1.1 " + status + b"\r\nContent-Type: text/html; charset=utf-8\r\n"
            b"Connection: close\r\nContent-Length: " + str(len(body)).encode("ascii") + b"\r\n\r\n" + body
        )
        await writer.drain()
    except (ConnectionError, asyncio.IncompleteReadError, TimeoutError):
        pass
    finally:
        writer.close()
        await writer.wait_closed()


async def _resolve_fixture(url: ValidatedURL) -> tuple[str, ...]:
    parts = urlsplit(url.url)
    if (url.scheme, url.hostname, url.port) == ("http", _HOST, _PORT) and parts.path in _FIXTURES and not parts.query:
        return ("127.0.0.1",)
    raise FetchError(FetchErrorCode.BLOCKED_DESTINATION, "Only the disposable load origin is available.")


@asynccontextmanager
async def load_origin():
    """Keep the real fetcher and substitute only its destination resolver."""
    server = await asyncio.start_server(_serve, "127.0.0.1", _PORT)
    original_resolver = fetcher.resolve_safe_addresses
    fetcher.resolve_safe_addresses = _resolve_fixture
    try:
        async with server:
            yield
    finally:
        fetcher.resolve_safe_addresses = original_resolver
