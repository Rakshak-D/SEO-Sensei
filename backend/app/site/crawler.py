"""Breadth-first crawl of one host through the existing safe fetcher."""

from __future__ import annotations

import asyncio
from collections import deque
from collections.abc import AsyncGenerator
from dataclasses import dataclass
from typing import Protocol
from urllib.parse import urlsplit, urlunsplit

from ..config import Settings
from ..security.errors import FetchErrorCode
from ..security.fetcher import FetchResult
from .analysis import analyze_site
from .models import (
    CrawlEvent,
    CrawlFailure,
    CrawlPage,
    CrawlScope,
    CrawlStart,
    Discovery,
    IndexBarrier,
    PageRecord,
    SitemapFacts,
    StopReason,
)
from .page import TextBlock, build_page, page_address
from .robots import CRAWLER_TOKEN, RobotsPolicy
from .sitemap import parse_sitemap


MAX_QUEUE = 5_000
MAX_QUERY_VARIANTS = 4
MAX_SITEMAP_FILES = 6
_UNREADABLE = {
    FetchErrorCode.DNS_RESOLUTION_FAILED: "No website answers at that name. Check the spelling.",
    FetchErrorCode.CONNECTION_FAILED: "The server refused the connection.",
    FetchErrorCode.CONNECTION_TIMEOUT: "The server did not accept a connection in time.",
    FetchErrorCode.READ_TIMEOUT: "The server stopped responding.",
    FetchErrorCode.OVERALL_TIMEOUT: "The page took longer than the crawl allows.",
    FetchErrorCode.REDIRECT_LIMIT_EXCEEDED: "The address redirects more times than the crawl follows.",
    FetchErrorCode.RESPONSE_TOO_LARGE: "The page is larger than the crawl reads.",
    FetchErrorCode.UNSAFE_REDIRECT: "The address redirects to another host.",
}


class SiteFetcher(Protocol):
    async def fetch_url(self, url: str, request_id: str | None = None) -> FetchResult: ...

    async def fetch_control_file(self, url: str, request_id: str | None = None) -> FetchResult: ...


@dataclass(frozen=True)
class _Visit:
    url: str
    discovery: Discovery
    parent: str | None
    depth: int | None


def _same_site(first: str, second: str) -> bool:
    """Treat only a leading www as the same site. Nothing else is inferred."""

    hosts = [(urlsplit(value).hostname or "").removeprefix("www.") for value in (first, second)]
    return bool(hosts[0]) and hosts[0] == hosts[1]


def _origin(url: str) -> str:
    parts = urlsplit(url)
    return urlunsplit((parts.scheme, parts.netloc, "", "", ""))


