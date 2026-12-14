from __future__ import annotations

import asyncio
import json
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from backend.app.config import Settings
from backend.app.security.errors import FetchErrorCode
from backend.app.security.fetcher import FetchResult
from backend.app.site.crawler import SiteCrawler
from backend.app.site.models import CrawlFailure, CrawlPage, SiteReport, CrawlStart
from backend.app.site.robots import RobotsPolicy
from backend.app.site.sitemap import parse_sitemap


ORIGIN = "https://site.example"


def document(body: str = "", *, title: str = "A page about one thing", head: str = "") -> str:
    return f'<html lang="en"><head><title>{title}</title>{head}</head><body><h1>{title}</h1>{body}</body></html>'


class Site:
    """An in-memory site. Values are HTML, a status code, or ("redirect", path)."""

    def __init__(self, pages: dict[str, object], *, robots: str | None = None, sitemap: str | None = None) -> None:
        self.pages = pages
        self.control = {"/robots.txt": robots, "/sitemap.xml": sitemap}
        self.requested: list[str] = []
        self.refuse: dict[str, str] = {}
        self.active = 0
        self.peak = 0

    @staticmethod
    def _ok(url: str, final: str, body: str) -> FetchResult:
        size = len(body.encode())
        return FetchResult(
            requested_url=url,
            final_url=final,
            status_code=200,
            content_type="text/html",
            content_length=size,
            bytes_read=size,
            elapsed_time=0.01,
            redirect_chain=(final,) if final != url else (),
            redirect_count=int(final != url),
            body=body,
        )

    async def fetch_url(self, url: str, request_id: str | None = None) -> FetchResult:
        self.requested.append(url)
        self.active += 1
        self.peak = max(self.peak, self.active)
        await asyncio.sleep(0)
        self.active -= 1
        if url in self.refuse:
            return FetchResult(
                requested_url=url, error=FetchErrorCode.UNSAFE_REDIRECT, refused_redirect=self.refuse[url]
            )
        parts = urlsplit(url)
        path = parts.path + (f"?{parts.query}" if parts.query else "")
        page = self.pages.get(path, 404)
        if isinstance(page, tuple):
            target = f"{ORIGIN}{page[1]}"
            return self._ok(url, target, str(self.pages[page[1]]))
        if isinstance(page, FetchErrorCode):
            return FetchResult(requested_url=url, error=page)
        if isinstance(page, int):
            return FetchResult(requested_url=url, final_url=url, status_code=page, error=FetchErrorCode.HTTP_ERROR)
        return self._ok(url, url, str(page))

    async def fetch_control_file(self, url: str, request_id: str | None = None) -> FetchResult:
        text = self.control.get(urlsplit(url).path)
        if text is None:
            return FetchResult(requested_url=url, status_code=404, error=FetchErrorCode.HTTP_ERROR)
        return self._ok(url, url, text)


def crawl(site: Site, url: str = f"{ORIGIN}/", **options: object):
    async def collect():
        crawler = SiteCrawler(site, Settings(), **({"max_pages": 40, "timeout_seconds": 20} | options))
        return [event async for event in crawler.crawl(url)]

    events = asyncio.run(collect())
    pages = {event.page.url.removeprefix(ORIGIN): event.page for event in events if isinstance(event, CrawlPage)}
    return events, pages, events[-1]


def jobs(report: SiteReport) -> dict[str, list[str]]:
    return {job.id: [item.url.removeprefix(ORIGIN) for item in job.items] for job in report.jobs}


def test_robots_uses_the_longest_rule_and_the_named_group() -> None:
    policy = RobotsPolicy(
        "User-agent: *\nDisallow: /private\nAllow: /private/open\nDisallow: /*.pdf$\n\n"
        "User-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\nSitemap: https://site.example/map.xml\n"
    )
    assert not policy.allowed("Googlebot", f"{ORIGIN}/private/a")
    assert policy.allowed("Googlebot", f"{ORIGIN}/private/open/a")
    assert not policy.allowed("Googlebot", f"{ORIGIN}/guide.pdf")
    assert policy.allowed("Googlebot", f"{ORIGIN}/guide.pdf?x=1")
    assert not policy.allowed("CCBot", f"{ORIGIN}/")
    assert policy.allowed("GPTBot", f"{ORIGIN}/robots.txt")
    assert policy.sitemaps == ["https://site.example/map.xml"]
    rule = policy.matching_rule("Googlebot", f"{ORIGIN}/private/a")
    assert rule is not None and rule.line == 2


