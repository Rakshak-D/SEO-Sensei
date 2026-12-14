"""Bounded async HTTP(S) fetcher with DNS-pinned outbound connections."""

from __future__ import annotations

import asyncio
import logging
import ssl
import time
from collections.abc import AsyncIterable, Iterable
from dataclasses import dataclass, field
from typing import Any, cast
from urllib.parse import urljoin

import httpcore
import httpx
from httpx._transports.default import AsyncResponseStream, map_httpcore_exceptions

from ..config import Settings
from ..document_encoding import DocumentEncoding, decode_document
from ..metrics import Metrics
from .errors import FetchError, FetchErrorCode
from .url_policy import ValidatedURL, resolve_safe_addresses, validate_url


logger = logging.getLogger("seo_sensei.fetcher")
HTML_CONTENT_TYPES = frozenset({"text/html", "application/xhtml+xml"})
# Crawl control files. Only robots.txt and sitemap retrieval accept these types.
CONTROL_CONTENT_TYPES = frozenset({"text/plain", "text/xml", "application/xml"})
REDIRECT_STATUSES = frozenset({301, 302, 303, 307, 308})


@dataclass(frozen=True)
class FetchResult:
    requested_url: str
    final_url: str | None = None
    status_code: int | None = None
    content_type: str | None = None
    content_length: int | None = None
    bytes_read: int = 0
    redirect_count: int = 0
    redirect_chain: tuple[str, ...] = field(default_factory=tuple)
    elapsed_time: float = 0.0
    x_robots_tag: str | None = None
    body: str | None = None
    error: FetchErrorCode | None = None
    robots_headers: tuple[str, ...] = ()
    link_headers: tuple[str, ...] = ()
    document_encoding: DocumentEncoding | None = None
    # A cross-host redirect is never followed. Its policy-checked address is
    # reported so a caller can decide to start a separate, fully checked fetch.
    refused_redirect: str | None = None

    @property
    def succeeded(self) -> bool:
        return self.error is None and self.body is not None and self.status_code is not None


class _PinnedNetworkBackend(httpcore.AsyncNetworkBackend):
    """Connect to a prevalidated IP while preserving HTTPX's origin hostname.

    TLS uses the original hostname. Each pool belongs to one leased client
    and can connect only to its pinned destination.
    """

    def __init__(self, host: str, port: int, address: str) -> None:
        self._backend = httpcore.AnyIOBackend()
        self._host = host
        self._port = port
        self._address = address

    async def connect_tcp(
        self,
        host: str,
        port: int,
        timeout: float | None = None,
        local_address: str | None = None,
        socket_options: Iterable[tuple[int, int, int] | tuple[int, int, bytes | bytearray] | tuple[int, int, None, int]]
        | None = None,
    ) -> httpcore.AsyncNetworkStream:
        if (host, port) != (self._host, self._port):
            raise httpcore.ConnectError("No validated destination is pinned for this host.")
        return await self._backend.connect_tcp(
            self._address,
            port,
            timeout=timeout,
            local_address=local_address,
            socket_options=socket_options,
        )

    async def connect_unix_socket(self, *args: Any, **kwargs: Any) -> Any:
        raise httpcore.ConnectError("Unix sockets are not supported by the safe fetcher.")

    async def sleep(self, seconds: float) -> None:
        await self._backend.sleep(seconds)


class _PinnedTransport(httpx.AsyncBaseTransport):
    """The reusable connection belongs to a single validated origin and address."""

    def __init__(self, ssl_context: ssl.SSLContext, keepalive: bool) -> None:
        self._ssl_context = ssl_context
        self._keepalive = keepalive
        self._destination: tuple[str, str, int, str] | None = None
        self._pool: httpcore.AsyncConnectionPool | None = None

    async def pin(self, url: ValidatedURL, address: str) -> None:
        destination = (url.scheme, url.hostname, url.port, address)
        if self._destination == destination:
            return
        await self.aclose()
        self._pool = httpcore.AsyncConnectionPool(
            ssl_context=self._ssl_context,
            max_connections=1,
            max_keepalive_connections=int(self._keepalive),
            keepalive_expiry=15.0,
            http1=True,
            http2=False,
            retries=0,
            network_backend=_PinnedNetworkBackend(url.hostname, url.port, address),
        )
        self._destination = destination

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        req = httpcore.Request(
            method=request.method,
            url=httpcore.URL(
                scheme=request.url.raw_scheme,
                host=request.url.raw_host,
                port=request.url.port,
                target=request.url.raw_path,
            ),
            headers=request.headers.raw,
            content=request.stream,
            extensions=request.extensions,
        )
        pool = self._pool
        if pool is None:
            raise httpx.ConnectError("No validated destination is pinned for this request.")
        with map_httpcore_exceptions():
            response = await pool.handle_async_request(req)
        return httpx.Response(
            status_code=response.status,
            headers=response.headers,
            stream=AsyncResponseStream(cast(AsyncIterable[bytes], response.stream)),
            extensions=response.extensions,
            request=request,
        )

    async def aclose(self) -> None:
        pool = self._pool
        self._pool = None
        self._destination = None
        if pool is not None:
            await pool.aclose()


