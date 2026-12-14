"""Turn one fetched document into a page record plus private text for comparison."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import cast
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit

from ..config import Settings
from ..security.errors import FetchError
from ..security.fetcher import FetchResult
from ..security.url_policy import validate_url
from ..seo.engine import SEOHTMLParser, analyze_html
from ..seo.models import CheckStatus, FetchMetadata, SEOAnalysis, SEOCheck
from .models import Discovery, IndexBarrier, PageCheck, PageLink, PageRecord, Platform, SocialPreview
from .wording import issue_id, page_wording, site_impact


_CHROME = frozenset({"nav", "header", "footer", "aside"})
_BLOCKS = frozenset({"p", "li", "td", "dd", "blockquote", "figcaption"})
_SILENT = frozenset({"script", "style", "noscript", "head", "title", "textarea", "button", "select"})
_HEADINGS = frozenset({"h1", "h2", "h3", "h4", "h5", "h6"})
_NOT_COPY = _CHROME | _SILENT | _HEADINGS
_TRACKING = re.compile(r"^(?:utm_.+|gclid|fbclid|msclkid|mc_cid|mc_eid|yclid|igshid)$", re.IGNORECASE)
_NOT_A_PAGE = re.compile(
    r"\.(?:jpe?g|png|gif|webp|avif|svg|ico|pdf|zip|gz|rar|7z|mp[34]|mov|webm|wav|css|js|mjs|json|xml|rss|atom|txt|csv|"
    r"docx?|xlsx?|pptx?|woff2?|ttf|otf|eot|dmg|exe|apk|ics)$",
    re.IGNORECASE,
)
_PLATFORM_MARKS: tuple[tuple[Platform, re.Pattern[str]], ...] = tuple(
    (cast(Platform, name), re.compile(mark, re.IGNORECASE))
    for name, mark in (
        ("wordpress", r"""content=["']WordPress|(?:src|href)=["'][^"']*/wp-(?:content|includes)/"""),
        ("shopify", r"""Shopify\.theme|(?:src|href)=["'](?:https?:)?//cdn\.shopify\.com/"""),
        ("wix", r"""content=["']Wix\.com|(?:src|href)=["'](?:https?:)?//static\.parastorage\.com/"""),
        (
            "squarespace",
            r"""content=["']Squarespace|(?:src|href)=["'](?:https?:)?//(?:static1|assets)\.squarespace\.com/""",
        ),
        ("webflow", r"""content=["']Webflow|data-wf-site="""),
        ("ghost", r"""content=["']Ghost [\d.]"""),
        ("drupal", r"""content=["']Drupal|data-drupal-"""),
        ("nextjs", r"""id=["']__NEXT_DATA__|src=["'][^"']*/_next/static/"""),
    )
)
MAX_LINKS = 200
MAX_BLOCKS = 400


@dataclass
class TextBlock:
    """Visible copy, and the same copy with linked characters masked out."""

    text: str
    unlinked: str


@dataclass
class ParsedPage:
    record: PageRecord
    blocks: list[TextBlock] = field(default_factory=list)


class _SitePageParser(SEOHTMLParser):
    """Adds link placement and body copy to the engine's own parser."""

    def __init__(self) -> None:
        super().__init__()
        self.chrome_anchors: set[int] = set()
        self.blocks: list[TextBlock] = []
        self.script_sources = 0
        self._parts: list[tuple[str, bool]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        previous = self._anchor
        super().handle_starttag(tag, attrs)
        if self._template_depth:
            return
        if tag in _BLOCKS:
            self._flush()
        if tag == "script" and any(name == "src" and value for name, value in attrs):
            self.script_sources += 1
        if tag == "a" and self._anchor is not None and self._anchor is not previous:
            if not _CHROME.isdisjoint(self._stack):
                self.chrome_anchors.add(id(self._anchor))

    def handle_endtag(self, tag: str) -> None:
        if tag in _BLOCKS:
            self._flush()
        super().handle_endtag(tag)

    def handle_data(self, data: str) -> None:
        super().handle_data(data)
        if self._template_depth or len(self.blocks) >= MAX_BLOCKS:
            return
        if _BLOCKS.isdisjoint(self._stack) or not _NOT_COPY.isdisjoint(self._stack):
            return
        self._parts.append((self.decode_text(data), "a" in self._stack))

    def close(self) -> None:
        super().close()
        self._flush()

    def _flush(self) -> None:
        if not self._parts:
            return
        visible: list[str] = []
        unlinked: list[str] = []
        for raw, linked in self._parts:
            text = re.sub(r"\s+", " ", raw)
            visible.append(text)
            unlinked.append("\x00" * len(text) if linked else text)
        self._parts = []
        text = "".join(visible)
        if text.strip():
            self.blocks.append(TextBlock(text[:4_000], "".join(unlinked)[:4_000]))


def page_address(raw: str, base: str, settings: Settings) -> str | None:
    """Resolve a link to a crawlable page address, or None when it is not one."""

    try:
        validated = validate_url(urljoin(base, raw.strip()), settings)
    except (FetchError, ValueError):
        return None
    parts = urlsplit(validated.url)
    if _NOT_A_PAGE.search(parts.path):
        return None
    if not parts.query:
        return validated.url
    query = [
        (name, value) for name, value in parse_qsl(parts.query, keep_blank_values=True) if not _TRACKING.match(name)
    ]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), ""))


