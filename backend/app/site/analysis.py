"""Cross-page findings. Pure and deterministic: no network, clock or AI calls."""

from __future__ import annotations

import re
from collections import Counter, defaultdict, deque
from collections.abc import Iterable
from difflib import SequenceMatcher
from urllib.parse import unquote, urlsplit

from ..seo.rules import SCORING_VERSION, Effort, Impact
from .models import (
    AgentAccess,
    Job,
    JobItem,
    LinkOpportunity,
    PageLink,
    PagePosition,
    PageRecord,
    SiteReport,
    StopReason,
    TemplatePattern,
)
from .page import TextBlock
from .robots import KNOWN_AGENTS, RobotsPolicy


DEEP_CLICKS = 4
NEAR_DUPLICATE = 0.85
MIN_COMPARED_WORDS = 60
MAX_OPPORTUNITIES = 40
_IMPACT_ORDER = {Impact.BLOCKING: 0, Impact.HIGH: 1, Impact.MEDIUM: 2, Impact.LOW: 3}
_EFFORT_ORDER = {Effort.QUICK: 0, Effort.MODERATE: 1, Effort.LARGER_JOB: 2}
# Observations that the site-level jobs below report with better context.
_REPORTED_ELSEWHERE = frozenset({"redirects", "http_status", "retrieval_success", "content_type", "fetch_duration"})
_TITLE_SEPARATOR = re.compile(r"\s+[|–—·»-]\s+|:\s+")
_WORD = re.compile(r"[\w'’-]+")
_GENERIC_PHRASES = frozenset(
    {
        "about us",
        "account",
        "checkout",
        "contact",
        "contact us",
        "frequently asked questions",
        "learn more",
        "overview",
        "privacy",
        "privacy policy",
        "products",
        "read more",
        "search",
        "services",
        "sign in",
        "welcome",
    }
)
_ROLLUP_REASONS = {
    "Write a page title": "Without a title element, search engines have to invent the headline people see in results.",
    "Make the page title more descriptive": "A very short title rarely tells someone scanning results what this page holds.",
    "Review the page title for repetition": "Long titles get cut or rewritten. The part that tells pages apart should come first.",
    "Add a page description": "With no meta description, the text under your result is whatever the search engine picks from the page.",
    "Make the page description more useful": "A description this short leaves most of the space under your result unused.",
    "Review the page description for repetition": "Descriptions this long are usually cut off before the useful part.",
    "Add one main heading (H1)": "The page never states its own subject in a top-level heading.",
    "Choose one main heading": "Several top-level headings compete to say what the page is about.",
    "Give empty headings useful text": "Heading elements with no text are noise for screen readers and for parsers.",
    "Put headings in a clear order": "Heading levels are skipped, so the outline assistive technology reads has gaps.",
    "Check images without alt text": "These images carry no alt attribute. Decorative images need an empty one; informative images need a description.",
    "Review the canonical URL": "The canonical URL is missing or relative, so duplicates of this address have no declared original.",
    "Check whether this short page needs more context": "There is very little text in the HTML the server returned.",
    "Check that the page answers its visitors' main question": "These pages are short. That can be right. Check that each one answers what its visitor came for.",
    "Make link text clear": "Some links have no readable text, so neither people nor crawlers know where they lead.",
    "Add useful social sharing details": "Shared links fall back to a plain preview when Open Graph fields are missing.",
    "Add useful X sharing details": "X falls back to Open Graph or a bare link when its own card fields are missing.",
    "Declare the page language": "No language is declared, so browsers and screen readers have to guess.",
    "Fix malformed structured data": "The JSON-LD on these pages does not parse, so search engines ignore it.",
}


def site_path(url: str) -> str:
    parts = urlsplit(url)
    return unquote(parts.path or "/") + (f"?{parts.query}" if parts.query else "")


def section_of(url: str) -> str:
    """First path segment, which is how most sites divide their templates."""

    segments = [segment for segment in urlsplit(url).path.split("/") if segment]
    return f"/{segments[0]}/" if len(segments) > 1 else "/"