def test_robots_wildcards_cannot_force_slow_matching() -> None:
    policy = RobotsPolicy("User-agent: *\nDisallow: /" + "*a" * 400 + "b\n")
    assert policy.allowed("Googlebot", f"{ORIGIN}/{'a' * 1_500}") in {True, False}


def test_sitemap_refuses_declarations_and_reads_both_forms() -> None:
    assert parse_sitemap('<!DOCTYPE x [<!ENTITY a "b">]><urlset/>') == ([], [])
    assert parse_sitemap("<urlset><url><loc>https://a.example/</loc></url>") == ([], [])
    namespace = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'
    assert parse_sitemap(f"<urlset {namespace}><url><loc> https://a.example/ </loc></url></urlset>") == (
        ["https://a.example/"],
        [],
    )
    assert parse_sitemap(
        f"<sitemapindex {namespace}><sitemap><loc>https://a.example/1.xml</loc></sitemap></sitemapindex>"
    ) == (
        [],
        ["https://a.example/1.xml"],
    )


def test_crawl_stays_on_the_host_and_reports_how_each_page_was_reached() -> None:
    site = Site(
        {
            "/": document(
                '<a href="/a">A</a><a href="https://other.example/x">Away</a><a href="//cdn.example/y">C</a>'
            ),
            "/a": document(
                '<a href="/a/b#part">B</a><a href="/old">Old</a><a href="mailto:x@y.z">M</a>', title="Page A here"
            ),
            "/a/b": document(title="Page B here"),
            "/old": ("redirect", "/a/b"),
            "/lonely": document(title="Lonely page here"),
            "/hidden": document(title="Never fetched"),
        },
        robots="User-agent: *\nDisallow: /hidden\n",
        sitemap=f"<urlset><url><loc>{ORIGIN}/lonely</loc></url><url><loc>{ORIGIN}/hidden</loc></url>"
        "<url><loc>https://other.example/z</loc></url></urlset>",
    )
    events, pages, report = crawl(site)
    assert isinstance(events[0], CrawlStart) and isinstance(report, SiteReport)
    assert {urlsplit(url).netloc for url in site.requested} == {"site.example"}
    assert f"{ORIGIN}/hidden" not in site.requested
    assert pages["/a/b"].depth == 2 and pages["/a/b"].parent == f"{ORIGIN}/a"
    assert pages["/lonely"].depth is None and pages["/lonely"].discovery == "sitemap"
    assert pages["/hidden"].state == "blocked" and pages["/hidden"].barrier == "robots_txt"
    assert pages["/old"].state == "redirect"
    found = jobs(report)
    assert found["orphans"] == ["/lonely"]
    assert "/hidden" in found["robots_txt"]
    assert "/old" in found["redirect_links"]
    assert report.complete and report.stop_reason == "finished"


def test_broken_links_name_the_pages_that_link_there() -> None:
    _, _, report = crawl(Site({"/": document('<a href="/gone">See the guide</a>')}))
    job = next(job for job in report.jobs if job.id == "broken_links")
    assert job.items[0].url == f"{ORIGIN}/gone"
    assert [(link.url, link.anchor) for link in job.items[0].sources] == [(f"{ORIGIN}/", "See the guide")]


def test_noindex_and_shared_titles_are_one_job_each() -> None:
    links = "".join(f'<a href="/p{index}">{index}</a>' for index in range(4))
    site = Site(
        {"/": document(links)}
        | {f"/p{index}": document(f"<p>Copy number {index}</p>", title="Same title on all") for index in range(3)}
        | {"/p3": document(title="Kept out of results", head='<meta name="robots" content="noindex">')},
        sitemap=f"<urlset><url><loc>{ORIGIN}/p3</loc></url></urlset>",
    )
    _, pages, report = crawl(site)
    found = jobs(report)
    assert found["noindex"] == ["/p3"]
    assert sorted(found["duplicate_title"]) == ["/p0", "/p1", "/p2"]
    assert (report.indexable, report.total) == (4, 5)
    assert "4 of 5" in report.verdict
    # A page the sitemap asks for and the page itself refuses outranks everything else.
    assert report.jobs[0].id == "noindex" and report.jobs[0].impact == "blocking"