@dataclass(frozen=True)
class _FetchClient:
    client: httpx.AsyncClient
    transport: _PinnedTransport


class SafeFetcher:
    """Application-scoped, bounded, redirect-aware safe HTTP(S) fetcher."""

    def __init__(self, settings: Settings, metrics: Metrics | None = None) -> None:
        self.settings = settings
        self._metrics = metrics
        ssl_context = ssl.create_default_context()
        timeout = httpx.Timeout(
            timeout=settings.request_timeout_seconds,
            connect=min(5.0, settings.request_timeout_seconds),
            read=settings.request_timeout_seconds,
            write=settings.request_timeout_seconds,
            pool=settings.request_timeout_seconds,
        )
        self._clients: list[_FetchClient] = []
        self._available: asyncio.PriorityQueue[tuple[int, _FetchClient]] = asyncio.PriorityQueue(
            maxsize=settings.max_fetch_connections
        )
        for index in range(settings.max_fetch_connections):
            transport = _PinnedTransport(ssl_context, keepalive=index < settings.max_fetch_keepalive_connections)
            client = httpx.AsyncClient(
                transport=transport,
                timeout=timeout,
                follow_redirects=False,
                trust_env=False,
                headers={
                    "User-Agent": "SEO-Sensei/1.0 (+safe-crawler)",
                    "Accept": "text/html, application/xhtml+xml",
                    "Accept-Language": "en-US,en;q=0.9",
                },
            )
            self._clients.append(_FetchClient(client, transport))
        # Use the keep-alive clients first when traffic is below capacity.
        for available in enumerate(self._clients):
            self._available.put_nowait(available)

    async def aclose(self) -> None:
        await asyncio.gather(*(entry.client.aclose() for entry in self._clients))

    async def fetch_url(self, url: str, request_id: str | None = None) -> FetchResult:
        return await self._observed_fetch(url, request_id, HTML_CONTENT_TYPES)

    async def fetch_control_file(self, url: str, request_id: str | None = None) -> FetchResult:
        """Fetch robots.txt or a sitemap under the same destination and size rules."""

        return await self._observed_fetch(url, request_id, CONTROL_CONTENT_TYPES)

    async def _observed_fetch(self, url: str, request_id: str | None, content_types: frozenset[str]) -> FetchResult:
        started = time.perf_counter()
        result: FetchResult | None = None
        try:
            result = await self._fetch_url(url, request_id=request_id, content_types=content_types)
            return result
        finally:
            if self._metrics is not None:
                self._metrics.increment("fetch_requests_total", "fetch")
            logger.info(
                "safe_fetch_complete",
                extra={
                    "request_id": request_id or "-",
                    "endpoint": "safe_fetcher",
                    "duration_ms": round((time.perf_counter() - started) * 1000, 2),
                    "status": result.status_code if result else None,
                    "bytes_read": result.bytes_read if result else 0,
                    "redirect_count": result.redirect_count if result else 0,
                    "error_code": result.error.value if result and result.error else None,
                },
            )

    async def _fetch_url(
        self,
        url: str,
        request_id: str | None = None,
        content_types: frozenset[str] = HTML_CONTENT_TYPES,
    ) -> FetchResult:
        """Fetch a bounded document while validating every connection and redirect."""

        started = time.perf_counter()
        try:
            validated = validate_url(url, self.settings)
        except FetchError as exc:
            return self._failure(url, exc.code, started, request_id=request_id)

        redirects: list[str] = []
        current = validated
        requested_url = validated.url
        deadline = started + self.settings.request_timeout_seconds

        try:
            async with asyncio.timeout(deadline - time.perf_counter()):
                lease = await self._available.get()
        except TimeoutError:
            return self._failure(requested_url, FetchErrorCode.OVERALL_TIMEOUT, started, current.url)

        # The same exclusive client is held from resolution through response
        # close, including redirects. No other audit can change its pin.
        _, entry = lease
        client = entry.client
        try:
            for redirect_count in range(self.settings.max_redirects + 1):
                try:
                    remaining = deadline - time.perf_counter()
                    if remaining <= 0:
                        return self._failure(
                            requested_url,
                            FetchErrorCode.OVERALL_TIMEOUT,
                            started,
                            current.url,
                            redirect_count,
                            redirects,
                        )
                    addresses = await asyncio.wait_for(resolve_safe_addresses(current), timeout=remaining)
                    await entry.transport.pin(current, addresses[0])
                    client.cookies.clear()
                    remaining = deadline - time.perf_counter()
                    if remaining <= 0:
                        return self._failure(
                            requested_url,
                            FetchErrorCode.OVERALL_TIMEOUT,
                            started,
                            current.url,
                            redirect_count,
                            redirects,
                        )
                    headers = {"Accept": "text/plain, application/xml, text/xml"}
                    request = client.build_request(
                        "GET", current.url, headers=headers if content_types is CONTROL_CONTENT_TYPES else None
                    )
                    response = await asyncio.wait_for(client.send(request, stream=True), timeout=remaining)
                except FetchError as exc:
                    return self._failure(requested_url, exc.code, started, current.url, redirect_count, redirects)
                except asyncio.TimeoutError:
                    return self._failure(
                        requested_url, FetchErrorCode.OVERALL_TIMEOUT, started, current.url, redirect_count, redirects
                    )
                except httpx.ConnectTimeout:
                    return self._failure(
                        requested_url,
                        FetchErrorCode.CONNECTION_TIMEOUT,
                        started,
                        current.url,
                        redirect_count,
                        redirects,
                    )
                except httpx.ReadTimeout:
                    return self._failure(
                        requested_url, FetchErrorCode.READ_TIMEOUT, started, current.url, redirect_count, redirects
                    )
                except httpx.ConnectError:
                    return self._failure(
                        requested_url, FetchErrorCode.CONNECTION_FAILED, started, current.url, redirect_count, redirects
                    )
                except httpx.HTTPError:
                    return self._failure(
                        requested_url,
                        FetchErrorCode.UNEXPECTED_FETCH_ERROR,
                        started,
                        current.url,
                        redirect_count,
                        redirects,
                    )
                except Exception:
                    logger.exception("safe_fetch_unexpected_error", extra={"request_id": "-", "endpoint": "fetcher"})
                    return self._failure(
                        requested_url,
                        FetchErrorCode.UNEXPECTED_FETCH_ERROR,
                        started,
                        current.url,
                        redirect_count,
                        redirects,
                    )

                try:
                    content_type = _content_type(response.headers.get("content-type"))
                    content_length = _content_length(response.headers.get("content-length"))
                    if response.status_code in REDIRECT_STATUSES:
                        if redirect_count >= self.settings.max_redirects:
                            return self._failure(
                                requested_url,
                                FetchErrorCode.REDIRECT_LIMIT_EXCEEDED,
                                started,
                                current.url,
                                redirect_count,
                                redirects,
                            )
                        location = response.headers.get("location")
                        if not location:
                            return self._failure(
                                requested_url,
                                FetchErrorCode.HTTP_ERROR,
                                started,
                                current.url,
                                redirect_count,
                                redirects,
                                response.status_code,
                            )
                        try:
                            next_url = validate_url(urljoin(current.url, location), self.settings)
                        except FetchError as exc:
                            raise FetchError(
                                FetchErrorCode.UNSAFE_REDIRECT, "The redirect destination is not allowed."
                            ) from exc
                        if next_url.hostname != validated.hostname:
                            return self._failure(
                                requested_url,
                                FetchErrorCode.UNSAFE_REDIRECT,
                                started,
                                current.url,
                                redirect_count,
                                redirects,
                                response.status_code,
                                refused_redirect=next_url.url,
                            )
                        redirects.append(next_url.url)
                        current = next_url
                        continue

                    if response.status_code >= 400:
                        return self._failure(
                            requested_url,
                            FetchErrorCode.HTTP_ERROR,
                            started,
                            current.url,
                            redirect_count,
                            redirects,
                            response.status_code,
                            content_type,
                            content_length,
                        )
                    if content_type not in content_types:
                        return self._failure(
                            requested_url,
                            FetchErrorCode.UNSUPPORTED_CONTENT_TYPE,
                            started,
                            current.url,
                            redirect_count,
                            redirects,
                            response.status_code,
                            content_type,
                            content_length,
                        )
                    if content_length is not None and content_length > self.settings.max_crawl_response_size_bytes:
                        return self._failure(
                            requested_url,
                            FetchErrorCode.RESPONSE_TOO_LARGE,
                            started,
                            current.url,
                            redirect_count,
                            redirects,
                            response.status_code,
                            content_type,
                            content_length,
                        )

                    remaining = deadline - time.perf_counter()
                    if remaining <= 0:
                        return self._failure(
                            requested_url,
                            FetchErrorCode.OVERALL_TIMEOUT,
                            started,
                            current.url,
                            redirect_count,
                            redirects,
                            response.status_code,
                            content_type,
                            content_length,
                        )
                    raw_body = await self._read_bounded(response, remaining)
                    body, encoding = decode_document(
                        raw_body,
                        response.headers["content-type"],
                        xhtml=content_type == "application/xhtml+xml",
                    )
                    return FetchResult(
                        requested_url=requested_url,
                        final_url=current.url,
                        status_code=response.status_code,
                        content_type=content_type,
                        content_length=content_length,
                        bytes_read=len(raw_body),
                        redirect_count=redirect_count,
                        redirect_chain=tuple(redirects),
                        elapsed_time=time.perf_counter() - started,
                        x_robots_tag=response.headers.get("x-robots-tag"),
                        robots_headers=tuple(response.headers.get_list("x-robots-tag")),
                        link_headers=tuple(response.headers.get_list("link")),
                        document_encoding=encoding,
                        body=body,
                    )
                except FetchError as exc:
                    return self._failure(
                        requested_url,
                        exc.code,
                        started,
                        current.url,
                        redirect_count,
                        redirects,
                        response.status_code,
                        content_type,
                        content_length,
                    )
                except asyncio.TimeoutError:
                    return self._failure(
                        requested_url,
                        FetchErrorCode.READ_TIMEOUT,
                        started,
                        current.url,
                        redirect_count,
                        redirects,
                        response.status_code,
                        content_type,
                        content_length,
                    )
                except httpx.ReadTimeout:
                    return self._failure(
                        requested_url,
                        FetchErrorCode.READ_TIMEOUT,
                        started,
                        current.url,
                        redirect_count,
                        redirects,
                        response.status_code,
                        content_type,
                        content_length,
                    )
                finally:
                    await response.aclose()

            return self._failure(requested_url, FetchErrorCode.UNEXPECTED_FETCH_ERROR, started, request_id=request_id)
        finally:
            client.cookies.clear()
            self._available.put_nowait(lease)

    async def _read_bounded(self, response: httpx.Response, timeout: float) -> bytes:
        try:
            return await asyncio.wait_for(self._read_bounded_inner(response), timeout=timeout)
        except asyncio.TimeoutError as exc:
            raise FetchError(FetchErrorCode.OVERALL_TIMEOUT, "The response exceeded the overall timeout.") from exc

    async def _read_bounded_inner(self, response: httpx.Response) -> bytes:
        chunks: list[bytes] = []
        bytes_read = 0
        async for chunk in response.aiter_bytes():
            bytes_read += len(chunk)
            if bytes_read > self.settings.max_crawl_response_size_bytes:
                raise FetchError(FetchErrorCode.RESPONSE_TOO_LARGE, "The response exceeded the configured size limit.")
            chunks.append(chunk)
        return b"".join(chunks)

    def _failure(
        self,
        requested_url: str,
        code: FetchErrorCode,
        started: float,
        final_url: str | None = None,
        redirect_count: int = 0,
        redirects: list[str] | None = None,
        status_code: int | None = None,
        content_type: str | None = None,
        content_length: int | None = None,
        request_id: str | None = None,
        refused_redirect: str | None = None,
    ) -> FetchResult:
        return FetchResult(
            refused_redirect=refused_redirect,
            requested_url=requested_url,
            final_url=final_url,
            status_code=status_code,
            content_type=content_type,
            content_length=content_length,
            redirect_count=redirect_count,
            redirect_chain=tuple(redirects or []),
            elapsed_time=time.perf_counter() - started,
            error=code,
        )


def _content_type(value: str | None) -> str | None:
    if not value:
        return None
    return value.split(";", 1)[0].strip().lower()


def _content_length(value: str | None) -> int | None:
    if value is None:
        return None
    try:
        parsed = int(value)
    except ValueError:
        return None
    return parsed if parsed >= 0 else None