class _Site:
    """Indexes shared by every finding."""

    def __init__(self, records: list[PageRecord], start_url: str) -> None:
        self.start_url = start_url
        self.records = {record.url: record for record in records}
        self.pages = [record for record in records if record.state == "ok"]
        self.indexable = [record for record in self.pages if record.barrier is None]
        self.incoming: dict[str, list[tuple[PageRecord, PageLink]]] = defaultdict(list)
        for page in self.pages:
            for link in page.links:
                if link.url != page.url:
                    self.incoming[link.url].append((page, link))
        self.sections = Counter(section_of(page.url) for page in self.pages)
        self.depths = self._click_depths()

    def _click_depths(self) -> dict[str, int]:
        depths = {self.start_url: 0}
        queue = deque([self.start_url])
        while queue:
            url = queue.popleft()
            record = self.records.get(url)
            if record is None:
                continue
            # A redirect costs no extra click.
            targets = (
                [(record.redirect_to, depths[url])]
                if record.redirect_to
                else [(link.url, depths[url] + 1) for link in record.links]
            )
            for target, depth in targets:
                if target in self.records and target not in depths:
                    depths[target] = depth
                    (queue.appendleft if record.redirect_to else queue.append)(target)
        return depths

    def sources(self, url: str) -> tuple[list[PageLink], int]:
        """Pages that link here, in-copy links first, expressed as links back to the source."""

        entries = sorted(self.incoming.get(url, []), key=lambda entry: entry[1].navigation)
        links = [PageLink(url=page.url, anchor=link.anchor, navigation=link.navigation) for page, link in entries]
        return links[:10], len(links)

    def template(self, urls: Iterable[str]) -> TemplatePattern | None:
        counts = Counter(section_of(url) for url in urls)
        if not counts:
            return None
        everywhere = sum(counts.values())
        if len(self.pages) >= 5 and everywhere >= 0.8 * len(self.pages):
            return TemplatePattern(section="*", affected=min(everywhere, len(self.pages)), total=len(self.pages))
        section, affected = counts.most_common(1)[0]
        total = self.sections[section]
        covers_job = affected >= 0.8 * sum(counts.values())
        if section != "/" and total >= 3 and affected >= max(3, 0.8 * total) and covers_job:
            return TemplatePattern(section=section[:200], affected=min(affected, total), total=total)
        return None


def _job(
    site: _Site,
    job_id: str,
    title: str,
    reason: str,
    fix: str,
    impact: Impact,
    effort: Effort,
    items: list[JobItem],
    *,
    snippet: str | None = None,
    draft: str | None = None,
    template: bool = False,
) -> Job:
    return Job(
        id=job_id,
        title=title,
        reason=reason,
        fix=fix,
        impact=impact,
        effort=effort,
        snippet=snippet[:4_000] if snippet else None,
        template=site.template(item.url for item in items) if template else None,
        draft=draft,  # type: ignore[arg-type]
        affected=len(items),
        items=items[:200],
    )


