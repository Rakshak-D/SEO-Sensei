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
    PageCheck,
    PageLink,
    PagePosition,
    PageRecord,
    SiteReport,
    StopReason,
    TemplatePattern,
)
from .page import TextBlock
from .robots import KNOWN_AGENTS, RobotsPolicy
from .wording import SITE_ISSUES, Wording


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
    wording: Wording,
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
        title=wording.title,
        reason=wording.why,
        fix=wording.fix,
        verify=wording.verify,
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
            note = "It’s also in your sitemap, which invites search engines in. " if page.in_sitemap else ""
            items.append(
                JobItem(url=page.url, detail=f"{note}{page.barrier_detail}"[:600], sources=sources, source_total=total)
            )
        jobs.append(
            _job(
                site,
                "noindex",
                SITE_ISSUES["noindex"],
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
                SITE_ISSUES["robots_txt"],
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
                SITE_ISSUES["needs_javascript"],
                Impact.HIGH,
                Effort.LARGER_JOB,
                [
                    JobItem(url=page.url, detail=f"{page.word_count} words found without running scripts.")
                    for page in shells
                ],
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
                    detail=f"It points to a page that can’t appear in search: {target.barrier_detail or target.barrier}"[
                        :600
                    ],
                )
            )
    if broken_targets:
        jobs.append(
            _job(
                site,
                "canonical_target",
                SITE_ISSUES["canonical_target"],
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
        jobs.append(
            _job(
                site,
                "broken_links",
                SITE_ISSUES["broken_links"],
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
                SITE_ISSUES["redirect_links"],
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
                    SITE_ISSUES["orphans"],
                    Impact.HIGH,
                    Effort.MODERATE,
                    [JobItem(url=page.url, detail="In your sitemap, with no links to it.") for page in orphans],
                )
            )
    deep = [page for page in site.indexable if site.depths.get(page.url, 0) >= DEEP_CLICKS]
    if deep:
        jobs.append(
            _job(
                site,
                "deep_pages",
                SITE_ISSUES["deep_pages"],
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
                SITE_ISSUES["no_sitemap"],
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
                SITE_ISSUES["sitemap_stale"],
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
                    SITE_ISSUES["sitemap_missing"],
                    Impact.LOW,
                    Effort.QUICK,
                    [JobItem(url=page.url) for page in missing],
                    template=True,
                )
            )
    return jobs


def _duplicate_jobs(site: _Site, texts: dict[str, list[TextBlock]]) -> list[Job]:
    jobs: list[Job] = []
    for field in ("title", "description"):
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
                    SITE_ISSUES[f"duplicate_{field}"],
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
                    draft=field,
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
                SITE_ISSUES["near_duplicates"],
                Impact.MEDIUM,
                Effort.LARGER_JOB,
                twins,
            )
        )
    return jobs


def _page_check_jobs(site: _Site) -> list[Job]:
    groups: dict[str, list[tuple[PageRecord, PageCheck]]] = defaultdict(list)
    for page in site.pages:
        if page.needs_javascript:
            continue  # Every content check would repeat one cause.
        for check in page.checks:
            if check.id in _REPORTED_ELSEWHERE or (check.id == "robots_directives" and page.barrier == "noindex"):
                continue
            if page.barrier == "noindex" and check.impact is not Impact.BLOCKING:
                continue  # Polishing a hidden page is not work worth listing.
            groups[check.issue].append((page, check))
    jobs = []
    for issue, members in groups.items():
        sample = members[0][1]
        items = []
        for page, check in members:
            detail = check.evidence
            if check.id == "image_alt" and page.missing_alt_sources:
                detail = f"{page.images_missing_alt} without alt: " + ", ".join(page.missing_alt_sources)
            items.append(JobItem(url=page.url, detail=detail[:600]))
        snippet = sample.snippet
        if sample.id == "canonical" and not any(page.canonical for page, _ in members):
            snippet = "\n".join(f'<link rel="canonical" href="{page.url}">' for page, _ in members[:30])
        jobs.append(
            _job(
                site,
                issue,
                Wording(sample.title, sample.reason, sample.recommendation, sample.verify),
                sample.impact,
                sample.effort,
                items,
                snippet=snippet,
                draft={"title": "title", "meta_description": "description"}.get(sample.id),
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
        platform=Counter(page.platform for page in site.pages).most_common(1)[0][0] if site.pages else None,
    )
