"""Render-only page workspace. Evidence comes from a completed operator check."""

import asyncio
import re
import time
from collections import OrderedDict
from contextlib import aclosing
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from ..security.browser_analysis_limits import BrowserAnalysisLimits, BrowserAnalysisLimitExceeded, BrowserAnalysisLease
from ..site.crawler import SiteCrawler
from ..site.models import CrawlPage, SiteReport, PageRecord
from . import guest_site as site
from .browser_auth import (
    BrowserSessionPrincipal,
    require_browser_csrf,
    require_browser_origin,
    require_browser_secure_transport,
    require_browser_session,
)
from .errors import APIError, AUTH_REQUIRED, INVALID_REQUEST, RATE_LIMITED
from .guest_analysis import check_public_url

router = APIRouter(prefix="/api/browser/v1/site", include_in_schema=False)
_ai = BrowserAnalysisLimits(
    user_per_minute=3, user_per_hour=10, global_per_minute=3, global_per_hour=10, max_global_concurrent=1
)
# Keep a single bounded report per active session. No user-supplied evidence is accepted.
_reports: OrderedDict[str, tuple[float, PageRecord, SiteReport]] = OrderedDict()


def _operator(request: Request) -> BrowserSessionPrincipal:
    require_browser_secure_transport(request)
    if request.method == "POST":
        require_browser_origin(request)
    principal = require_browser_session(request)
    if request.method == "POST":
        require_browser_csrf(request, principal.session)
    return principal


def _admit(request: Request, who: BrowserSessionPrincipal, limits: BrowserAnalysisLimits) -> BrowserAnalysisLease:
    try:
        lease = limits.admit(who.session.username, request.client.host if request.client else "unknown")
    except BrowserAnalysisLimitExceeded as exc:
        raise APIError(
            RATE_LIMITED, "Please wait before trying again.", 429, headers={"Retry-After": str(exc.retry_after)}
        ) from None
    if who.runtime.sessions.refresh_if_live(who.session_id, who.session) is None:
        lease.cancel()
        raise APIError(AUTH_REQUIRED, "Sign in again.", 401)
    return lease


@router.get("/session")
async def session(request: Request) -> dict[str, object]:
    who = _operator(request)
    return dict(
        csrf_token=who.session.csrf_token,
        expires_in=90,
        bot_check_required=False,
        turnstile_sitekey=None,
        turnstile_action=None,
        crawl_max_pages=1,
        ai_available=request.app.state.gemini_service is not None,
    )


@router.post("/crawl")
@router.post("/recheck")
async def check(request: Request) -> Response:
    who = _operator(request)
    state = request.app.state
    recheck = request.url.path.endswith("/recheck")
    if recheck:
        again = await site._payload(request, site.RecheckRequest, 4096)
        if len(again.urls) != 1:
            raise APIError(INVALID_REQUEST, "Check one page at a time.", 422)
        raw = again.urls[0]
    else:
        payload = await site._payload(request, site.CrawlRequest, 4096)
        if payload.scope != "page":
            raise APIError(INVALID_REQUEST, "Only page checks are available.", 422)
        raw = payload.url
    url = check_public_url(raw, state.settings)
    crawler = SiteCrawler(
        state.safe_fetcher,
        state.settings,
        scope="page",
        concurrency=1,
        max_pages=1,
        timeout_seconds=25,
        request_id=getattr(request.state, "request_id", None),
    )
    page = None
    report = None
    data = bytearray()
    with _admit(request, who, state.browser_analysis_limits):
        try:
            async with asyncio.timeout(26), aclosing(crawler.crawl(url)) as events:
                async for event in events:
                    data.extend(site._line(event))
                    if len(data) > 1_000_000:
                        raise APIError("report_too_large", "This report is too large.", 413)
                    if isinstance(event, CrawlPage):
                        page = event.page
                    if isinstance(event, SiteReport):
                        report = event
        except TimeoutError:
            raise APIError("fetch_timeout", "The website took too long to answer.", 504) from None
    if page and report:
        _reports[who.session_id] = (time.monotonic(), page, report)
        _reports.move_to_end(who.session_id)
        while len(_reports) > 4:
            _reports.popitem(last=False)
    if recheck:
        if not page or not report:
            raise APIError("fetch_failed", "The page could not be rechecked.", 502)
        return Response(site.RecheckResponse(pages=[page]).model_dump_json(), media_type="application/json")
    return Response(bytes(data), media_type="application/x-ndjson")