def _access_jobs(site: _Site) -> list[Job]:
    jobs: list[Job] = []
    noindex = [page for page in site.pages if page.barrier == "noindex"]
    if noindex:
        contradictory = [page for page in noindex if page.in_sitemap]
        items = []
        for page in sorted(noindex, key=lambda page: (not page.in_sitemap, site.depths.get(page.url, 99))):
            sources, total = site.sources(page.url)
            note = "Listed in the sitemap, then told to stay out of results. " if page.in_sitemap else ""
            items.append(
                JobItem(url=page.url, detail=f"{note}{page.barrier_detail}"[:600], sources=sources, source_total=total)
            )
        jobs.append(
            _job(
                site,
                "noindex",
                "Remove noindex from pages you want found"
                if contradictory or len(noindex) > 1
                else "Check that this page is meant to be hidden",
                "A noindex directive keeps a page out of Google however good the rest of it is. "
                + (
                    f"{len(contradictory)} of these also sit in your sitemap, which asks for the opposite."
                    if contradictory
                    else "That is right for carts, logins and internal search, and wrong for nearly everything else."
                ),
                "Delete the noindex value from the robots meta tag or X-Robots-Tag header on each page that should "
                "appear in search. Leave it where hiding the page is deliberate.",
                Impact.BLOCKING if contradictory else Impact.MEDIUM,
                Effort.QUICK,
                items,
                snippet='<!-- remove this -->\n<meta name="robots" content="noindex">',
                template=True,
            )
        )

    blocked = [record for record in site.records.values() if record.state == "blocked"]
    if blocked:
        listed = any(record.in_sitemap for record in blocked)
        items = []
        for record in blocked:
            sources, total = site.sources(record.url)
            items.append(
                JobItem(url=record.url, detail=record.barrier_detail or "", sources=sources, source_total=total)
            )
        jobs.append(
            _job(
                site,
                "robots_txt",
                "Check what robots.txt turns away",
                "Your own pages link to these addresses, but robots.txt tells crawlers not to open them."
                + (" At least one is also in your sitemap." if listed else ""),
                "Remove or narrow the rule if these pages should be read. If they should stay private, robots.txt is "
                "the wrong tool: a blocked address can still be listed without its content.",
                Impact.HIGH if listed else Impact.MEDIUM,
                Effort.QUICK,
                items,
            )
        )

    shells = [page for page in site.pages if page.needs_javascript]
    if shells:
        jobs.append(
            _job(
                site,
                "needs_javascript",
                "Send the content in the HTML",
                "The server returns almost no text for these pages and loads scripts instead. Anything that does not "
                "run JavaScript, including this crawl and several AI crawlers, sees an empty page.",
                "Render these pages on the server or at build time so headings, copy and links arrive in the first response.",
                Impact.HIGH,
                Effort.LARGER_JOB,
                [JobItem(url=page.url, detail=f"{page.word_count} words in the returned HTML.") for page in shells],
                template=True,
            )
        )

    broken_targets = []
    for page in site.pages:
        target = site.records.get(page.canonical or "") if page.barrier == "canonical_elsewhere" else None
        if target is not None and (target.state != "ok" or target.barrier is not None):
            broken_targets.append(
                JobItem(
                    url=page.url,
                    target=target.url,
                    detail=f"The canonical target cannot be indexed: {target.barrier_detail or target.barrier}"[:600],
                )
            )
    if broken_targets:
        jobs.append(
            _job(
                site,
                "canonical_target",
                "Point canonicals at pages that can be indexed",
                "These pages defer to another address, and that address cannot be indexed either. Neither version is left.",
                "Set each canonical to a live, indexable page, or to the page itself.",
                Impact.HIGH,
                Effort.QUICK,
                broken_targets,
                template=True,
            )
        )
    return jobs


def _closest_page(site: _Site, url: str) -> str | None:
    path = site_path(url).lower()
    best, score = None, 0.0
    for page in site.indexable:
        ratio = SequenceMatcher(None, path, site_path(page.url).lower()).ratio()
        if ratio > score:
            best, score = page.url, ratio
    return best if score >= 0.72 else None


