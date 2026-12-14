"""Guest site crawls and evidence-checked AI assistance.

Both features are opt-in and reuse the guest origin, session, CSRF, bot-check
and process-local budget controls. Nothing about a crawl is stored here: AI
requests carry the page evidence the visitor already received.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import threading
import time
from collections.abc import AsyncGenerator
from contextlib import aclosing
from json import JSONDecodeError
from typing import Any, Literal, TypeVar
from urllib.parse import urlsplit

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError
from typing_extensions import Annotated

from ..ai.gemini import AIServiceError, GeminiService
from ..config import Settings
from ..security.guest_limits import GuestAnalysisLimits, GuestAuditLease, GuestLimitExceeded
from ..site.crawler import SiteCrawler
from ..site.models import CrawlEvent, CrawlFailure, CrawlScope, PageRecord
from .errors import APIError, INVALID_REQUEST, UPSTREAM_AI_UNAVAILABLE
from .guest_analysis import (
    DuplicateJSONKeyError,
    _limited,
    _read_bounded_json,
    _unique_json_object,
    check_public_url,
    require_guest,
    verify_challenge,
)


logger = logging.getLogger("seo_sensei.guest_site")
router = APIRouter(prefix="/api/guest/v1", tags=["guest-site"])
CRAWL_PATH = "/api/guest/v1/crawl"
MAX_RECHECKED_PAGES = 10
_WEB_ADDRESS = re.compile(r"(?:https?://|www\.)[^\s\"'<>)]+", re.IGNORECASE)
CRAWL_BODY_BYTES = 4_096
RECHECK_BODY_BYTES = 24_576
AI_BODY_BYTES = 131_072
# The proxy sets the same limits in Caddyfile. The request middleware enforces these.
BODY_LIMITS = {
    CRAWL_PATH: CRAWL_BODY_BYTES,
    "/api/guest/v1/recheck": RECHECK_BODY_BYTES,
    "/api/guest/v1/drafts": AI_BODY_BYTES,
    "/api/guest/v1/ask": AI_BODY_BYTES,
    "/api/guest/v1/advise": AI_BODY_BYTES,
    "/api/guest/v1/plan": AI_BODY_BYTES,
}
ModelT = TypeVar("ModelT", bound=BaseModel)

PageText = Annotated[str, StringConstraints(max_length=600)]


class _Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CrawlRequest(_Request):
    url: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=2_048)]
    challenge_token: str | None = None
    scope: CrawlScope = "site"


class RecheckRequest(_Request):
    urls: list[Annotated[str, StringConstraints(strict=True, min_length=1, max_length=2_048)]] = Field(
        min_length=1, max_length=MAX_RECHECKED_PAGES
    )
    challenge_token: str | None = None


class RecheckResponse(BaseModel):
    pages: list[PageRecord]


class PageEvidence(_Request):
    url: Annotated[str, StringConstraints(min_length=1, max_length=2_048)]
    title: PageText = ""
    description: PageText = ""
    h1: PageText = ""
    h2: list[PageText] = Field(default_factory=list, max_length=12)
    copy_text: Annotated[str, StringConstraints(max_length=1_600)] = ""


class DraftRequest(_Request):
    field: Literal["title", "description"]
    pages: list[PageEvidence] = Field(min_length=1, max_length=8)


class Finding(_Request):
    title: PageText
    affected: int = Field(ge=0, le=10_000)


class AskRequest(_Request):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=300)]
    pages: list[PageEvidence] = Field(min_length=1, max_length=60)
    findings: list[Finding] = Field(default_factory=list, max_length=30)


class IssueEvidence(_Request):
    title: PageText
    why: Annotated[str, StringConstraints(max_length=2_000)]
    fix: Annotated[str, StringConstraints(max_length=2_000)]
    affected: int = Field(ge=1, le=10_000)
    examples: list[PageText] = Field(default_factory=list, max_length=8)


class AdviceRequest(_Request):
    issue: IssueEvidence
    platform: Literal[
        "wordpress", "shopify", "wix", "squarespace", "webflow", "ghost", "drupal", "nextjs", "html", "unknown"
    ] = "unknown"


class AdviceResponse(BaseModel):
    meaning: str
    steps: list[str]


class OpenIssue(_Request):
    title: PageText
    impact: Literal["blocking", "high", "medium", "low"]
    effort: PageText
    affected: int = Field(ge=1, le=10_000)
    paths: list[PageText] = Field(default_factory=list, max_length=5)


class PlanRequest(_Request):
    issues: list[OpenIssue] = Field(min_length=2, max_length=40)


class PlanStep(BaseModel):
    issue: int
    reason: str


class PlanAnswer(BaseModel):
    steps: list[PlanStep]


class Draft(BaseModel):
    url: str
    text: str
    quote: str
    supported: bool
    concern: str | None = None


class DraftResponse(BaseModel):
    drafts: list[Draft]


class Claim(BaseModel):
    statement: str
    url: str
    quote: str


class AskResponse(BaseModel):
    answer: str
    claims: list[Claim]
    discarded: int


class VerifiedVisitors:
    """Visitors who passed the bot check, so AI calls need no second widget."""

    def __init__(self, *, capacity: int = 2_048, lifetime_seconds: float = 3_600) -> None:
        self._capacity = capacity
        self._lifetime = lifetime_seconds
        self._expiry: dict[str, float] = {}
        self._lock = threading.Lock()

    def add(self, visitor_id: str) -> None:
        now = time.monotonic()
        with self._lock:
            self._expiry = {key: expiry for key, expiry in self._expiry.items() if expiry > now}
            if len(self._expiry) < self._capacity or visitor_id in self._expiry:
                self._expiry[visitor_id] = now + self._lifetime

    def __contains__(self, visitor_id: str) -> bool:
        with self._lock:
            return self._expiry.get(visitor_id, 0) > time.monotonic()


def crawl_limits(settings: Settings, base: GuestAnalysisLimits) -> GuestAnalysisLimits:
    hourly = settings.guest_crawls_per_visitor_per_hour
    daily = max(settings.guest_crawls_global_per_day, hourly)
    return base.with_overrides(
        # Room for a typo and a retry. The hourly budget is the real limit.
        visitor_per_minute=min(4, hourly),
        visitor_per_hour=hourly,
        ip_per_minute=min(8, hourly * 3),
        ip_per_hour=hourly * 3,
        global_per_minute=min(8, daily),
        global_per_hour=daily,
        global_daily=daily,
    )


def page_limits(settings: Settings, base: GuestAnalysisLimits) -> GuestAnalysisLimits:
    """Budget for reading a few named pages. Checking a fix should not cost a whole crawl."""

    hourly = settings.guest_page_checks_per_visitor_per_hour
    daily = max(settings.guest_page_checks_global_per_day, hourly)
    return base.with_overrides(
        visitor_per_minute=min(8, hourly),
        visitor_per_hour=hourly,
        ip_per_minute=min(16, hourly * 3),
        ip_per_hour=hourly * 3,
        global_per_minute=min(30, daily),
        global_per_hour=daily,
        global_daily=daily,
    )


def ai_limits(settings: Settings, base: GuestAnalysisLimits) -> GuestAnalysisLimits:
    hourly = settings.guest_ai_per_visitor_per_hour
    daily = max(settings.guest_ai_global_per_day, hourly)
    return base.with_overrides(
        visitor_per_minute=min(6, hourly),
        visitor_per_hour=hourly,
        ip_per_minute=min(12, hourly * 3),
        ip_per_hour=hourly * 3,
        global_per_minute=min(20, daily),
        global_per_hour=daily,
        global_daily=daily,
        max_global_concurrent=settings.ai_max_concurrency,
    )


async def _payload(request: Request, model: type[ModelT], limit: int) -> ModelT:
    body = await _read_bounded_json(request, limit)
    try:
        return model.model_validate(json.loads(body, object_pairs_hook=_unique_json_object))
    except (JSONDecodeError, UnicodeDecodeError, DuplicateJSONKeyError, RecursionError):
        raise APIError(INVALID_REQUEST, "The request JSON is invalid.", 400) from None
    except ValidationError:
        raise APIError(INVALID_REQUEST, "The request payload is invalid.", 422) from None


def _line(event: CrawlEvent) -> bytes:
    return event.model_dump_json(exclude_defaults=False).encode("utf-8") + b"\n"


def _admit_bot_attempt(request: Request, address: str) -> None:
    if request.app.state.settings.guest_turnstile_test_mode:
        return
    try:
        request.app.state.guest_crawl_limits.admit_bot_attempt(address)
    except GuestLimitExceeded as exc:
        raise _limited(exc) from None


async def _admit_fetch(
    request: Request, limits: GuestAnalysisLimits, visitor_id: str, address: str, token: str | None, verified: bool
) -> GuestAuditLease:
    """Take one slot, then spend the bot check. A failed check costs the visitor nothing."""

    try:
        lease: GuestAuditLease = limits.admit_audit(visitor_id, address)
    except GuestLimitExceeded as exc:
        raise _limited(exc) from None
    try:
        if not verified:
            await verify_challenge(request, token)
            request.app.state.guest_verified_visitors.add(visitor_id)
        lease.commit()
    except BaseException:
        lease.release()
        raise
    return lease


@router.post("/crawl")
async def crawl_guest_site(request: Request) -> StreamingResponse:
    """Read one page or one whole host, streaming each page as a JSON line, then the report."""

    session, address = require_guest(request)
    settings: Settings = request.app.state.settings
    _admit_bot_attempt(request, address)
    payload = await _payload(request, CrawlRequest, CRAWL_BODY_BYTES)
    url = check_public_url(payload.url, settings)
    state = request.app.state
    limits = state.guest_page_limits if payload.scope == "page" else state.guest_crawl_limits
    lease = await _admit_fetch(request, limits, session.visitor_id, address, payload.challenge_token, False)

    request_id = getattr(request.state, "request_id", None)
    crawler = SiteCrawler(
        request.app.state.safe_fetcher,
        settings,
        max_pages=settings.guest_crawl_max_pages,
        scope=payload.scope,
        concurrency=settings.guest_crawl_concurrency,
        timeout_seconds=settings.guest_crawl_timeout_seconds,
        request_id=request_id,
    )

    async def events() -> AsyncGenerator[bytes, None]:
        try:
            async with aclosing(crawler.crawl(url)) as found:
                async for event in found:
                    yield _line(event)
        except Exception:
            logger.exception("guest_crawl_failed", extra={"request_id": request_id or "-", "endpoint": CRAWL_PATH})
            yield _line(CrawlFailure(code="internal_server_error", message="The crawl stopped unexpectedly."))

    return _LeasedStream(events(), lease)


@router.post("/recheck", response_model=RecheckResponse)
async def recheck_pages(request: Request) -> RecheckResponse:
    """Read a few pages of one host again so a visitor can confirm a fix."""

    session, address = require_guest(request)
    settings: Settings = request.app.state.settings
    verified = session.visitor_id in request.app.state.guest_verified_visitors
    if not verified:
        _admit_bot_attempt(request, address)
    payload = await _payload(request, RecheckRequest, RECHECK_BODY_BYTES)
    urls = [check_public_url(url, settings) for url in payload.urls]
    if len({urlsplit(url)[:2] for url in urls}) != 1:
        raise APIError(INVALID_REQUEST, "Check pages from one website at a time.", 422)
    lease = await _admit_fetch(
        request, request.app.state.guest_page_limits, session.visitor_id, address, payload.challenge_token, verified
    )
    try:
        crawler = SiteCrawler(
            request.app.state.safe_fetcher,
            settings,
            max_pages=MAX_RECHECKED_PAGES,
            concurrency=settings.guest_crawl_concurrency,
            request_id=getattr(request.state, "request_id", None),
        )
        async with asyncio.timeout(settings.guest_crawl_timeout_seconds):
            return RecheckResponse(pages=await crawler.recheck(urls))
    except TimeoutError:
        raise APIError("recheck_timed_out", "The website took too long to answer. Try again.", 504) from None
    finally:
        lease.release()


class _LeasedStream(StreamingResponse):
    """Stop the crawl, then return its slot, however the stream ends.

    A visitor can leave while a line is being sent. The crawl is paused at that moment, so without an
    explicit close its open requests would run on until the generator was garbage collected.
    """

    def __init__(self, content: AsyncGenerator[bytes, None], lease: GuestAuditLease) -> None:
        super().__init__(content, media_type="application/x-ndjson")
        self._events = content
        self._lease = lease

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            try:
                await self._events.aclose()
            finally:
                self._lease.release()


def _normalize(value: str) -> str:
    value = value.translate({0x2019: "'", 0x2018: "'", 0x201C: '"', 0x201D: '"', 0x00A0: " "})
    return re.sub(r"\s+", " ", value).strip(" .\"'").casefold()


def _page_text(page: PageEvidence) -> str:
    return _normalize(" \n ".join([page.title, page.description, page.h1, *page.h2, page.copy_text]))


def _context(pages: list[PageEvidence], budget: int) -> list[dict[str, Any]]:
    """Share the prompt budget evenly so late pages are not silently dropped."""

    fixed = sum(len(page.title) + len(page.description) + len(page.h1) + 120 for page in pages)
    share = max(0, (budget - fixed) // max(1, len(pages)))
    return [
        {
            "index": index,
            "path": re.sub(r"^https?://[^/]+", "", page.url.split("?")[0])[:200] or "/",
            "title": page.title,
            "description": page.description,
            "h1": page.h1,
            "h2": [heading[:120] for heading in page.h2[: 8 if share > 600 else 3]],
            "copy": page.copy_text[: max(0, share - 240)],
        }
        for index, page in enumerate(pages)
    ]


async def _admit_ai(request: Request, model: type[ModelT]) -> tuple[ModelT, GeminiService, GuestAuditLease]:
    session, address = require_guest(request)
    settings: Settings = request.app.state.settings
    service = getattr(request.app.state, "gemini_service", None)
    if not settings.guest_ai_enabled or service is None:
        raise APIError(UPSTREAM_AI_UNAVAILABLE, "AI assistance is not configured on this server.", 503)
    if not settings.guest_turnstile_test_mode and session.visitor_id not in request.app.state.guest_verified_visitors:
        raise APIError("crawl_required", "Run a crawl in this session before using AI assistance.", 403)
    payload = await _payload(request, model, AI_BODY_BYTES)
    try:
        lease = request.app.state.guest_ai_limits.admit_audit(session.visitor_id, address)
    except GuestLimitExceeded as exc:
        raise _limited(exc) from None
    lease.commit()
    return payload, service, lease


def _unavailable() -> APIError:
    return APIError(UPSTREAM_AI_UNAVAILABLE, "The AI service did not return a usable answer. Try again.", 503)


def _concern(text: str, page: PageEvidence, quote_found: bool, field: str) -> str | None:
    source = _page_text(page)
    invented = [number for number in re.findall(r"\d[\d.,]*\d|\d", text) if number not in source]
    if invented:
        return f"Contains {', '.join(invented[:3])}, which is not in the page text."
    if not quote_found:
        return "The quoted source was not found on the page."
    if field == "title" and len(text) > 65:
        return f"{len(text)} characters. It may be cut in results."
    if field == "description" and len(text) > 165:
        return f"{len(text)} characters. It may be cut in results."
    return None


@router.post("/drafts", response_model=DraftResponse)
async def draft_copy(request: Request) -> DraftResponse:
    """Draft titles or descriptions and check each quote against its page."""

    payload, service, lease = await _admit_ai(request, DraftRequest)
    try:
        return await run_draft_copy(request, payload, service)
    finally:
        lease.release()


async def run_draft_copy(request: Request, payload: DraftRequest, service: GeminiService) -> DraftResponse:
    try:
        budget = request.app.state.settings.max_ai_input_size - 4_000
        result = await service.draft_copy(
            payload.field, _context(payload.pages, budget), request_id=getattr(request.state, "request_id", None)
        )
    except AIServiceError:
        raise _unavailable() from None
    drafts: dict[int, Draft] = {}
    for item in result.drafts:
        if item.page >= len(payload.pages) or item.page in drafts:
            continue
        page = payload.pages[item.page]
        found = _normalize(item.source_quote) in _page_text(page)
        concern = _concern(item.text, page, found, payload.field)
        drafts[item.page] = Draft(
            url=page.url,
            text=item.text,
            quote=item.source_quote if found else "",
            supported=concern is None,
            concern=concern,
        )
    if not drafts:
        raise _unavailable()
    return DraftResponse(drafts=[drafts[index] for index in sorted(drafts)])


@router.post("/ask", response_model=AskResponse)
async def ask_site(request: Request) -> AskResponse:
    """Answer one question from crawled pages, keeping only claims whose quote checks out."""

    payload, service, lease = await _admit_ai(request, AskRequest)
    try:
        return await run_ask_site(request, payload, service)
    finally:
        lease.release()


async def run_ask_site(request: Request, payload: AskRequest, service: GeminiService) -> AskResponse:
    try:
        budget = request.app.state.settings.max_ai_input_size - 6_000
        result = await service.answer_about_site(
            payload.question,
            _context(payload.pages, budget),
            [finding.model_dump() for finding in payload.findings],
            request_id=getattr(request.state, "request_id", None),
        )
    except AIServiceError:
        raise _unavailable() from None
    claims = [
        Claim(statement=claim.statement, url=payload.pages[claim.page].url, quote=claim.source_quote)
        for claim in result.claims
        if claim.page < len(payload.pages) and _normalize(claim.source_quote) in _page_text(payload.pages[claim.page])
    ]
    return AskResponse(answer=result.answer, claims=claims, discarded=len(result.claims) - len(claims))


@router.post("/advise", response_model=AdviceResponse)
async def advise_on_issue(request: Request) -> AdviceResponse:
    """Explain one observed issue and how to fix it on the owner's platform."""

    payload, service, lease = await _admit_ai(request, AdviceRequest)
    try:
        return await run_advise_on_issue(request, payload, service)
    finally:
        lease.release()


