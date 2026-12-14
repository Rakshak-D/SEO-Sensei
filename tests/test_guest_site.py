from __future__ import annotations

import asyncio
from contextlib import aclosing
import json

import pytest
from fastapi.testclient import TestClient
from starlette.requests import ClientDisconnect

from backend.app.ai.gemini import AIServiceError, AIServiceErrorCode
from backend.app.ai.models import (
    CopyDraft,
    CopyDraftsResponse,
    FixAdviceResponse,
    PlannedIssue,
    PlanResponse,
    SiteAnswerResponse,
    SiteClaim,
)
from backend.app.api.guest_site import _LeasedStream
from backend.app.config import get_settings
from backend.app.security.fetcher import SafeFetcher
from backend.app.site.crawler import SiteCrawler
from tests.test_guest_audits import ORIGIN, FakeTurnstileVerifier, _bootstrap, _error, _load_main, _post_headers
from tests.test_safe_fetcher import _serve, fetcher_module, settings as fetch_settings
from tests.test_site_crawl import Site, document


CRAWL, DRAFTS, ASK, RECHECK, ADVISE, PLAN = (
    f"/api/guest/v1/{name}" for name in ("crawl", "drafts", "ask", "recheck", "advise", "plan")
)
PAGE = {
    "url": "https://site.example/dogs",
    "title": "Dogs",
    "description": "",
    "h1": "Taking a dog",
    "h2": [],
    "copy_text": "Dogs travel free. They’re welcome on deck 2.",
}


class FakeGemini:
    def __init__(self) -> None:
        self.drafts: list[CopyDraft] = []
        self.answer = SiteAnswerResponse(answer="Yes.", claims=[])
        self.advice = FixAdviceResponse(meaning="Search engines skip it.", steps=["Open the page settings."])
        self.plan = [PlannedIssue(issue=0, reason="It hides pages.")]
        self.fail = False
        self.contexts: list[list[dict[str, object]]] = []

    async def draft_copy(self, field, pages, *, request_id=None):
        self.contexts.append(pages)
        if self.fail:
            raise AIServiceError(AIServiceErrorCode.UNAVAILABLE)
        return CopyDraftsResponse(drafts=self.drafts)

    async def answer_about_site(self, question, pages, findings, *, request_id=None):
        self.contexts.append(pages)
        if self.fail:
            raise AIServiceError(AIServiceErrorCode.UNAVAILABLE)
        return self.answer

    async def advise_on_issue(self, issue, platform, *, request_id=None):
        return self.advice

    async def plan_issues(self, issues, *, request_id=None):
        return PlanResponse(plan=self.plan)

    async def aclose(self) -> None:
        return None


def _client(monkeypatch: pytest.MonkeyPatch, *, test_mode: bool = True, **settings: str):
    defaults = {"GUEST_CRAWL_ENABLED": "true", "GUEST_AI_ENABLED": "true", "GUEST_CRAWL_MAX_PAGES": "10"}
    main = _load_main(monkeypatch, test_mode=test_mode, settings=defaults | settings)
    return TestClient(main.app, base_url=ORIGIN)


@pytest.fixture()
def site_client(monkeypatch: pytest.MonkeyPatch):
    with _client(monkeypatch) as client:
        site = Site({"/": document('<a href="/a">A</a>'), "/a": document(title="Second page here")})
        site.aclose = lambda: asyncio.sleep(0)  # type: ignore[attr-defined]
        client.app.state.safe_fetcher = site
        client.app.state.gemini_service = FakeGemini()
        yield client, site
    get_settings.cache_clear()


def _events(response) -> list[dict[str, object]]:
    return [json.loads(line) for line in response.text.splitlines()]


def test_routes_are_absent_until_enabled(monkeypatch: pytest.MonkeyPatch) -> None:
    main = _load_main(monkeypatch, settings={"GUEST_CRAWL_ENABLED": "false", "GUEST_AI_ENABLED": "false"})
    with TestClient(main.app, base_url=ORIGIN) as client:
        session = _bootstrap(client)
        assert "crawl_max_pages" not in session.json()
        for path in (CRAWL, DRAFTS, ASK, RECHECK, ADVISE, PLAN):
            assert client.post(path, json={}, headers=_post_headers(session)).status_code == 404
    get_settings.cache_clear()


def test_crawl_streams_pages_then_a_report_and_frees_its_slot(site_client) -> None:
    client, _ = site_client
    session = _bootstrap(client)
    assert session.json()["crawl_max_pages"] == 10
    for _ in range(2):
        response = client.post(CRAWL, json={"url": "https://site.example/"}, headers=_post_headers(session))
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("application/x-ndjson")
        assert response.headers["cache-control"] == "no-store"
        assert [event["type"] for event in _events(response)] == ["start", "page", "page", "report"]