def _link_jobs(site: _Site, finished: bool) -> list[Job]:
    jobs: list[Job] = []
    broken = []
    for record in site.records.values():
        sources, total = site.sources(record.url)
        if record.state == "error" and total:
            broken.append(
                JobItem(
                    url=record.url,
                    detail=record.barrier_detail or "",
                    target=_closest_page(site, record.url) if record.status_code in {404, 410} else None,
                    sources=sources,
                    source_total=total,
                )
            )
    if broken:
        broken.sort(key=lambda item: -item.source_total)
        pages = {source.url for item in broken for source in item.sources}
        jobs.append(
            _job(
                site,
                "broken_links",
                "Repair links that lead nowhere",
                f"{_count(len(pages), 'page links', 'pages link')} to addresses that return an error. Visitors hit a "
                "dead end and crawlers stop following.",
                "Change each link to a live page, or redirect the old address if it moved. Where a similar live page "
                "exists, it is suggested beside the broken one.",
                Impact.HIGH,
                Effort.QUICK,
                broken,
            )
        )

    moved = []
    for record in site.records.values():
        sources, total = site.sources(record.url)
        if record.state == "redirect" and record.redirect_to and total:
            moved.append(
                JobItem(
                    url=record.url,
                    target=record.redirect_to,
                    detail=f"Redirects to {site_path(record.redirect_to)}"[:600],
                    sources=sources,
                    source_total=total,
                )
            )
    if moved:
        jobs.append(
            _job(
                site,
                "redirect_links",
                "Link straight to the final address",
                "Internal links go through a redirect before they arrive. Each one costs a request and hides the real "
                "address from anyone reading the source.",
                "Replace the old address with the new one wherever it is linked.",
                Impact.LOW,
                Effort.QUICK,
                moved,
                snippet="\n".join(f"{site_path(item.url)}  →  {site_path(item.target or '')}" for item in moved[:40]),
            )
        )

    if finished:
        orphans = [page for page in site.indexable if page.url not in site.depths]
        if orphans:
            jobs.append(
                _job(
                    site,
                    "orphans",
                    "Link to pages nobody can click to",
                    "The sitemap lists these pages, but no page in the crawl links to them. Visitors will not find "
                    "them, and search engines read the missing links as a sign they matter little.",
                    "Add a link from the page visitors would be on just before they need this one. If a page is "
                    "retired, remove it and its sitemap entry.",
                    Impact.HIGH,
                    Effort.MODERATE,
                    [JobItem(url=page.url, detail="In the sitemap. No internal links found.") for page in orphans],
                )
            )
    deep = [page for page in site.indexable if site.depths.get(page.url, 0) >= DEEP_CLICKS]
    if deep:
        jobs.append(
            _job(
                site,
                "deep_pages",
                "Bring buried pages closer to the start",
                f"These pages take {DEEP_CLICKS} or more clicks to reach. Crawlers visit distant pages less often and "
                "fewer people get that far.",
                "Link to them from a section page, or group them under a page that sits nearer the start.",
                Impact.MEDIUM,
                Effort.MODERATE,
                [JobItem(url=page.url, detail=f"{site.depths[page.url]} clicks from the start page.") for page in deep],
            )
        )
    return jobs


def _sitemap_jobs(site: _Site, sitemap_urls: list[str], finished: bool) -> list[Job]:
    if not sitemap_urls:
        if len(site.indexable) < 5:
            return []
        return [
            _job(
                site,
                "no_sitemap",
                "Publish a sitemap",
                "No readable sitemap was found in robots.txt or at /sitemap.xml. Pages that are hard to reach by links "
                "have no other way to announce themselves.",
                "Generate a sitemap of the pages you want found and name it in robots.txt.",
                Impact.LOW,
                Effort.QUICK,
                [JobItem(url=site.start_url, detail="No sitemap found.")],
                snippet=f"Sitemap: {urlsplit(site.start_url).scheme}://{urlsplit(site.start_url).netloc}/sitemap.xml",
            )
        ]
    jobs = []
    stale = [
        JobItem(url=record.url, detail=record.barrier_detail or "", target=record.redirect_to)
        for record in site.records.values()
        if record.in_sitemap and record.barrier in {"http_error", "redirect", "canonical_elsewhere"}
    ]
    if stale:
        jobs.append(
            _job(
                site,
                "sitemap_stale",
                "Remove dead entries from the sitemap",
                "The sitemap lists addresses that redirect, fail or name another page as the original. It should list "
                "only final addresses you want indexed.",
                "Regenerate the sitemap from live, canonical pages.",
                Impact.MEDIUM,
                Effort.QUICK,
                stale,
            )
        )
    if finished:
        listed = set(sitemap_urls)
        missing = [page for page in site.indexable if page.url not in listed]
        if missing:
            jobs.append(
                _job(
                    site,
                    "sitemap_missing",
                    "Add missing pages to the sitemap",
                    "These pages can be indexed and are linked, but the sitemap leaves them out.",
                    "Add them, or check why the generator skips them.",
                    Impact.LOW,
                    Effort.QUICK,
                    [JobItem(url=page.url, detail="Not in the sitemap.") for page in missing],
                    template=True,
                )
            )
    return jobs