def _clean(value: str, limit: int) -> str:
    return re.sub(r"\s+", " ", value).strip()[:limit]


def _collect_links(
    parser: _SitePageParser, final_url: str, base: str, settings: Settings
) -> tuple[list[PageLink], int]:
    host = urlsplit(final_url).hostname
    links: dict[str, PageLink] = {}
    external: set[str] = set()
    for anchor in parser.anchors:
        href = anchor.attrs.get("href", "").strip()
        if not href or href.startswith("#"):
            continue
        target = page_address(href, base, settings)
        if target is None:
            continue
        if urlsplit(target).hostname != host:
            external.add(target)
            continue
        navigation = id(anchor) in parser.chrome_anchors
        text = _clean(" ".join(anchor.text), 120)
        known = links.get(target)
        if known is None:
            if len(links) < MAX_LINKS:
                links[target] = PageLink(url=target, anchor=text, navigation=navigation)
        elif known.navigation and not navigation:
            # An in-copy link says more about its target than a repeated menu entry.
            links[target] = PageLink(url=target, anchor=text or known.anchor, navigation=False)
    return list(links.values()), len(external)


def _absolute(value: str | None, base: str) -> str | None:
    if not value:
        return None
    try:
        resolved = urljoin(base, value)
        valid = urlsplit(resolved).scheme in {"http", "https"}
    except ValueError:
        return None
    return resolved if valid and len(resolved) <= 2_048 else None


# The empty element a browser app fills in. A short page without one is just a short page.
_APP_SHELL = re.compile(
    r"""<div[^>]*\bid=["']?(?:root|app|__next|__nuxt|___gatsby|svelte)["']?[^>]*>\s*</div>|<app-root[^>]*>\s*</app-root>""",
    re.IGNORECASE,
)


def _count(number: int, one: str, many: str) -> str:
    return f"{number:,} {one if number == 1 else many}"


def _observation(check: SEOCheck, analysis: SEOAnalysis) -> str:
    """What was seen on the page, in words. Anything unlisted keeps the engine's own evidence."""

    metadata, headings, images = analysis.metadata, analysis.headings, analysis.images
    match check.id:
        case "title" | "meta_description":
            text = metadata.title if check.id == "title" else metadata.description
            return f"It’s {_count(len(text), 'character', 'characters')} long." if text else "There isn’t one."
        case "visible_text":
            return f"About {_count(analysis.lexical_signals.visible_word_count, 'word', 'words')} of text."
        case "h1_structure":
            seen = _count(len(headings.h1), "main heading", "main headings") if headings.h1 else "No main heading"
            empty = headings.empty_heading_count
            extra = f", and {_count(empty, 'empty heading', 'empty headings')}" if empty else ""
            return f"{seen} found{extra}."
        case "image_alt":
            return f"{images.missing_alt} of {_count(images.total, 'image has', 'images have')} no alt text."
        case "anchor_text":
            return f"{_count(analysis.links.empty_anchors, 'link has', 'links have')} no readable text."
        case "open_graph" | "twitter_metadata":
            found = re.search(r"(\d)/4", check.evidence.observed)
            return f"{found[1]} of the 4 sharing details are set." if found else check.evidence.observed
    if check.id == "canonical" and not metadata.canonical:
        return "The page doesn’t say which address it prefers."
    return check.evidence.observed