def test_link_suggestions_use_unlinked_sentences_only() -> None:
    target = document("<p>Everything about it.</p>", title="Harbour lighthouse tours")
    site = Site(
        {
            "/": document(
                '<p><a href="/tours/harbour-lighthouse-tours">Tours</a></p><p><a href="/story">Story</a></p>',
                title="Welcome to the coast",
            ),
            "/tours/harbour-lighthouse-tours": target,
            "/story": document(
                "<p>On Sunday the harbour lighthouse tours leave at noon.</p><p>We went home after.</p>",
                title="A weekend by the sea",
            ),
        }
    )
    _, _, report = crawl(site)
    assert [(link.source, link.phrase) for link in report.opportunities] == [
        (f"{ORIGIN}/story", "harbour lighthouse tours")
    ]
    link = report.opportunities[0]
    assert link.before + link.phrase + link.after == "On Sunday the harbour lighthouse tours leave at noon."


@pytest.mark.parametrize(
    ("options", "pages", "reason"),
    [
        ({"max_pages": 5}, {f"/p{i}": document(title=f"Number {i} of many") for i in range(20)}, "page_limit"),
        ({"concurrency": 1}, {f"/p{i}": 429 for i in range(20)}, "rate_limited"),
        ({"timeout_seconds": 0}, {f"/p{i}": document() for i in range(20)}, "time_limit"),
    ],
)
def test_crawl_stops_at_its_limits(options, pages, reason, monkeypatch: pytest.MonkeyPatch) -> None:
    if reason == "rate_limited":
        real_sleep = asyncio.sleep
        monkeypatch.setattr("backend.app.site.crawler.asyncio.sleep", lambda _delay: real_sleep(0))
    links = "".join(f'<a href="/p{index}">{index}</a>' for index in range(20))
    site = Site({"/": document(links), **pages})
    _, seen, report = crawl(site, **options)
    assert report.stop_reason == reason
    assert not report.complete and report.not_visited > 0
    assert len(seen) <= options.get("max_pages", 8)


def test_concurrency_is_bounded() -> None:
    links = "".join(f'<a href="/p{index}">{index}</a>' for index in range(20))
    site = Site({"/": document(links)} | {f"/p{i}": document(title=f"Number {i} of many") for i in range(20)})
    crawl(site, concurrency=3)
    assert site.peak == 3


def test_only_a_www_move_is_followed_and_other_hosts_are_offered() -> None:
    site = Site({"/": document()})
    site.refuse["https://www.site.example/"] = f"{ORIGIN}/"
    events, _, report = crawl(site, "https://www.site.example/")
    assert events[0].moved_from == "https://www.site.example/"
    assert isinstance(report, SiteReport)

    site = Site({"/": document()})
    site.refuse[f"{ORIGIN}/"] = "https://elsewhere.example/"
    events, _, failure = crawl(site)
    assert isinstance(failure, CrawlFailure) and len(events) == 1
    assert failure.suggested_url == "https://elsewhere.example/"
    assert site.requested == [f"{ORIGIN}/"]


def test_start_failures_explain_themselves() -> None:
    _, _, failure = crawl(Site({"/": FetchErrorCode.DNS_RESOLUTION_FAILED}))
    assert failure.suggested_url == "https://www.site.example/"
    _, _, failure = crawl(Site({"/": FetchErrorCode.BLOCKED_DESTINATION}))
    assert (failure.code, failure.suggested_url) == ("destination_blocked", None)
    _, _, failure = crawl(Site({"/": 403}))
    assert "403" in failure.message


@pytest.mark.parametrize(
    ("body", "shell"),
    [
        ("<p>This short page says one useful thing in a dozen or so plain words.</p>", False),
        ("<p>Loading the app, please wait while everything that you need is fetched.</p><div id=root></div>", True),
        ("", True),
    ],
)
def test_a_short_page_is_not_mistaken_for_an_empty_app(body, shell) -> None:
    site = Site({"/": f"<html><head><title>Short</title></head><body>{body}<script src=/s.js></script></body></html>"})
    assert crawl(site)[1]["/"].needs_javascript is shell


def test_the_website_builder_is_read_from_the_markup() -> None:
    head = '<link rel="stylesheet" href="/wp-content/themes/plain/style.css">'
    assert crawl(Site({"/": document(head=head)}))[2].platform == "wordpress"
    assert crawl(Site({"/": document("<p>We wrote about wordpress and shopify.</p>")}))[2].platform is None


def test_recorded_example_matches_the_current_engine() -> None:
    from tools.build_example_site import build

    recorded = json.loads((Path(__file__).parents[1] / "web/public/fixtures/saltmarsh.json").read_text("utf-8"))
    assert recorded == json.loads(json.dumps(asyncio.run(build()))), "Run: python -m tools.build_example_site"