class Intent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    url: str = Field(min_length=1, max_length=2048)
    question: str = Field(default="", max_length=300)
    field: Literal["title", "description"] = "title"
    platform: Literal[
        "wordpress", "shopify", "wix", "squarespace", "webflow", "ghost", "drupal", "nextjs", "html", "unknown"
    ] = "unknown"
    ids: list[str] = Field(default_factory=list, max_length=40)


def _unsafe(text: str) -> bool:
    return bool(
        re.search(
            r"(?i)https?://|www\.|\b(?:rank(?:s|ed|ing)?|backlinks?|traffic|pagerank|score|is indexed|are indexed)\b|\d+%",
            text,
        )
    )


@router.post("/ask")
@router.post("/plan")
@router.post("/advise")
@router.post("/drafts")
async def assist(request: Request) -> site.AdviceResponse | site.DraftResponse | site.AskResponse | site.PlanAnswer:
    who = _operator(request)
    service = request.app.state.gemini_service
    if service is None:
        raise site._unavailable()
    intent = await site._payload(request, Intent, 4096)
    saved = _reports.get(who.session_id)
    if not saved or time.monotonic() - saved[0] > 1200 or saved[1].url != intent.url:
        raise APIError("audit_required", "Run a new page check before asking Gemini.", 409)
    _, page, report = saved
    evidence = site.PageEvidence(
        url=page.url,
        title=page.title[:600],
        description=page.description[:600],
        h1=(page.h1 or [""])[0][:600],
        h2=[v[:200] for v in page.h2[:8]],
        copy_text=page.excerpt[:1600],
    )
    by_id = {j.id: j for j in report.jobs}
    jobs = [by_id[k] for k in dict.fromkeys(intent.ids) if k in by_id]
    action = request.url.path.rsplit("/", 1)[-1]
    with _admit(request, who, _ai):
        if action == "drafts":
            drafts = await site.run_draft_copy(
                request, site.DraftRequest(field=intent.field, pages=[evidence]), service
            )
            if not all(d.supported and d.quote.strip() and not _unsafe(d.text) for d in drafts.drafts):
                raise site._unavailable()
            return drafts
        if action == "ask" and len(intent.question.strip()) >= 4:
            answer = await site.run_ask_site(
                request,
                site.AskRequest(
                    question=intent.question,
                    pages=[evidence],
                    findings=[site.Finding(title=j.title[:600], affected=j.affected) for j in report.jobs[:15]],
                ),
                service,
            )
            answer.claims = [c for c in answer.claims if c.quote.strip() and not _unsafe(c.statement)]
            if not answer.claims:
                raise APIError("unsupported", "No verifiable quote was found. Ask about text on this page.", 422)
            answer.answer = "Evidence from the checked page"
            return answer
        if action == "advise" and len(jobs) == 1:
            j = jobs[0]
            issue = site.IssueEvidence(
                title=j.title[:600],
                why=j.reason[:2000],
                fix=j.fix[:2000],
                affected=j.affected,
                examples=[(urlsplit(page.url).path + " | " + i.detail)[:600] for i in j.items[:1]],
            )
            advice = await site.run_advise_on_issue(
                request, site.AdviceRequest(issue=issue, platform=intent.platform), service
            )
            advice.steps = [s for s in advice.steps if not _unsafe(s)]
            if not advice.steps:
                raise site._unavailable()
            advice.meaning = j.reason
            return advice
        if action == "plan" and 2 <= len(jobs) == len(intent.ids):
            issues = [
                site.OpenIssue(
                    title=j.title[:600],
                    impact=j.impact.value,
                    effort=j.effort,
                    affected=j.affected,
                    paths=[urlsplit(page.url).path[:600]],
                )
                for j in jobs
            ]
            plan = await site.run_plan_issues(request, site.PlanRequest(issues=issues), service)
            # Let Gemini choose order only. Explanations come from the measured rules.
            return site.PlanAnswer(
                steps=[
                    site.PlanStep(issue=s.issue, reason=jobs[s.issue].reason[:500]) for s in plan.steps if s.issue >= 0
                ]
            )
    raise APIError(INVALID_REQUEST, "Select a finding from the current page.", 422)