def _duplicate_jobs(site: _Site, texts: dict[str, list[TextBlock]]) -> list[Job]:
    jobs: list[Job] = []
    for field, draft, title, reason in (
        (
            "title",
            "title",
            "Give each page its own title",
            "Several pages share one title. In results they look like the same page, and search engines have to pick one.",
        ),
        (
            "description",
            "description",
            "Give each page its own description",
            "Several pages share one meta description, so it describes none of them.",
        ),
    ):
        groups: dict[str, list[PageRecord]] = defaultdict(list)
        for page in site.indexable:
            value = re.sub(r"\s+", " ", getattr(page, field)).strip()
            if value:
                groups[value.casefold()].append(page)
        repeated = sorted((group for group in groups.values() if len(group) > 1), key=len, reverse=True)
        if repeated:
            jobs.append(
                _job(
                    site,
                    f"duplicate_{field}",
                    title,
                    reason,
                    f"Write a {field} that names what is different about each page: the place, product, date or task.",
                    Impact.MEDIUM,
                    Effort.MODERATE,
                    [
                        JobItem(
                            url=page.url,
                            detail=f"“{_shorten(getattr(page, field), 200)}” appears on {len(group)} pages.",
                        )
                        for group in repeated
                        for page in group
                    ],
                    draft=draft,
                    template=True,
                )
            )

    shingles: list[tuple[PageRecord, frozenset[tuple[str, ...]]]] = []
    for page in site.indexable:
        words = [word.casefold() for block in texts.get(page.url, []) for word in _WORD.findall(block.text)]
        if len(words) >= MIN_COMPARED_WORDS:
            shingles.append((page, frozenset(zip(words, words[1:], words[2:], words[3:]))))
    twins = []
    claimed: set[str] = set()
    for index, (page, first) in enumerate(shingles):
        if page.url in claimed:
            continue
        for other, second in shingles[index + 1 :]:
            if other.url in claimed:
                continue
            overlap = len(first & second)
            similarity = overlap / (len(first) + len(second) - overlap)
            if similarity >= NEAR_DUPLICATE:
                claimed.add(other.url)
                twins.append(
                    JobItem(
                        url=other.url,
                        target=page.url,
                        detail=f"{round(similarity * 100)}% of the body copy matches {site_path(page.url)}"[:600],
                    )
                )
    if twins:
        jobs.append(
            _job(
                site,
                "near_duplicates",
                "Merge or separate near-identical pages",
                "The body copy of these pages is almost the same. They compete with each other for the same searches.",
                "Keep one and redirect the other, set a canonical, or rewrite each around what only it covers.",
                Impact.MEDIUM,
                Effort.LARGER_JOB,
                twins,
            )
        )
    return jobs


def _page_check_jobs(site: _Site) -> list[Job]:
    groups: dict[tuple[str, str], list[tuple[PageRecord, int]]] = defaultdict(list)
    for page in site.pages:
        if page.needs_javascript:
            continue  # Every content check would repeat one cause.
        for index, check in enumerate(page.checks):
            if check.id in _REPORTED_ELSEWHERE or (check.id == "robots_directives" and page.barrier == "noindex"):
                continue
            if page.barrier == "noindex" and check.impact is not Impact.BLOCKING:
                continue  # Polishing a hidden page is not work worth listing.
            groups[(check.id, check.title)].append((page, index))
    jobs = []
    for (check_id, title), members in groups.items():
        sample = members[0][0].checks[members[0][1]]
        items = []
        for page, index in members:
            detail = page.checks[index].evidence
            if check_id == "image_alt" and page.missing_alt_sources:
                detail = f"{page.images_missing_alt} without alt: " + ", ".join(page.missing_alt_sources)
            items.append(JobItem(url=page.url, detail=detail[:600]))
        snippet = sample.snippet
        if check_id == "canonical" and not any(page.canonical for page, _ in members):
            snippet = "\n".join(f'<link rel="canonical" href="{page.url}">' for page, _ in members[:30])
        slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60]
        # No search engine publishes a minimum length, so this is a prompt to look, not a fault.
        impact = Impact.LOW if check_id == "visible_text" else sample.impact
        jobs.append(
            _job(
                site,
                f"{check_id}:{slug}",
                title,
                _ROLLUP_REASONS.get(title, sample.reason),
                sample.recommendation,
                impact,
                sample.effort,
                items,
                snippet=snippet,
                draft={"title": "title", "meta_description": "description"}.get(check_id),
                template=True,
            )
        )
    return jobs


