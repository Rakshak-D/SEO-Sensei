"""Guest site crawls and evidence-checked AI assistance.

Both features are opt-in and reuse the guest origin, session, CSRF, bot-check
and process-local budget controls. Nothing about a crawl is stored here: AI
requests carry the page evidence the visitor already received.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from collections.abc import AsyncIterator
from json import JSONDecodeError
from typing import Any, Literal, TypeVar

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError
from typing_extensions import Annotated

from ..ai.gemini import AIServiceError, GeminiService
from ..config import Settings
from ..security.guest_limits import GuestAnalysisLimits, GuestAuditLease, GuestLimitExceeded
from ..site.crawler import SiteCrawler
from ..site.models import CrawlEvent, CrawlFailure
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
DRAFT_PATH = "/api/guest/v1/drafts"
ASK_PATH = "/api/guest/v1/ask"
CRAWL_BODY_BYTES = 4_096
AI_BODY_BYTES = 131_072
ModelT = TypeVar("ModelT", bound=BaseModel)

PageText = Annotated[str, StringConstraints(max_length=600)]


class _Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CrawlRequest(_Request):
    url: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=2_048)]
    challenge_token: str | None = None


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


@router.post("/crawl")
async def crawl_guest_site(request: Request) -> StreamingResponse:
    """Crawl one host and stream each page as a JSON line, then the site report."""

    session, address = require_guest(request)
    settings: Settings = request.app.state.settings
    limits: GuestAnalysisLimits = request.app.state.guest_crawl_limits
    if not settings.guest_turnstile_test_mode:
        try:
            limits.admit_bot_attempt(address)
        except GuestLimitExceeded as exc:
            raise _limited(exc) from None
    payload = await _payload(request, CrawlRequest, CRAWL_BODY_BYTES)
    url = check_public_url(payload.url, settings)
    try:
        lease: GuestAuditLease = limits.admit_audit(session.visitor_id, address)
    except GuestLimitExceeded as exc:
        raise _limited(exc) from None
    try:
        await verify_challenge(request, payload.challenge_token)
        request.app.state.guest_verified_visitors.add(session.visitor_id)
        lease.commit()
    except BaseException:
        lease.release()
        raise

    request_id = getattr(request.state, "request_id", None)
    crawler = SiteCrawler(
        request.app.state.safe_fetcher,
        settings,
        max_pages=settings.guest_crawl_max_pages,
        concurrency=settings.guest_crawl_concurrency,
        timeout_seconds=settings.guest_crawl_timeout_seconds,
        request_id=request_id,
    )

    async def events() -> AsyncIterator[bytes]:
        try:
            async for event in crawler.crawl(url):
                yield _line(event)
        except Exception:
            logger.exception("guest_crawl_failed", extra={"request_id": request_id or "-", "endpoint": CRAWL_PATH})
            yield _line(CrawlFailure(code="internal_server_error", message="The crawl stopped unexpectedly."))

    return _LeasedStream(events(), lease)


class _LeasedStream(StreamingResponse):
    """Return the concurrency slot however the stream ends, including before it starts."""

    def __init__(self, content: AsyncIterator[bytes], lease: GuestAuditLease) -> None:
        super().__init__(content, media_type="application/x-ndjson")
        self._lease = lease

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        try:
            await super().__call__(scope, receive, send)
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
            "path": re.sub(r"^https?://[^/]+", "", page.url)[:200] or "/",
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
        budget = request.app.state.settings.max_ai_input_size - 4_000
        result = await service.draft_copy(
            payload.field, _context(payload.pages, budget), request_id=getattr(request.state, "request_id", None)
        )
    except AIServiceError:
        raise _unavailable() from None
    finally:
        lease.release()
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
        budget = request.app.state.settings.max_ai_input_size - 6_000
        result = await service.answer_about_site(
            payload.question,
            _context(payload.pages, budget),
            [finding.model_dump() for finding in payload.findings],
            request_id=getattr(request.state, "request_id", None),
        )
    except AIServiceError:
        raise _unavailable() from None
    finally:
        lease.release()
    claims = [
        Claim(statement=claim.statement, url=payload.pages[claim.page].url, quote=claim.source_quote)
        for claim in result.claims
        if claim.page < len(payload.pages) and _normalize(claim.source_quote) in _page_text(payload.pages[claim.page])
    ]
    return AskResponse(answer=result.answer, claims=claims, discarded=len(result.claims) - len(claims))
