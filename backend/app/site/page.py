"""Turn one fetched document into a page record plus private text for comparison."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit

from ..config import Settings
from ..security.errors import FetchError
from ..security.fetcher import FetchResult
from ..security.url_policy import validate_url
from ..seo.engine import SEOHTMLParser, analyze_html
from ..seo.models import CheckStatus, FetchMetadata
from .models import Discovery, IndexBarrier, PageCheck, PageLink, PageRecord, SocialPreview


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
                title=check.finding_title or check.title,
                reason=check.finding_reason or "",
                evidence=check.evidence.observed,
                recommendation=check.recommendation,
                impact=check.impact,
                effort=check.effort,
                snippet=check.fix_snippet,
            )
            for check in analysis.checks
            if check.is_actionable and check.impact and check.effort
        ],
        links=links,
        external_links=external,
        excerpt=_clean(" ".join(block.text for block in parser.blocks[:60]), 1_500),
        needs_javascript=words < 30 and parser.script_sources > 0,
    )
    return ParsedPage(record, parser.blocks)