def _phrases(page: PageRecord) -> list[str]:
    """Names this page goes by: its heading and the distinctive part of its title."""

    candidates = [*page.h1[:1], *(_TITLE_SEPARATOR.split(page.title)[:1] if page.title else [])]
    phrases: list[str] = []
    for candidate in candidates:
        phrase = re.sub(r"\s+", " ", candidate).strip(" .!?")
        words = _WORD.findall(phrase)
        if 1 <= len(words) <= 6 and len(phrase) >= 6 and phrase.casefold() not in _GENERIC_PHRASES:
            if phrase.casefold() not in {known.casefold() for known in phrases}:
                phrases.append(phrase)
    return phrases


def find_link_opportunities(site: _Site, texts: dict[str, list[TextBlock]]) -> list[LinkOpportunity]:
    """Find unlinked copy that already names another page on the site."""

    names: dict[str, set[str]] = defaultdict(set)
    for page in site.indexable:
        for phrase in _phrases(page):
            names[phrase.casefold()].add(page.url)
    patterns: list[tuple[PageRecord, re.Pattern[str]]] = []
    for target in site.indexable:
        phrases = [phrase for phrase in _phrases(target) if len(names[phrase.casefold()]) == 1]
        if phrases and target.url != site.start_url:
            # A single word only counts when the copy capitalizes it as a name.
            alternatives = "|".join(
                f"(?i:{re.escape(phrase)})" if " " in phrase else re.escape(phrase.capitalize()) for phrase in phrases
            )
            patterns.append((target, re.compile(rf"(?<![\w-])(?:{alternatives})(?![\w-])")))

    found: list[LinkOpportunity] = []
    for source in site.pages:
        # An editorial link adds something even where the menu already links.
        linked = {link.url for link in source.links if not link.navigation} | {source.url}
        for block in texts.get(source.url, []):
            mentions = [
                (match.start(), match.end(), target)
                for target, pattern in patterns
                if (match := pattern.search(block.unlinked))
            ]
            for start, end, target in mentions:
                # "Skerra" inside "Skerra beaches" names the beaches page, not the island.
                inside_longer = any(
                    other_start <= start and end <= other_end and other_end - other_start > end - start
                    for other_start, other_end, _ in mentions
                )
                if inside_longer or target.url in linked:
                    continue
                linked.add(target.url)
                before, after = _sentence_around(block.text, start, end)
                found.append(
                    LinkOpportunity(
                        source=source.url,
                        target=target.url,
                        phrase=block.text[start:end][:200],
                        before=before,
                        after=after,
                        target_inlinks=len(site.incoming.get(target.url, [])),
                    )
                )
    found.sort(key=lambda item: (item.target_inlinks, item.target, item.source))
    per_target: Counter[str] = Counter()
    kept = []
    for item in found:
        if per_target[item.target] < 5:
            per_target[item.target] += 1
            kept.append(item)
    return kept[:MAX_OPPORTUNITIES]


def _sentence_around(text: str, start: int, end: int) -> tuple[str, str]:
    opening = max(
        (text.rfind(mark, 0, start) + len(mark) for mark in (". ", "? ", "! ") if mark in text[:start]), default=0
    )
    closing = min((index + 1 for mark in ".?!" if (index := text.find(mark, end)) != -1), default=len(text))
    before, after = text[opening:start], text[end:closing]
    if len(before) > 160:
        before = "…" + before[-160:].split(" ", 1)[-1]
    if len(after) > 160:
        after = after[:160].rsplit(" ", 1)[0] + "…"
    return before.lstrip(), after.rstrip()