def test_crawl_needs_the_session_csrf_and_exact_origin(site_client) -> None:
    client, site = site_client
    body = {"url": "https://site.example/"}
    _error(client.post(CRAWL, json=body, headers={"Origin": ORIGIN}), status=401, code="guest_session_required")
    session = _bootstrap(client)
    _error(client.post(CRAWL, json=body, headers=_post_headers(session, csrf=False)), status=403, code="csrf_rejected")
    for origin in (None, "https://evil.example", "chrome-extension://test-extension-id"):
        response = client.post(CRAWL, json=body, headers=_post_headers(session, origin=origin))
        _error(response, status=403, code="origin_rejected")
    assert site.requested == []


@pytest.mark.parametrize(
    ("body", "status"),
    [
        ({"url": "ftp://site.example/"}, 422),
        ({"url": "https://site.example/", "extra": 1}, 422),
        ({"url": "https://site.example/" + "a" * 5_000}, 413),
        ({}, 422),
    ],
)
def test_crawl_rejects_bad_bodies(site_client, body, status) -> None:
    client, site = site_client
    response = client.post(CRAWL, json=body, headers=_post_headers(_bootstrap(client)))
    assert response.status_code == status
    assert site.requested == []


def test_crawl_budget_is_enforced(monkeypatch: pytest.MonkeyPatch) -> None:
    with _client(monkeypatch, GUEST_CRAWLS_PER_VISITOR_PER_HOUR="2") as client:
        client.app.state.safe_fetcher = Site({"/": document()})
        client.app.state.safe_fetcher.aclose = lambda: asyncio.sleep(0)
        headers = _post_headers(_bootstrap(client))
        codes = [
            client.post(CRAWL, json={"url": "https://site.example/"}, headers=headers).status_code for _ in range(3)
        ]
        assert codes == [200, 200, 429]
    get_settings.cache_clear()


def test_leaving_stops_the_crawl_before_its_slot_is_returned() -> None:
    class Slow(Site):
        waiting = stopped = 0

        async def fetch_url(self, url, request_id=None):
            if url.endswith(("/", "/a")):
                return await super().fetch_url(url, request_id)
            self.waiting += 1
            try:
                await asyncio.Event().wait()
            finally:
                self.stopped += 1

    links = "".join(f'<a href="/{name}">Page {name}</a>' for name in "abcd")
    site = Slow({"/": document(links)})
    order: list[object] = []

    class Lease:
        def release(self) -> None:
            order.append(("released", site.stopped))

    async def scenario() -> None:
        async def lines():
            crawler = SiteCrawler(site, get_settings(), max_pages=10)
            async with aclosing(crawler.crawl("https://site.example/")) as events:
                async for event in events:
                    yield event.model_dump_json().encode()

        async def send(message) -> None:
            return None

        stream = _LeasedStream(lines(), Lease())  # type: ignore[arg-type]
        scope = {"type": "http", "asgi": {"spec_version": "2.4"}}
        visit = asyncio.create_task(stream(scope, asyncio.Event().wait, send))
        while site.waiting < 3:
            await asyncio.sleep(0.01)
        visit.cancel()
        await asyncio.gather(visit, return_exceptions=True)

        # The connection can also drop while a line is being sent, with the crawl paused.
        async def drop(message) -> None:
            if site.waiting == 6:
                raise OSError

        with pytest.raises(ClientDisconnect):
            await _LeasedStream(lines(), Lease())(scope, asyncio.Event().wait, drop)  # type: ignore[arg-type]

    asyncio.run(asyncio.wait_for(scenario(), 10))
    assert order == [("released", 3), ("released", 6)]


def test_an_unexpected_crawl_error_ends_the_stream_without_detail(site_client) -> None:
    client, site = site_client

    async def broken(*_args, **_kwargs):
        raise RuntimeError("secret path /srv/app")

    site.fetch_url = broken
    headers = _post_headers(_bootstrap(client))
    response = client.post(CRAWL, json={"url": "https://site.example/"}, headers=headers)
    assert [event["type"] for event in _events(response)] == ["failure"]
    assert "secret" not in response.text