class SiteCrawler:
    """One crawl. Create a new instance for every request."""

    def __init__(
        self,
        fetcher: SiteFetcher,
        settings: Settings,
        *,
        max_pages: int,
        scope: CrawlScope = "site",
        concurrency: int = 4,
        timeout_seconds: float = 90,
        request_id: str | None = None,
    ) -> None:
        self._fetcher = fetcher
        self._settings = settings
        self._scope: CrawlScope = scope
        self._max_pages = 1 if scope == "page" else max_pages
        self._concurrency = concurrency
        self._timeout = timeout_seconds
        self._request_id = request_id
        self._records: dict[str, PageRecord] = {}
        self._texts: dict[str, list[TextBlock]] = {}
        self._seen: set[str] = set()
        self._query_variants: dict[str, int] = {}
        self._queue: deque[_Visit] = deque()
        self._robots = RobotsPolicy()
        self._sitemap_urls: dict[str, None] = {}
        self._throttled = 0
        self._dropped = 0

    async def crawl(self, start_url: str) -> AsyncGenerator[CrawlEvent, None]:
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self._timeout

        moved_from: str | None = None
        first = await self._fetcher.fetch_url(start_url, self._request_id)
        if first.refused_redirect:
            destination = first.refused_redirect
            if not _same_site(start_url, destination):
                yield CrawlFailure(
                    code="moved_host",
                    message=f"This address redirects to {urlsplit(destination).hostname}, which is a different site.",
                    suggested_url=destination,
                )
                return
            # A separate request, so the destination passes every fetch check itself.
            moved_from, start_url = start_url, destination
            first = await self._fetcher.fetch_url(start_url, self._request_id)
        if not first.succeeded:
            yield self._start_failure(first, start_url)
            return
        start_url = first.final_url or start_url
        origin = _origin(start_url)

        robots_found = await self._load_robots(origin)
        sitemap = await self._load_sitemaps(origin, deadline)
        start_blocked = not self._robots.allowed(CRAWLER_TOKEN, start_url)
        yield CrawlStart(
            start_url=start_url,
            host=urlsplit(start_url).netloc[:200],
            max_pages=self._max_pages,
            scope=self._scope,
            robots_found=robots_found,
            robots_blocks_start=start_blocked,
            sitemap=sitemap,
            moved_from=moved_from,
        )

        start = _Visit(start_url, "start", None, 0)
        self._seen.add(start_url)
        if start_blocked:
            yield self._event(self._blocked_record(start))
        else:
            for record in await self._absorb(start, first):
                yield self._event(record)

        pending: set[asyncio.Task[list[PageRecord]]] = set()
        stop_reason: StopReason = "finished"
        # A page check ends with the page: nothing it links to is opened.
        sitemap_queued = self._scope == "page"
        try:
            while True:
                if not self._queue and not pending and not sitemap_queued:
                    # Listed pages come last, so anything left here has no path from the start.
                    sitemap_queued = True
                    for url in self._sitemap_urls:
                        self._enqueue(url, "sitemap", None, None)
                capacity = 1 if self._throttled else self._concurrency
                while self._queue and len(pending) < capacity:
                    if len(self._records) + len(pending) >= self._max_pages:
                        break
                    visit = self._queue.popleft()
                    if self._robots.allowed(CRAWLER_TOKEN, visit.url):
                        pending.add(asyncio.create_task(self._visit(visit)))
                    else:
                        yield self._event(self._blocked_record(visit))
                if not pending:
                    if not self._queue:
                        if sitemap_queued:
                            break
                        continue
                    stop_reason = "page_limit"
                    break
                remaining = deadline - loop.time()
                if remaining <= 0:
                    stop_reason = "time_limit"
                    break
                done, pending = await asyncio.wait(pending, timeout=remaining, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    for record in task.result():
                        yield self._event(record)
                if self._throttled >= 3:
                    stop_reason = "rate_limited"
                    break
                if self._throttled:
                    await asyncio.sleep(min(2.0, max(0.0, deadline - loop.time())))
        finally:
            for task in pending:
                task.cancel()
            if pending:
                await asyncio.gather(*pending, return_exceptions=True)

        yield await asyncio.to_thread(
            analyze_site,
            list(self._records.values()),
            self._texts,
            self._robots,
            start_url=start_url,
            sitemap_urls=list(self._sitemap_urls),
            stop_reason=stop_reason,
            not_visited=len(self._queue) + len(pending) + self._dropped,
        )

    async def recheck(self, urls: list[str]) -> list[PageRecord]:
        """Read named pages of one host again, obeying robots.txt and opening nothing else."""

        origin = _origin(urls[0])
        await self._load_robots(origin)
        await self._load_sitemaps(origin, asyncio.get_running_loop().time() + self._timeout)
        records: list[PageRecord] = []
        allowed: list[_Visit] = []
        for url in dict.fromkeys(urls):
            visit = _Visit(url, "start", None, None)
            if self._robots.allowed(CRAWLER_TOKEN, url):
                allowed.append(visit)
            else:
                records.append(self._blocked_record(visit))
        for start in range(0, len(allowed), self._concurrency):
            batch = allowed[start : start + self._concurrency]
            for found in await asyncio.gather(*(self._visit(visit) for visit in batch)):
                records.extend(found)
        return records

    @staticmethod
    def _start_failure(result: FetchResult, url: str) -> CrawlFailure:
        code = result.error or FetchErrorCode.UNEXPECTED_FETCH_ERROR
        if code in {FetchErrorCode.BLOCKED_DESTINATION, FetchErrorCode.INVALID_URL}:
            return CrawlFailure(
                code="destination_blocked", message="That address is not reachable from the public internet."
            )
        if code == FetchErrorCode.UNSUPPORTED_CONTENT_TYPE:
            return CrawlFailure(code="not_html", message="That address returns a file, not a web page.")
        if code == FetchErrorCode.HTTP_ERROR and result.status_code:
            hint = (
                " Some sites refuse automated visitors."
                if result.status_code in {401, 403, 429, 503}
                else " Check the address."
            )
            return CrawlFailure(code="http_error", message=f"The server answered HTTP {result.status_code}.{hint}")
        suggestion = None
        parts = urlsplit(url)
        if code == FetchErrorCode.DNS_RESOLUTION_FAILED and (parts.hostname or "").count(".") == 1:
            # Plenty of sites only publish the www name. Offer it; the visitor decides.
            suggestion = f"{parts.scheme}://www.{parts.netloc}/"
        return CrawlFailure(
            code="unreachable",
            message=_UNREADABLE.get(code, "The site could not be reached."),
            suggested_url=suggestion,
        )

    def _event(self, record: PageRecord) -> CrawlPage:
        return CrawlPage(page=record, queued=len(self._queue))

    async def _load_robots(self, origin: str) -> bool:
        result = await self._fetcher.fetch_control_file(f"{origin}/robots.txt", self._request_id)
        if not result.succeeded or result.body is None:
            return False
        self._robots = RobotsPolicy(result.body[:500_000])
        return True

    async def _load_sitemaps(self, origin: str, deadline: float) -> SitemapFacts:
        loop = asyncio.get_running_loop()
        host = urlsplit(origin).hostname
        waiting = deque(self._robots.sitemaps or [f"{origin}/sitemap.xml"])
        readable: list[str] = []
        attempted: set[str] = set()
        while waiting and len(attempted) < MAX_SITEMAP_FILES and loop.time() < deadline:
            location = waiting.popleft()
            if location in attempted or urlsplit(location).hostname != host:
                continue
            attempted.add(location)
            result = await self._fetcher.fetch_control_file(location, self._request_id)
            if not result.succeeded or result.body is None:
                continue
            pages, children = parse_sitemap(result.body)
            if not pages and not children:
                continue
            readable.append(location)
            waiting.extend(children[:MAX_SITEMAP_FILES])
            for raw in pages:
                address = page_address(raw, origin, self._settings)
                if address and urlsplit(address).hostname == host and len(self._sitemap_urls) < 2_000:
                    self._sitemap_urls[address] = None
        return SitemapFacts(found=bool(readable), locations=readable, listed=len(self._sitemap_urls))

    def _enqueue(self, url: str, discovery: Discovery, parent: str | None, depth: int | None) -> None:
        if self._scope == "page" or url in self._seen:
            return
        self._seen.add(url)
        parts = urlsplit(url)
        if parts.query:
            # Filters and calendars can generate endless addresses for one page.
            variants = self._query_variants.get(parts.path, 0)
            if variants >= MAX_QUERY_VARIANTS:
                return
            self._query_variants[parts.path] = variants + 1
        if len(self._queue) >= MAX_QUEUE:
            self._dropped += 1
            return
        self._queue.append(_Visit(url, discovery, parent, depth))

    async def _visit(self, visit: _Visit) -> list[PageRecord]:
        return await self._absorb(visit, await self._fetcher.fetch_url(visit.url, self._request_id))

    async def _absorb(self, visit: _Visit, result: FetchResult) -> list[PageRecord]:
        """Store what one fetch revealed and queue the addresses it links to."""

        if not result.succeeded:
            failed = self._failed_record(visit, result)
            if failed is None:
                return []
            self._records[visit.url] = failed
            return [failed]

        records: list[PageRecord] = []
        final_url = result.final_url or visit.url
        if final_url != visit.url:
            moved = PageRecord(
                url=visit.url,
                state="redirect",
                discovery=visit.discovery,
                parent=visit.parent,
                depth=visit.depth,
                barrier="redirect",
                barrier_detail=f"Redirects to {final_url}"[:600],
                redirect_to=final_url,
                in_sitemap=visit.url in self._sitemap_urls,
            )
            self._records[visit.url] = moved
            records.append(moved)
            if final_url in self._records:
                return records
            self._seen.add(final_url)
            self._queue = deque(item for item in self._queue if item.url != final_url)

        parsed = await asyncio.to_thread(
            build_page,
            result,
            discovery=visit.discovery,
            parent=visit.parent,
            depth=visit.depth,
            settings=self._settings,
        )
        if final_url in self._records:
            return records
        record = parsed.record.model_copy(update={"in_sitemap": final_url in self._sitemap_urls})
        self._records[final_url] = record
        self._texts[final_url] = parsed.blocks
        records.append(record)
        for link in record.links:
            self._enqueue(link.url, "link", final_url, None if visit.depth is None else visit.depth + 1)
        return records

    def _blocked_record(self, visit: _Visit) -> PageRecord:
        rule = self._robots.matching_rule(CRAWLER_TOKEN, visit.url)
        record = PageRecord(
            url=visit.url,
            state="blocked",
            discovery=visit.discovery,
            parent=visit.parent,
            depth=visit.depth,
            barrier="robots_txt",
            barrier_detail=f"robots.txt line {rule.line}: Disallow: {rule.pattern}"[:600] if rule else None,
            in_sitemap=visit.url in self._sitemap_urls,
        )
        self._records[visit.url] = record
        return record

    def _failed_record(self, visit: _Visit, result: FetchResult) -> PageRecord | None:
        if result.error == FetchErrorCode.UNSUPPORTED_CONTENT_TYPE:
            return None  # A file, not a page.
        if result.status_code in {429, 503}:
            self._throttled += 1
        barrier: IndexBarrier = "unreachable"
        detail = _UNREADABLE.get(result.error or FetchErrorCode.UNEXPECTED_FETCH_ERROR, "The page could not be read.")
        if result.refused_redirect:
            barrier = "redirect"
            detail = f"Redirects to {result.refused_redirect}"[:600]
        elif result.error == FetchErrorCode.HTTP_ERROR and result.status_code is not None:
            barrier = "http_error"
            detail = f"The server answered HTTP {result.status_code}."
        return PageRecord(
            url=visit.url,
            state="redirect" if result.refused_redirect else "error",
            discovery=visit.discovery,
            parent=visit.parent,
            depth=visit.depth,
            status_code=result.status_code,
            barrier=barrier,
            barrier_detail=detail,
            redirect_to=result.refused_redirect,
            in_sitemap=visit.url in self._sitemap_urls,
            elapsed_ms=round(result.elapsed_time * 1_000),
        )
