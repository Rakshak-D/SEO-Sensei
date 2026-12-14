"""Pure deterministic SEO parser and scoring engine.

No network calls, provider calls, current time, randomness, or ranking APIs are
used here. Given the same HTML, final URL, and fetch metadata, the output is
identical.
"""

from __future__ import annotations

import json
import re
from collections import Counter
from collections.abc import Iterator
from heapq import nsmallest
from urllib.parse import urljoin, urlsplit

from ..document_encoding import DocumentEncoding, supported_encoding
from ..html_source import HTMLSourceParser
from .canonical import inspect_canonicals
from .findings import resolve_findings
from .models import (
    CategoryScore,
    CheckStatus,
    Evidence,
    FetchMetadata,
    HeadingSummary,
    HreflangInfo,
    HreflangLink,
    ImageStatistics,
    LexicalSignals,
    LinkStatistics,
    MAX_FREQUENT_TERM_LENGTH,
    PageMetadata,
    SEOAnalysis,
    SEOCategory,
    SEOCheck,
    SEOScore,
    SocialMetadata,
    StructuredDataInfo,
    TermFrequency,
)
from .rules import (
    CATEGORY_WEIGHTS,
    DESCRIPTION_LONG,
    DESCRIPTION_SHORT,
    SCORING_VERSION,
    TITLE_LONG,
    TITLE_SHORT,
    VISIBLE_WORD_PASS,
    VISIBLE_WORD_WARNING,
)


STOP_WORDS = frozenset("a an and are as at be by for from in is it of on or that the this to with your".split())
LEXICAL_TOKEN_RE = re.compile(r"[\w'-]+")
MIXED_CONTENT_RE = re.compile(r"(?:src|href|action)\s*=\s*['\"]http://", re.IGNORECASE)
_HEAD_ELEMENTS = frozenset({"html", "head", "base", "link", "meta", "title", "style", "script", "noscript"})
_CANONICAL_QUALIFIERS = frozenset({"hreflang", "lang", "media", "type"})
HEADING_LEVELS = {f"h{level}": level for level in range(1, 7)}
HREFLANG_RE = re.compile(r"^(?:[a-z]{2,3}(?:-[A-Z]{2}|-[0-9]{3})?|x-default)$")


class _Link:
    def __init__(self, attrs: dict[str, str]) -> None:
        self.attrs = attrs
        self.text: list[str] = []
        # What a screen reader announces when the link shows no text of its own.
        self.label = attrs.get("aria-label", "").strip() or attrs.get("title", "").strip()