def test_bot_check_gates_crawls_and_then_unlocks_ai(monkeypatch: pytest.MonkeyPatch) -> None:
    with _client(monkeypatch, test_mode=False) as client:
        client.app.state.safe_fetcher = Site({"/": document()})
        client.app.state.safe_fetcher.aclose = lambda: asyncio.sleep(0)
        client.app.state.gemini_service = FakeGemini()
        client.app.state.guest_turnstile_verifier = FakeTurnstileVerifier(valid=False)
        headers = _post_headers(_bootstrap(client))
        ask = {"question": "Can dogs travel?", "pages": [PAGE]}
        _error(client.post(ASK, json=ask, headers=headers), status=403, code="crawl_required")
        crawl = {"url": "https://site.example/", "challenge_token": "token-one"}
        assert client.post(CRAWL, json=crawl, headers=headers).json()["error"]["code"] == "bot_verification_failed"
        _error(client.post(ASK, json=ask, headers=headers), status=403, code="crawl_required")
        client.app.state.guest_turnstile_verifier = FakeTurnstileVerifier()
        crawl["challenge_token"] = "token-two"
        assert client.post(CRAWL, json=crawl, headers=headers).status_code == 200
        assert client.post(ASK, json=ask, headers=headers).status_code == 200
    get_settings.cache_clear()


def test_drafts_are_checked_against_the_page(site_client) -> None:
    client, _ = site_client
    gemini = client.app.state.gemini_service
    pages = [PAGE | {"url": f"https://site.example/{index}"} for index in range(3)]
    gemini.drafts = [
        CopyDraft(page=0, text="Dogs travel free on our boats", source_quote="Dogs travel free"),
        CopyDraft(page=1, text="Dogs travel for 15 euros", source_quote="Dogs travel free"),
        CopyDraft(page=2, text="Dogs get a biscuit", source_quote="Every dog gets a biscuit"),
        CopyDraft(page=9, text="Not a page that was sent", source_quote="x"),
    ]
    response = client.post(DRAFTS, json={"field": "title", "pages": pages}, headers=_post_headers(_bootstrap(client)))
    drafts = response.json()["drafts"]
    assert [draft["supported"] for draft in drafts] == [True, False, False]
    assert "15" in drafts[1]["concern"]
    assert drafts[2]["quote"] == "" and "not found" in drafts[2]["concern"]


def test_answers_keep_only_claims_whose_quote_is_on_the_page(site_client) -> None:
    client, _ = site_client
    client.app.state.gemini_service.answer = SiteAnswerResponse(
        answer="Dogs are fine.",
        claims=[
            SiteClaim(page=0, statement="Dogs are free.", source_quote="they're welcome on deck 2"),
            SiteClaim(page=0, statement="Cats are free.", source_quote="Cats travel free"),
            SiteClaim(page=7, statement="Invented page.", source_quote="Dogs"),
        ],
    )
    body = {"question": "Can dogs travel?", "pages": [PAGE]}
    response = client.post(ASK, json=body, headers=_post_headers(_bootstrap(client)))
    assert [claim["statement"] for claim in response.json()["claims"]] == ["Dogs are free."]
    assert response.json()["discarded"] == 2


def test_a_page_check_opens_only_that_page(site_client) -> None:
    client, site = site_client
    body = {"url": "https://site.example/", "scope": "page"}
    events = _events(client.post(CRAWL, json=body, headers=_post_headers(_bootstrap(client))))
    assert [event["type"] for event in events] == ["start", "page", "report"]
    assert events[0]["scope"] == "page"
    assert "https://site.example/a" not in site.requested


def test_recheck_reads_only_the_named_pages(site_client) -> None:
    client, site = site_client
    headers = _post_headers(_bootstrap(client))
    response = client.post(RECHECK, json={"urls": ["https://site.example/"]}, headers=headers)
    assert response.status_code == 200
    assert [page["url"] for page in response.json()["pages"]] == ["https://site.example/"]
    assert "https://site.example/a" not in site.requested


@pytest.mark.parametrize(
    "urls",
    [
        [],
        ["https://site.example/", "https://other.example/"],
        ["https://site.example/", "http://site.example/"],
        ["ftp://site.example/"],
        ["http://127.0.0.1/"],
        [f"https://site.example/{index}" for index in range(11)],
    ],
)
def test_recheck_refuses_other_sites_private_addresses_and_long_lists(site_client, urls) -> None:
    client, site = site_client
    response = client.post(RECHECK, json={"urls": urls}, headers=_post_headers(_bootstrap(client)))
    assert 400 <= response.status_code < 500
    assert site.requested == []