def _link_shares(site: _Site) -> dict[str, float]:
    """PageRank over the crawled internal links, as a percentage per page."""

    urls = [page.url for page in site.pages]
    if not urls:
        return {}
    size = len(urls)
    known = set(urls)

    def resolve(url: str) -> str | None:
        record = site.records.get(url)
        final = record.redirect_to if record is not None and record.redirect_to else url
        return final if final in known else None

    outgoing = {
        page.url: {target for link in page.links if (target := resolve(link.url)) and target != page.url}
        for page in site.pages
    }
    rank = dict.fromkeys(urls, 1 / size)
    for _ in range(40):
        resting = sum(rank[url] for url in urls if not outgoing[url])
        following = dict.fromkeys(urls, 0.15 / size + 0.85 * resting / size)
        for url, targets in outgoing.items():
            for target in targets:
                following[target] += 0.85 * rank[url] / len(targets)
        rank = following
    return {url: round(value * 100, 2) for url, value in rank.items()}


def _agent_access(records: list[PageRecord], robots: RobotsPolicy) -> list[AgentAccess]:
    urls = [record.url for record in records if record.state in {"ok", "blocked"}]
    access = []
    for agent, purpose in KNOWN_AGENTS:
        refused = [url for url in urls if not robots.allowed(agent, url)]
        rule = robots.matching_rule(agent, refused[0]) if refused else None
        access.append(
            AgentAccess(
                agent=agent,
                purpose=purpose,
                allowed=len(urls) - len(refused),
                total=len(urls),
                rule=f"Line {rule.line}: Disallow: {rule.pattern}"[:600] if rule else None,
            )
        )
    return access


def _count(value: int, singular: str, plural: str) -> str:
    return f"{value} {singular if value == 1 else plural}"


def _shorten(value: str, limit: int) -> str:
    return value if len(value) <= limit else value[: limit - 1].rstrip() + "…"


def _verdict(site: _Site, total: int) -> str:
    if total == 0:
        return "No readable pages were found."
    open_count = len(site.indexable)
    if open_count == total:
        return f"{'The page is' if total == 1 else f'All {total} pages are'} open to search engines."
    if open_count == 0:
        return f"{'The page is' if total == 1 else f'None of the {total} pages are'} {'not ' if total == 1 else ''}open to search engines."
    return f"{open_count} of {total} pages {'is' if open_count == 1 else 'are'} open to search engines."


def analyze_site(
    records: list[PageRecord],
    texts: dict[str, list[TextBlock]],
    robots: RobotsPolicy,
    *,
    start_url: str,
    sitemap_urls: list[str],
    stop_reason: StopReason,
    not_visited: int,
) -> SiteReport:
    """Summarize one crawl. The same inputs always produce the same report."""

    site = _Site(records, start_url)
    finished = stop_reason == "finished"
    jobs = [
        *_access_jobs(site),
        *_link_jobs(site, finished),
        *_sitemap_jobs(site, sitemap_urls, finished),
        *_duplicate_jobs(site, texts),
        *_page_check_jobs(site),
    ]
    jobs.sort(key=lambda job: (_IMPACT_ORDER[job.impact], -job.affected, _EFFORT_ORDER[job.effort], job.id))
    shares = _link_shares(site)
    total = sum(record.state in {"ok", "blocked"} for record in records)
    return SiteReport(
        complete=finished,
        stop_reason=stop_reason,
        not_visited=not_visited,
        indexable=len(site.indexable),
        total=total,
        verdict=_verdict(site, total),
        scoring_version=SCORING_VERSION,
        positions=[
            PagePosition(
                url=record.url,
                depth=site.depths.get(record.url),
                inlinks=len(site.incoming.get(record.url, [])),
                link_share=shares.get(record.url, 0),
            )
            for record in records
        ],
        jobs=jobs,
        opportunities=find_link_opportunities(site, texts),
        agents=_agent_access(records, robots),
    )
