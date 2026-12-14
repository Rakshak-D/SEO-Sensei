"""Typed contracts for a crawl stream and its cross-page analysis."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated

from ..seo.rules import Effort, Impact


Url = Annotated[str, StringConstraints(min_length=1, max_length=2_048)]
Short = Annotated[str, StringConstraints(max_length=200)]
Medium = Annotated[str, StringConstraints(max_length=600)]
Long = Annotated[str, StringConstraints(max_length=2_000)]
Heading = Annotated[str, StringConstraints(max_length=500)]


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


PageState = Literal["ok", "redirect", "error", "blocked"]
IndexBarrier = Literal["noindex", "canonical_elsewhere", "robots_txt", "http_error", "unreachable", "redirect"]
Discovery = Literal["start", "link", "sitemap"]
StopReason = Literal["finished", "page_limit", "time_limit", "rate_limited"]
CrawlScope = Literal["site", "page"]
Platform = Literal["wordpress", "shopify", "wix", "squarespace", "webflow", "ghost", "drupal", "nextjs"]


class PageLink(_Model):
    url: Url
    anchor: Annotated[str, StringConstraints(max_length=120)] = ""
    navigation: bool = False


class PageCheck(_Model):
    """One actionable finding from the single-page engine."""

    id: Annotated[str, StringConstraints(max_length=80)]
    issue: Annotated[str, StringConstraints(max_length=160)]
    title: Heading
    reason: Long
    evidence: Long
    recommendation: Long
    verify: Long
    impact: Impact
    effort: Effort
    snippet: Long | None = None


class SocialPreview(_Model):
    title: Medium | None = None
    description: Long | None = None
    image: Url | None = None


class PageRecord(_Model):
    """Everything the workspace needs to explain one crawled address."""

    url: Url
    state: PageState
    discovery: Discovery
    parent: Url | None = None
    depth: int | None = Field(default=None, ge=0)
    status_code: int | None = None
    barrier: IndexBarrier | None = None
    barrier_detail: Medium | None = None
    redirect_to: Url | None = None
    in_sitemap: bool = False

    title: Heading = ""
    description: Long = ""
    h1: list[Heading] = Field(default_factory=list, max_length=5)
    h2: list[Heading] = Field(default_factory=list, max_length=12)
    word_count: int = Field(default=0, ge=0)
    language: Annotated[str, StringConstraints(max_length=32)] | None = None
    canonical: Url | None = None
    robots_directives: list[Annotated[str, StringConstraints(max_length=64)]] = Field(
        default_factory=list, max_length=30
    )
    structured_types: list[Annotated[str, StringConstraints(max_length=100)]] = Field(
        default_factory=list, max_length=30
    )
    social: SocialPreview = Field(default_factory=SocialPreview)
    images: int = Field(default=0, ge=0)
    images_missing_alt: int = Field(default=0, ge=0)
    missing_alt_sources: list[Annotated[str, StringConstraints(max_length=300)]] = Field(
        default_factory=list, max_length=5
    )
    bytes_read: int = Field(default=0, ge=0)
    elapsed_ms: int = Field(default=0, ge=0)
    page_score: int | None = Field(default=None, ge=0, le=100)
    checks_passed: int = Field(default=0, ge=0)
    checks: list[PageCheck] = Field(default_factory=list, max_length=40)
    links: list[PageLink] = Field(default_factory=list, max_length=200)
    external_links: int = Field(default=0, ge=0)
    excerpt: Annotated[str, StringConstraints(max_length=1_600)] = ""
    needs_javascript: bool = False
    platform: Platform | None = None


class JobItem(_Model):
    url: Url
    detail: Medium = ""
    target: Url | None = None
    sources: list[PageLink] = Field(default_factory=list, max_length=10)
    source_total: int = Field(default=0, ge=0)


class TemplatePattern(_Model):
    section: Short
    affected: int = Field(ge=1)
    total: int = Field(ge=1)


class Job(_Model):
    """One cause with every address it affects."""

    id: Annotated[str, StringConstraints(min_length=1, max_length=120)]
    title: Medium
    reason: Long
    fix: Long
    verify: Long
    impact: Impact
    effort: Effort
    snippet: Annotated[str, StringConstraints(max_length=4_000)] | None = None
    template: TemplatePattern | None = None
    draft: Literal["title", "description"] | None = None
    affected: int = Field(ge=1)
    items: list[JobItem] = Field(max_length=200)


class LinkOpportunity(_Model):
    source: Url
    target: Url
    phrase: Short
    before: Medium
    after: Medium
    target_inlinks: int = Field(ge=0)


class AgentAccess(_Model):
    agent: Short
    purpose: Short
    allowed: int = Field(ge=0)
    total: int = Field(ge=0)
    rule: Medium | None = None


class PagePosition(_Model):
    """Measurements that only exist once the whole graph is known."""

    url: Url
    depth: int | None = Field(default=None, ge=0)
    inlinks: int = Field(ge=0)
    link_share: float = Field(ge=0, le=100)


class SitemapFacts(_Model):
    found: bool
    locations: list[Url] = Field(default_factory=list, max_length=20)
    listed: int = Field(default=0, ge=0)


class CrawlStart(_Model):
    type: Literal["start"] = "start"
    start_url: Url
    host: Short
    max_pages: int = Field(ge=1)
    scope: CrawlScope = "site"
    robots_found: bool
    robots_blocks_start: bool = False
    sitemap: SitemapFacts
    moved_from: Url | None = None


class CrawlPage(_Model):
    type: Literal["page"] = "page"
    page: PageRecord
    queued: int = Field(ge=0)


class SiteReport(_Model):
    type: Literal["report"] = "report"
    complete: bool
    stop_reason: StopReason
    not_visited: int = Field(ge=0)
    indexable: int = Field(ge=0)
    total: int = Field(ge=0)
    verdict: Medium
    scoring_version: Short
    positions: list[PagePosition]
    jobs: list[Job]
    opportunities: list[LinkOpportunity] = Field(max_length=60)
    agents: list[AgentAccess]
    platform: Platform | None = None


class CrawlFailure(_Model):
    type: Literal["failure"] = "failure"
    code: Short
    message: Medium
    suggested_url: Url | None = None


CrawlEvent = CrawlStart | CrawlPage | SiteReport | CrawlFailure