def test_recheck_needs_the_bot_check_once_and_has_its_own_budget(monkeypatch: pytest.MonkeyPatch) -> None:
    with _client(monkeypatch, test_mode=False, GUEST_PAGE_CHECKS_PER_VISITOR_PER_HOUR="1") as client:
        client.app.state.safe_fetcher = Site({"/": document()})
        client.app.state.safe_fetcher.aclose = lambda: asyncio.sleep(0)
        client.app.state.guest_turnstile_verifier = FakeTurnstileVerifier()
        headers = _post_headers(_bootstrap(client))
        body = {"urls": ["https://site.example/"]}
        assert client.post(RECHECK, json=body, headers=headers).status_code == 403
        crawl = {"url": "https://site.example/", "challenge_token": "token-one"}
        assert client.post(CRAWL, json=crawl, headers=headers).status_code == 200
        assert [client.post(RECHECK, json=body, headers=headers).status_code for _ in range(2)] == [200, 429]
    get_settings.cache_clear()


ISSUE = {
    "title": "Broken links",
    "why": "Dead end",
    "fix": "Change it",
    "affected": 1,
    "examples": ["https://site.example/a"],
}


def test_advice_drops_steps_that_send_the_owner_to_an_unknown_address(site_client) -> None:
    client, _ = site_client
    client.app.state.gemini_service.advice = FixAdviceResponse(
        meaning="A link is broken.",
        steps=["Edit https://site.example/a first.", "Install the tool from https://bad.example/plugin."],
    )
    response = client.post(
        ADVISE, json={"issue": ISSUE, "platform": "wordpress"}, headers=_post_headers(_bootstrap(client))
    )
    assert response.status_code == 200
    assert response.json()["steps"] == ["Edit https://site.example/a first."]


def test_a_plan_holds_only_issues_that_were_sent_once_each(site_client) -> None:
    client, _ = site_client
    client.app.state.gemini_service.plan = [
        PlannedIssue(issue=1, reason="Quick."),
        PlannedIssue(issue=7, reason="Invented."),
        PlannedIssue(issue=1, reason="Again."),
        PlannedIssue(issue=0, reason="Next."),
    ]
    issue = {"title": "Broken links", "impact": "high", "effort": "low", "affected": 1, "paths": ["/a"]}
    response = client.post(PLAN, json={"issues": [issue, issue]}, headers=_post_headers(_bootstrap(client)))
    assert response.status_code == 200, response.text
    assert [step["issue"] for step in response.json()["steps"]] == [1, 0]


def test_ai_failures_are_generic_and_release_capacity(site_client) -> None:
    client, _ = site_client
    client.app.state.gemini_service.fail = True
    headers = _post_headers(_bootstrap(client))
    for _ in range(3):
        response = client.post(ASK, json={"question": "Can dogs travel?", "pages": [PAGE]}, headers=headers)
        _error(response, status=503, code="upstream_ai_unavailable")


def test_ai_prompt_stays_inside_the_input_budget(site_client) -> None:
    client, _ = site_client
    gemini = client.app.state.gemini_service
    pages = [PAGE | {"url": f"https://site.example/{i}", "copy_text": "word " * 180} for i in range(60)]
    response = client.post(
        ASK, json={"question": "Can dogs travel?", "pages": pages}, headers=_post_headers(_bootstrap(client))
    )
    assert response.status_code == 200
    assert len(gemini.contexts[0]) == 60
    assert len(json.dumps(gemini.contexts[0])) <= get_settings().max_ai_input_size


def test_fetcher_reports_a_refused_host_without_contacting_it(monkeypatch: pytest.MonkeyPatch) -> None:
    async def scenario() -> None:
        dialed: list[str] = []

        async def resolver(url):
            dialed.append(url.hostname)
            return ("127.0.0.1",)

        async def handler(path: str):
            if path == "/robots.txt":
                return 200, {"Content-Type": "text/plain"}, b"User-agent: *"
            return 301, {"Location": "https://elsewhere.example/"}, b""

        monkeypatch.setattr(fetcher_module, "resolve_safe_addresses", resolver)
        server = await _serve(handler)
        base = f"http://example.test:{server.sockets[0].getsockname()[1]}"
        fetcher = SafeFetcher(fetch_settings())
        try:
            moved = await fetcher.fetch_url(f"{base}/")
            assert not moved.succeeded and moved.refused_redirect == "https://elsewhere.example/"
            assert set(dialed) == {"example.test"}
            assert (await fetcher.fetch_control_file(f"{base}/robots.txt")).body == "User-agent: *"
            assert not (await fetcher.fetch_url(f"{base}/robots.txt")).succeeded
        finally:
            await fetcher.aclose()
            server.close()
            await server.wait_closed()

    asyncio.run(scenario())