class SEOHTMLParser(HTMLSourceParser):
    """Small bounded parser using only the standard library."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title_parts: list[str] = []
        self.title_count = 0
        self.meta: list[dict[str, str]] = []
        self.links: list[dict[str, str]] = []
        self.canonical_links: list[tuple[str, bool]] = []
        self.canonical_base: str | None = None
        self._head_finished = False
        self.anchors: list[_Link] = []
        self.images: list[dict[str, str]] = []
        self.headings: dict[str, list[str]] = {"h1": [], "h2": [], "h3": []}
        self.empty_heading_count = 0
        self.hierarchy_jumps: list[str] = []
        self._previous_heading_level = 0
        self.html_lang: str | None = None
        self.charset: str | None = None
        self.viewport: str | None = None
        self.visible_parts: list[str] = []
        self._stack: list[str] = []
        self._template_depth = 0
        self._in_title = False
        self._heading: tuple[str, list[str]] | None = None
        self._anchor: _Link | None = None
        self._script_type: str | None = None
        self._script_parts: list[str] = []
        self.json_ld: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        if tag == "template":
            self._template_depth += 1
            return
        # Canonical links in a template remain available as excluded evidence.
        if self._template_depth and tag != "link":
            return
        attr_map = {key.lower(): (value or "") for key, value in attrs}
        if tag == "link" and "canonical" in attr_map.get("rel", "").lower().split():
            usable = (
                not self._template_depth
                and not self._head_finished
                and "noscript" not in self._stack
                and _CANONICAL_QUALIFIERS.isdisjoint(attr_map)
            )
            self.canonical_links.append((attr_map.get("href", "").strip(), usable))
        if self._template_depth:
            return
        self._stack.append(tag)
        if tag == "html" and attr_map.get("lang"):
            self.html_lang = attr_map["lang"].strip()
        if tag == "title":
            self.title_count += 1
            self._in_title = True
        if tag == "meta":
            self.meta.append(attr_map)
            if self.charset is None and "charset" in attr_map and supported_encoding(attr_map["charset"]):
                self.charset = attr_map["charset"].strip()
            if attr_map.get("name", "").lower() == "viewport":
                self.viewport = attr_map.get("content", "").strip()
        if not self._head_finished and tag not in _HEAD_ELEMENTS and "noscript" not in self._stack:
            self._head_finished = True
        if tag == "base" and "href" in attr_map and self.canonical_base is None and not self._head_finished:
            if "noscript" not in self._stack:
                self.canonical_base = attr_map["href"].strip()
        if tag == "link":
            self.links.append(attr_map)
        if tag == "img":
            self.images.append(attr_map)
        level = HEADING_LEVELS.get(tag)
        if level is not None:
            previous = self._previous_heading_level
            if previous and level > previous + 1 and len(self.hierarchy_jumps) < 20:
                jump = f"h{previous} to h{level}"
                if jump not in self.hierarchy_jumps:
                    self.hierarchy_jumps.append(jump)
            self._previous_heading_level = level
        if tag in self.headings:
            self._heading = (tag, [])
        if tag == "a":
            self._anchor = _Link(attr_map)
        elif self._anchor is not None and not self._anchor.label:
            self._anchor.label = (attr_map.get("alt" if tag == "img" else "aria-label") or "").strip()
        if tag == "script":
            self._script_type = attr_map.get("type", "").lower().split(";", 1)[0].strip()
            self._script_parts = []

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if self._template_depth:
            if tag == "template":
                self._template_depth -= 1
            return
        if tag == "head":
            self._head_finished = True
        if tag == "title":
            self._in_title = False
        if tag in self.headings and self._heading and self._heading[0] == tag:
            value = " ".join(self._heading[1]).strip()
            self.headings[tag].append(value)
            if not value:
                self.empty_heading_count += 1
            self._heading = None
        if tag == "a" and self._anchor is not None:
            self._anchor.text = [part.strip() for part in self._anchor.text if part.strip()]
            self.anchors.append(self._anchor)
            self._anchor = None
        if tag == "script":
            if self._script_type == "application/ld+json":
                self.json_ld.append("".join(self._script_parts))
            self._script_type = None
            self._script_parts = []
        if self._stack:
            for index in range(len(self._stack) - 1, -1, -1):
                if self._stack[index] == tag:
                    del self._stack[index:]
                    break

    def handle_data(self, data: str) -> None:
        if self._template_depth:
            return
        data = self.decode_text(data)
        if self._in_title:
            self.title_parts.append(data)
        if self._heading is not None:
            self._heading[1].append(data)
        if self._anchor is not None:
            self._anchor.text.append(data)
        if self._script_type == "application/ld+json":
            self._script_parts.append(data)
        ignored = {"script", "style", "noscript", "head", "title"}
        if not any(tag in ignored for tag in self._stack):
            if data.strip():
                self._head_finished = True
            self.visible_parts.append(data)


def _text(parts: list[str]) -> str:
    return re.sub(r"\s+", " ", " ".join(parts)).strip()


def _lexical_signals(parts: list[str]) -> LexicalSignals:
    # Parsers separate visible text chunks with whitespace. The token pattern
    # stops at whitespace, so there is no need to collapse or join the chunks.
    raw_counts: Counter[str] = Counter()
    for part in parts:
        raw_counts.update(LEXICAL_TOKEN_RE.findall(part))

    word_count = 0
    terms: Counter[str] = Counter()
    for token, count in raw_counts.items():
        # A token with a word character contributes one word. Hyphens and
        # apostrophes alone retain their frequency but contribute no words.
        if token.strip("'-"):
            word_count += count
        term = token.lower()
        if 3 < len(term) <= MAX_FREQUENT_TERM_LENGTH and term not in STOP_WORDS:
            terms[term] += count

    return LexicalSignals(
        visible_word_count=word_count,
        frequent_terms=[
            TermFrequency(term=term, count=count)
            for term, count in nsmallest(10, terms.items(), key=lambda item: (-item[1], item[0]))
        ],
    )


def _count_phrase(count: int, singular: str, plural: str) -> str:
    return f"{count} {singular if count == 1 else plural}"


def _meta_value(meta: list[dict[str, str]], name: str) -> str | None:
    for item in meta:
        if item.get("name", "").lower() == name or item.get("property", "").lower() == name:
            return item.get("content", "").strip()
    return None


def _hreflang_info(parser: SEOHTMLParser, final_url: str) -> HreflangInfo:
    links: list[HreflangLink] = []
    malformed = 0
    for link in parser.links:
        rel = {token.lower() for token in link.get("rel", "").split()}
        language_region = link.get("hreflang", "").strip()
        if "alternate" not in rel or not language_region:
            continue
        href = link.get("href", "").strip()
        try:
            resolved = urljoin(final_url, href)
            parsed = urlsplit(resolved)
            valid_href = parsed.scheme in {"http", "https"} and bool(parsed.hostname)
        except ValueError:
            valid_href = False
        if not HREFLANG_RE.fullmatch(language_region) or not href or not valid_href:
            malformed += 1
            continue
        links.append(HreflangLink(language_region=language_region, href=resolved[:2_048]))
    return HreflangInfo(links=links[:50], malformed_count=malformed)


_ROBOTS_FLAGS = frozenset(
    "all index follow none noindex nofollow noarchive nosnippet noimageindex notranslate indexifembedded nositelinkssearchbox".split()
)
_ROBOTS_ARGUMENTS = frozenset({"max-snippet", "max-image-preview", "max-video-preview", "unavailable_after"})
_ROBOTS_PREFIX = re.compile(r"^([a-z][a-z0-9_-]{0,63}):\s*(.*)$", re.DOTALL)


def _robots_directives(parser: SEOHTMLParser, headers: tuple[str, ...]) -> tuple[list[str], str, bool]:
    sources: dict[tuple[str, str], dict[str, None]] = {}
    effective: dict[str, None] = {}

    def observe(value: str, source: str, scope: str) -> None:
        for part in value.lower().split(","):
            fragment = part.strip()
            prefix = _ROBOTS_PREFIX.fullmatch(fragment)
            if prefix is not None:
                name, argument = prefix.groups()
                if name in _ROBOTS_ARGUMENTS:
                    if argument:
                        sources.setdefault((source, scope), {})[name] = None
                        if scope in {"robots", "googlebot"}:
                            effective[name] = None
                    continue
                if source != "X-Robots-Tag" or name in _ROBOTS_FLAGS:
                    continue
                scope, fragment = name, argument
            flags = fragment.split()
            if not flags or not all(flag in _ROBOTS_FLAGS for flag in flags):
                continue
            observed = sources.setdefault((source, scope), {})
            for flag in flags:
                observed[flag] = None
                if scope in {"robots", "googlebot"}:
                    if flag == "none":
                        effective.update(dict.fromkeys(("noindex", "nofollow")))
                    else:
                        effective[flag] = None

    for meta in parser.meta:
        scope = meta.get("name", "").strip().lower()
        if scope in {"robots", "googlebot", "googlebot-news"}:
            observe(meta.get("content", ""), "HTML meta", scope)
    for header in headers:
        observe(header, "X-Robots-Tag", "robots")

    evidence = " | ".join(
        f"{source} ({'all crawlers' if scope == 'robots' else scope}): {', '.join(directives)}"
        for (source, scope), directives in sources.items()
    )
    scoped_block = any(
        scope not in {"robots", "googlebot"} and ("noindex" in directives or "none" in directives)
        for (_, scope), directives in sources.items()
    )
    return list(effective), evidence, scoped_block


def _json_ld_info(blocks: list[str]) -> StructuredDataInfo:
    valid = 0
    malformed = 0
    types: dict[str, None] = {}

    def reject_constant(token: str) -> None:
        raise ValueError(f"{token} is not a JSON constant")

    def collect(value: dict | list) -> None:
        exhausted = object()
        pending: list[Iterator[object]] = [iter([value])]
        while pending and len(types) < 30:
            item = next(pending[-1], exhausted)
            if item is exhausted:
                pending.pop()
            elif isinstance(item, dict):
                item_type = item.get("@type")
                values = item_type if isinstance(item_type, list) else [item_type]
                for candidate in values:
                    if isinstance(candidate, str) and candidate.strip():
                        types[candidate.strip()[:100]] = None
                        if len(types) == 30:
                            return
                pending.append(iter(item.values()))
            elif isinstance(item, list):
                pending.append(iter(item))

    for block in blocks:
        try:
            value = json.loads(block.strip(), parse_constant=reject_constant)
        except (ValueError, RecursionError):
            malformed += 1
            continue
        if not isinstance(value, (list, dict)):
            malformed += 1
            continue
        collect(value)
        valid += 1
    return StructuredDataInfo(
        block_count=len(blocks), valid_blocks=valid, malformed_blocks=malformed, types=list(types)
    )


def _check(
    check_id: str,
    category: SEOCategory,
    title: str,
    status: CheckStatus,
    points: float,
    max_points: float,
    observed: str,
    recommendation: str,
    value: str | int | float | bool | None = None,
) -> SEOCheck:
    return SEOCheck(
        id=check_id,
        category=category,
        title=title,
        status=status,
        points=points,
        max_points=max_points,
        evidence=Evidence(observed=observed, value=value),
        recommendation=recommendation,
    )


def _score(checks: list[SEOCheck]) -> SEOScore:
    categories: list[CategoryScore] = []
    weighted_total = 0.0
    for category in SEOCategory:
        weight = CATEGORY_WEIGHTS[category.value]
        category_checks = [check for check in checks if check.category == category]
        raw_max = sum(check.max_points for check in category_checks)
        raw_points = sum(check.points for check in category_checks)
        ratio = raw_points / raw_max if raw_max else 1.0
        weighted = round(weight * ratio, 2)
        weighted_total += weighted
        categories.append(
            CategoryScore(
                category=category,
                weight=weight,
                points_earned=weighted,
                max_points=weight,
                raw_points=round(raw_points, 2),
                raw_max_points=round(raw_max, 2),
                check_ids=[check.id for check in category_checks],
            )
        )
    overall = max(0, min(100, round(weighted_total)))
    return SEOScore(
        version=SCORING_VERSION,
        overall_score=overall,
        points_earned=round(weighted_total, 2),
        categories=categories,
    )


def analyze_html(
    html: str,
    final_url: str,
    fetch: FetchMetadata,
    *,
    parser: SEOHTMLParser | None = None,
    robots_headers: tuple[str, ...] = (),
    link_headers: tuple[str, ...] = (),
    document_encoding: DocumentEncoding | None = None,
) -> SEOAnalysis:
    """Analyze bounded HTML without performing any network or AI operation.

    A caller that already parsed this document can pass its parser to avoid
    tokenizing the same HTML twice.
    """

    if parser is None:
        parser = SEOHTMLParser()
        parser.feed(html)
        parser.close()

    title = _text(parser.title_parts)
    description = _meta_value(parser.meta, "description") or ""
    canonical = inspect_canonicals(parser.canonical_links, link_headers, final_url, parser.canonical_base)
    canonical_relationship = canonical.relationship
    charset = parser.charset
    if document_encoding is not None:
        charset = document_encoding.name if document_encoding.source is not None else None
    headers = robots_headers or ((fetch.x_robots_tag,) if fetch.x_robots_tag else ())
    robots, robots_evidence, scoped_block = _robots_directives(parser, headers)
    lexical_signals = _lexical_signals(parser.visible_parts)

    final_parts = urlsplit(final_url)
    final_host = (final_parts.hostname or "").lower()
    total_links = len(parser.anchors)
    internal = external = empty_anchors = nofollow = sponsored = ugc = 0
    for anchor in parser.anchors:
        href = anchor.attrs.get("href", "").strip()
        anchor_text = _text(anchor.text)
        if "href" in anchor.attrs and not anchor_text and not anchor.label:
            empty_anchors += 1
        if href:
            try:
                target = urlsplit(urljoin(final_url, href))
                if target.hostname and target.hostname.lower() == final_host:
                    internal += 1
                elif target.hostname:
                    external += 1
            except ValueError:
                pass
        rel = {token.lower() for token in anchor.attrs.get("rel", "").split()}
        nofollow += int("nofollow" in rel)
        sponsored += int("sponsored" in rel)
        ugc += int("ugc" in rel)

    images_total = len(parser.images)
    missing_alt = sum("alt" not in image for image in parser.images)
    empty_alt = sum("alt" in image and not image.get("alt", "").strip() for image in parser.images)
    with_alt = images_total - missing_alt
    nonempty_alt = sum("alt" in image and bool(image.get("alt", "").strip()) for image in parser.images)
    alt_coverage = round((with_alt / images_total) * 100, 2) if images_total else 0.0
    jumps = parser.hierarchy_jumps
    headings = HeadingSummary(
        h1=parser.headings["h1"][:20],
        h2=parser.headings["h2"][:50],
        h3=parser.headings["h3"][:100],
        empty_heading_count=parser.empty_heading_count,
        hierarchy_jumps=jumps,
    )

    metadata = PageMetadata(
        title=title,
        title_length=len(title),
        title_count=parser.title_count,
        description=description,
        description_length=len(description),
        canonical=canonical.raw,
        canonical_resolved=canonical.resolved,
        canonical_relationship=canonical_relationship,
        robots_directives=robots,
        language=parser.html_lang,
        viewport=parser.viewport,
        charset=charset,
        mixed_content_reference_count=len(MIXED_CONTENT_RE.findall(html)) if final_parts.scheme == "https" else 0,
    )
    images = ImageStatistics(
        total=images_total,
        with_alt=with_alt,
        missing_alt=missing_alt,
        empty_alt=empty_alt,
        alt_coverage_percent=alt_coverage,
        nonempty_alt=nonempty_alt,
        empty_alt_intent_unknown=empty_alt,
    )
    links = LinkStatistics(
        total=total_links,
        internal=internal,
        external=external,
        empty_anchors=empty_anchors,
        nofollow=nofollow,
        sponsored=sponsored,
        ugc=ugc,
    )
    structured = _json_ld_info(parser.json_ld)
    hreflang = _hreflang_info(parser, final_url)
    social = SocialMetadata(
        og_title=_meta_value(parser.meta, "og:title"),
        og_description=_meta_value(parser.meta, "og:description"),
        og_image=_meta_value(parser.meta, "og:image"),
        og_url=_meta_value(parser.meta, "og:url"),
        twitter_card=_meta_value(parser.meta, "twitter:card"),
        twitter_title=_meta_value(parser.meta, "twitter:title"),
        twitter_description=_meta_value(parser.meta, "twitter:description"),
        twitter_image=_meta_value(parser.meta, "twitter:image"),
    )

    checks: list[SEOCheck] = []
    status_code = fetch.status_code
    checks.append(
        _check(
            "retrieval_success",
            SEOCategory.TECHNICAL_INDEXABILITY,
            "HTML retrieval succeeded",
            CheckStatus.PASS if html and status_code < 400 else CheckStatus.FAIL,
            5 if html and status_code < 400 else 0,
            5,
            f"Received {fetch.bytes_read} decoded bytes with status {status_code}.",
            "Ensure the page returns bounded HTML successfully.",
        )
    )
    checks.append(
        _check(
            "http_status",
            SEOCategory.TECHNICAL_INDEXABILITY,
            "HTTP status is successful",
            CheckStatus.PASS
            if 200 <= status_code < 300
            else CheckStatus.WARNING
            if 300 <= status_code < 400
            else CheckStatus.FAIL,
            5 if 200 <= status_code < 300 else 3 if status_code < 400 else 0,
            5,
            f"Observed HTTP status {status_code}.",
            "Return a successful HTTP response for the canonical page.",
        )
    )
    checks.append(
        _check(
            "https",
            SEOCategory.TECHNICAL_INDEXABILITY,
            "HTTPS is used",
            CheckStatus.PASS if final_parts.scheme == "https" else CheckStatus.WARNING,
            5 if final_parts.scheme == "https" else 3,
            5,
            f"Final URL scheme is {final_parts.scheme or 'missing'}.",
            "Prefer HTTPS for transport privacy and browser security.",
        )
    )
    checks.append(
        _check(
            "content_type",
            SEOCategory.TECHNICAL_INDEXABILITY,
            "HTML content type is supported",
            CheckStatus.PASS if fetch.content_type in {"text/html", "application/xhtml+xml"} else CheckStatus.FAIL,
            4 if fetch.content_type in {"text/html", "application/xhtml+xml"} else 0,
            4,
            f"Content type is {fetch.content_type or 'missing'}.",
            "Serve the document with text/html or application/xhtml+xml.",
        )
    )
    checks.append(
        _check(
            "redirects",
            SEOCategory.TECHNICAL_INDEXABILITY,
            "Redirect chain is short",
            CheckStatus.PASS if fetch.redirect_count == 0 else CheckStatus.WARNING,
            3 if fetch.redirect_count == 0 else 2,
            3,
            f"Observed {_count_phrase(fetch.redirect_count, 'redirect', 'redirects')}; final URL is {final_url}.",
            "Keep the redirect path short and point directly to the final URL.",
        )
    )
    checks.append(
        _check(
            "fetch_duration",
            SEOCategory.TECHNICAL_INDEXABILITY,
            "Bounded fetch duration observed",
            CheckStatus.PASS if fetch.elapsed_time <= 1 else CheckStatus.WARNING,
            3 if fetch.elapsed_time <= 1 else 2,
            3,
            f"The bounded fetch took {fetch.elapsed_time:.3f} seconds.",
            "This is an observed fetch duration, not a page-speed or Core Web Vitals measurement.",
        )
    )
    robot_status = (
        CheckStatus.FAIL
        if "noindex" in robots
        else CheckStatus.WARNING
        if "nofollow" in robots or scoped_block
        else CheckStatus.PASS
    )
    robot_points = 0 if robot_status == CheckStatus.FAIL else 3 if robot_status == CheckStatus.WARNING else 5
    checks.append(
        _check(
            "robots_directives",
            SEOCategory.TECHNICAL_INDEXABILITY,
            "Robots directives are reported",
            robot_status,
            robot_points,
            5,
            (
                f"Google web directives: {', '.join(robots) or 'none recognized'}. "
                f"{robots_evidence or 'No supported directives observed.'}"
            )[:2_000],
            "Review robots directives against the intended indexing and crawling behavior.",
            scoped_block,
        )
    )

    title_status = (
        CheckStatus.FAIL
        if not title
        else CheckStatus.WARNING
        if len(title) < TITLE_SHORT or len(title) > TITLE_LONG
        else CheckStatus.PASS
    )
    title_points = 0 if not title else 5 if len(title) < 10 else 6 if title_status == CheckStatus.WARNING else 8
    checks.append(
        _check(
            "title",
            SEOCategory.METADATA,
            "Title is present and reasonably bounded",
            title_status,
            title_points,
            8,
            f"Title length is {_count_phrase(len(title), 'character', 'characters')}.",
            "Add one clear title; very short or long titles may be less useful in search presentation.",
            len(title),
        )
    )
    desc_status = (
        CheckStatus.FAIL
        if not description
        else CheckStatus.WARNING
        if len(description) < DESCRIPTION_SHORT or len(description) > DESCRIPTION_LONG
        else CheckStatus.PASS
    )
    desc_points = (
        0 if not description else 5 if len(description) < 20 else 6 if desc_status == CheckStatus.WARNING else 8
    )
    checks.append(
        _check(
            "meta_description",
            SEOCategory.METADATA,
            "Meta description is present and reasonably bounded",
            desc_status,
            desc_points,
            8,
            f"Description length is {_count_phrase(len(description), 'character', 'characters')}.",
            "Add a concise, useful description; length thresholds are heuristics, not SERP guarantees.",
            len(description),
        )
    )
    canonical_status = (
        CheckStatus.FAIL
        if canonical_relationship in {"malformed", "conflicting"}
        else CheckStatus.WARNING
        if canonical_relationship in {"missing", "valid_other_host", "relative", "duplicate", "ignored"}
        else CheckStatus.PASS
    )
    canonical_points = (
        0 if canonical_status == CheckStatus.FAIL else 2 if canonical_status == CheckStatus.WARNING else 4
    )
    checks.append(
        _check(
            "canonical",
            SEOCategory.METADATA,
            "Canonical URL is structurally understandable",
            canonical_status,
            canonical_points,
            4,
            canonical.evidence,
            "Use one parseable canonical URL and verify its intended host relationship.",
        )
    )

    h1_count = len(parser.headings["h1"])
    h1_status = (
        CheckStatus.FAIL
        if h1_count == 0 or headings.empty_heading_count
        else CheckStatus.WARNING
        if h1_count > 1
        else CheckStatus.PASS
    )
    h1_points = 0 if h1_status == CheckStatus.FAIL else 4 if h1_status == CheckStatus.WARNING else 6
    checks.append(
        _check(
            "h1_structure",
            SEOCategory.HEADINGS_CONTENT,
            "Primary heading structure is detectable",
            h1_status,
            h1_points,
            6,
            f"H1 headings: {h1_count}; empty headings: {headings.empty_heading_count}.",
            "Use a clear primary heading and avoid empty heading elements.",
        )
    )
    hierarchy_status = CheckStatus.WARNING if jumps else CheckStatus.PASS
    checks.append(
        _check(
            "heading_hierarchy",
            SEOCategory.HEADINGS_CONTENT,
            "Heading hierarchy has no obvious jumps",
            hierarchy_status,
            2 if jumps else 4,
            4,
            f"Hierarchy jumps: {', '.join(jumps) if jumps else 'none'}.",
            "Organize headings in a logical sequence without skipping levels.",
        )
    )
    word_count = lexical_signals.visible_word_count
    text_status = (
        CheckStatus.FAIL
        if word_count == 0
        else CheckStatus.WARNING
        if word_count < VISIBLE_WORD_PASS
        else CheckStatus.PASS
    )
    text_points = (
        0
        if word_count == 0
        else 3
        if word_count < VISIBLE_WORD_WARNING
        else 4
        if text_status == CheckStatus.WARNING
        else 5
    )
    checks.append(
        _check(
            "visible_text",
            SEOCategory.HEADINGS_CONTENT,
            "Visible text is present",
            text_status,
            text_points,
            5,
            f"Approximate visible word count: {word_count}.",
            "Review whether the page communicates its purpose clearly; word count alone does not establish content quality.",
            word_count,
        )
    )

    internal_status = CheckStatus.PASS if internal else CheckStatus.WARNING if total_links else CheckStatus.WARNING
    checks.append(
        _check(
            "internal_links",
            SEOCategory.LINKS,
            "Internal links are detectable",
            internal_status,
            6 if internal else 2,
            6,
            f"Found {_count_phrase(internal, 'internal link', 'internal links')} and "
            f"{_count_phrase(external, 'external link', 'external links')}.",
            "Add useful internal links where they help users navigate related content.",
        )
    )
    anchor_status = CheckStatus.PASS if empty_anchors == 0 else CheckStatus.WARNING
    checks.append(
        _check(
            "anchor_text",
            SEOCategory.LINKS,
            "Anchors have useful text",
            anchor_status,
            2 if empty_anchors == 0 else 1,
            2,
            f"Links with no text or accessible name: {empty_anchors}.",
            "Give every link descriptive text, alt text on its image, or an accessible name.",
        )
    )
    checks.append(
        _check(
            "link_relationships",
            SEOCategory.LINKS,
            "Link relationship attributes are reported",
            CheckStatus.NOT_APPLICABLE,
            0,
            0,
            f"nofollow={nofollow}, sponsored={sponsored}, ugc={ugc}.",
            "Review relationship attributes according to the purpose and sponsorship of each link.",
        )
    )

    if images_total:
        image_status = (
            CheckStatus.PASS if missing_alt == 0 else CheckStatus.WARNING if alt_coverage >= 80 else CheckStatus.FAIL
        )
        image_points = 10 if image_status == CheckStatus.PASS else 7 if image_status == CheckStatus.WARNING else 0
        checks.append(
            _check(
                "image_alt",
                SEOCategory.IMAGES,
                "Images have usable alt coverage",
                image_status,
                image_points,
                10,
                f"Images with non-empty alt text: {nonempty_alt}/{images_total}; "
                f"empty alt attributes: {empty_alt}; missing alt attributes: {missing_alt}.",
                "Check images with no alt attribute to determine whether they convey information. Empty alt text may be intentional for decorative images; HTML alone cannot establish that intent.",
            )
        )
    else:
        checks.append(
            _check(
                "image_alt",
                SEOCategory.IMAGES,
                "Image alt coverage",
                CheckStatus.NOT_APPLICABLE,
                0,
                0,
                "No image elements were found in the fetched HTML.",
                "Recheck this signal if images are added.",
            )
        )

    structured_status = (
        CheckStatus.FAIL
        if structured.malformed_blocks
        else CheckStatus.PASS
        if structured.valid_blocks
        else CheckStatus.WARNING
    )
    structured_points = (
        0 if structured_status == CheckStatus.FAIL else 5 if structured_status == CheckStatus.PASS else 3
    )
    checks.append(
        _check(
            "json_ld",
            SEOCategory.STRUCTURED_DATA,
            "JSON-LD blocks are parseable",
            structured_status,
            structured_points,
            5,
            f"Blocks: {structured.block_count}; valid: {structured.valid_blocks}; malformed: {structured.malformed_blocks}; types: {', '.join(structured.types) or 'none'}.",
            "Fix malformed JSON-LD and validate intended schemas separately; this check does not certify rich-result eligibility.",
        )
    )

    og_count = sum(
        value is not None for value in [social.og_title, social.og_description, social.og_image, social.og_url]
    )
    twitter_count = sum(
        value is not None
        for value in [social.twitter_card, social.twitter_title, social.twitter_description, social.twitter_image]
    )
    checks.append(
        _check(
            "open_graph",
            SEOCategory.SOCIAL_METADATA,
            "Open Graph metadata is reported",
            CheckStatus.PASS if og_count == 4 else CheckStatus.WARNING,
            3 if og_count == 4 else 1.5 if og_count else 1,
            3,
            f"Open Graph fields present: {og_count}/4.",
            "Add consistent Open Graph metadata for social sharing; it is not a core search-ranking score.",
        )
    )
    checks.append(
        _check(
            "twitter_metadata",
            SEOCategory.SOCIAL_METADATA,
            "Twitter metadata is reported",
            CheckStatus.PASS if twitter_count >= 2 else CheckStatus.WARNING,
            2 if twitter_count >= 2 else 1,
            2,
            f"Twitter fields present: {twitter_count}/4.",
            "Add suitable Twitter card metadata for social previews; it is not a ranking guarantee.",
        )
    )

    lang_status = CheckStatus.PASS if parser.html_lang else CheckStatus.WARNING
    viewport_status = CheckStatus.PASS if parser.viewport else CheckStatus.WARNING
    usable_charset = bool(charset and not (document_encoding and document_encoding.replaced_invalid_bytes))
    charset_status = CheckStatus.PASS if usable_charset else CheckStatus.WARNING
    checks.extend(
        [
            _check(
                "html_lang",
                SEOCategory.HTML_SIGNALS,
                "HTML language is declared",
                lang_status,
                2 if parser.html_lang else 1,
                2,
                f"HTML lang: {parser.html_lang or 'missing'}.",
                "Declare the primary document language when known.",
            ),
            _check(
                "viewport",
                SEOCategory.HTML_SIGNALS,
                "Viewport metadata is declared",
                viewport_status,
                2 if parser.viewport else 1,
                2,
                f"Viewport: {parser.viewport or 'missing'}.",
                "Add a valid viewport declaration for responsive browser rendering.",
            ),
            _check(
                "charset",
                SEOCategory.HTML_SIGNALS,
                "Character encoding is declared",
                charset_status,
                1 if usable_charset else 0,
                1,
                document_encoding.evidence if document_encoding else f"Charset: {charset or 'missing'}.",
                "Declare the document character encoding explicitly.",
            ),
        ]
    )

    analysis = SEOAnalysis(
        requested_url=fetch.requested_url,
        final_url=final_url,
        fetch=fetch,
        deterministic_score=_score(checks),
        checks=checks,
        metadata=metadata,
        headings=headings,
        images=images,
        links=links,
        structured_data=structured,
        hreflang=hreflang,
        social_metadata=social,
        lexical_signals=lexical_signals,
    )
    return resolve_findings(analysis)