def _platform(html: str) -> Platform | None:
    """Name the system that built the page, from marks those systems leave in their markup."""

    return next((name for name, mark in _PLATFORM_MARKS if mark.search(html, 0, 300_000)), None)


def build_page(
    result: FetchResult,
    *,
    discovery: Discovery,
    parent: str | None,
    depth: int | None,
    settings: Settings,
) -> ParsedPage:
    """Analyze a successful fetch. CPU bound, so callers run it in a thread."""

    final_url = result.final_url or result.requested_url
    html = result.body or ""
    parser = _SitePageParser()
    parser.feed(html)
    parser.close()
    analysis = analyze_html(
        html,
        final_url,
        FetchMetadata(
            requested_url=result.requested_url,
            final_url=final_url,
            status_code=result.status_code or 0,
            content_type=result.content_type or "",
            content_length=result.content_length,
            bytes_read=result.bytes_read,
            # Redirects are reported across the site, against the links that cause them.
            redirect_count=0,
            elapsed_time=min(result.elapsed_time, 120),
            x_robots_tag=result.x_robots_tag[:2_000] if result.x_robots_tag else None,
        ),
        parser=parser,
        robots_headers=result.robots_headers,
        link_headers=result.link_headers,
        document_encoding=result.document_encoding,
    )
    base = urljoin(final_url, parser.canonical_base) if parser.canonical_base else final_url
    links, external = _collect_links(parser, final_url, base, settings)

    metadata = analysis.metadata
    barrier: IndexBarrier | None = None
    barrier_detail: str | None = None
    canonical = metadata.canonical_resolved
    if canonical:
        try:
            canonical = validate_url(canonical, settings).url
        except FetchError:
            canonical = None
    if "noindex" in metadata.robots_directives:
        robots = next(check for check in analysis.checks if check.id == "robots_directives")
        barrier, barrier_detail = "noindex", robots.evidence.observed[:600]
    elif canonical and canonical != final_url:
        barrier, barrier_detail = "canonical_elsewhere", f"Canonical URL: {canonical}"[:600]

    words = analysis.lexical_signals.visible_word_count
    social = analysis.social_metadata
    record = PageRecord(
        url=final_url,
        state="ok",
        discovery=discovery,
        parent=parent,
        depth=depth,
        status_code=result.status_code,
        barrier=barrier,
        barrier_detail=barrier_detail,
        title=metadata.title[:500],
        description=metadata.description[:2_000],
        h1=[_clean(value, 500) for value in analysis.headings.h1[:5]],
        h2=[_clean(value, 500) for value in analysis.headings.h2[:12]],
        word_count=words,
        language=metadata.language,
        canonical=canonical,
        robots_directives=metadata.robots_directives,
        structured_types=analysis.structured_data.types,
        social=SocialPreview(
            title=(social.og_title or "")[:600] or None,
            description=social.og_description or None,
            image=_absolute(social.og_image, base),
        ),
        images=analysis.images.total,
        images_missing_alt=analysis.images.missing_alt,
        missing_alt_sources=[
            _clean(image.get("src") or image.get("data-src") or "(no src attribute)", 300)
            for image in parser.images
            if "alt" not in image
        ][:5],
        bytes_read=result.bytes_read,
        elapsed_ms=round(result.elapsed_time * 1_000),
        page_score=analysis.deterministic_score.overall_score,
        checks_passed=sum(check.status == CheckStatus.PASS for check in analysis.checks),
        checks=[
            PageCheck(
                id=check.id,
                issue=issue_id(check.id, check.finding_title or check.title),
                title=wording.title,
                reason=wording.why,
                evidence=_observation(check, analysis),
                recommendation=wording.fix,
                verify=wording.verify,
                impact=site_impact(check.finding_title or check.title, check.impact),
                effort=check.effort,
                snippet=check.fix_snippet,
            )
            for check in analysis.checks
            if check.is_actionable and check.impact and check.effort
            for wording in (
                page_wording(check.finding_title or check.title, check.finding_reason or "", check.recommendation),
            )
        ],
        links=links,
        external_links=external,
        excerpt=_clean(" ".join(block.text for block in parser.blocks[:60]), 1_500),
        needs_javascript=parser.script_sources > 0 and (words < 10 or (words < 30 and bool(_APP_SHELL.search(html)))),
        platform=_platform(html),
    )
    return ParsedPage(record, parser.blocks)