async def run_advise_on_issue(request: Request, payload: AdviceRequest, service: GeminiService) -> AdviceResponse:
    try:
        result = await service.advise_on_issue(
            payload.issue.model_dump(), payload.platform, request_id=getattr(request.state, "request_id", None)
        )
    except AIServiceError:
        raise _unavailable() from None
    # An address the visitor did not supply cannot be checked here, so it is never shown.
    known = _normalize(json.dumps(payload.issue.model_dump(), ensure_ascii=False))
    if _unknown_address(result.meaning, known):
        raise _unavailable()
    steps = [step for step in result.steps if not _unknown_address(step, known)]
    if not steps:
        raise _unavailable()
    return AdviceResponse(meaning=result.meaning, steps=steps)


def _unknown_address(text: str, known: str) -> bool:
    return any(_normalize(match.rstrip(".,;:")) not in known for match in _WEB_ADDRESS.findall(text))


@router.post("/plan", response_model=PlanAnswer)
async def plan_issues(request: Request) -> PlanAnswer:
    """Order the open issues. Only issues the visitor sent can appear in the answer."""

    payload, service, lease = await _admit_ai(request, PlanRequest)
    try:
        return await run_plan_issues(request, payload, service)
    finally:
        lease.release()


async def run_plan_issues(request: Request, payload: PlanRequest, service: GeminiService) -> PlanAnswer:
    try:
        result = await service.plan_issues(
            [{"index": index, **issue.model_dump()} for index, issue in enumerate(payload.issues)],
            request_id=getattr(request.state, "request_id", None),
        )
    except AIServiceError:
        raise _unavailable() from None
    chosen: dict[int, str] = {}
    for step in result.plan:
        if step.issue < len(payload.issues):
            chosen.setdefault(step.issue, step.reason)
    if not chosen:
        raise _unavailable()
    return PlanAnswer(steps=[PlanStep(issue=index, reason=reason) for index, reason in chosen.items()])
