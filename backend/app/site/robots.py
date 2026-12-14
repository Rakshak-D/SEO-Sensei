"""robots.txt parsing with the longest-match rules from RFC 9309."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from functools import lru_cache
from urllib.parse import quote, unquote, urlsplit


CRAWLER_TOKEN = "seo-sensei"
MAX_RULES = 2_000

# What each token controls, as published by its operator.
KNOWN_AGENTS: tuple[tuple[str, str], ...] = (
    ("Googlebot", "Google Search"),
    ("Bingbot", "Bing and Copilot search"),
    ("OAI-SearchBot", "ChatGPT search results"),
    ("PerplexityBot", "Perplexity search results"),
    ("GPTBot", "OpenAI model training"),
    ("ClaudeBot", "Anthropic model training"),
    ("Google-Extended", "Gemini training and grounding"),
    ("CCBot", "Common Crawl dataset"),
)


@dataclass(frozen=True)
class Rule:
    allow: bool
    pattern: str
    line: int


@dataclass
class _Group:
    agents: list[str] = field(default_factory=list)
    rules: list[Rule] = field(default_factory=list)


def _normalize(value: str) -> str:
    return quote(unquote(value), safe="/?&=*$%:@!,;+~()'-._")


@lru_cache(maxsize=4_096)
def _compiled(pattern: str) -> re.Pattern[str]:
    anchored = pattern.endswith("$")
    body = pattern[:-1] if anchored else pattern
    # Collapse runs of wildcards so a hostile file cannot cause heavy backtracking.
    parts = [re.escape(part) for part in re.split(r"\*+", body)]
    return re.compile(".*?".join(parts[:12]) + ("$" if anchored and len(parts) <= 12 else ""), re.DOTALL)


class RobotsPolicy:
    """Parsed groups, with a permissive default when no file exists."""

    def __init__(self, text: str = "") -> None:
        self.sitemaps: list[str] = []
        self._groups: list[_Group] = []
        self._parse(text)

    def _parse(self, text: str) -> None:
        group: _Group | None = None
        accepting_agents = False
        rule_count = 0
        for number, raw in enumerate(text.lstrip("﻿").splitlines(), start=1):
            line = raw.split("#", 1)[0].strip()
            name, separator, value = line.partition(":")
            if not separator:
                continue
            name, value = name.strip().lower(), value.strip()
            if name == "sitemap":
                if value and len(self.sitemaps) < 20:
                    self.sitemaps.append(value[:2_048])
            elif name == "user-agent":
                if group is None or not accepting_agents:
                    group = _Group()
                    self._groups.append(group)
                    accepting_agents = True
                group.agents.append(value.split("/", 1)[0].strip().lower())
            elif name in {"allow", "disallow"}:
                accepting_agents = False
                if group is None or not value or rule_count >= MAX_RULES:
                    continue
                rule_count += 1
                group.rules.append(Rule(name == "allow", _normalize(value[:2_048]), number))

    def _rules_for(self, agent: str) -> list[Rule]:
        token = agent.lower()
        named = [rule for group in self._groups if token in group.agents for rule in group.rules]
        if named or any(token in group.agents for group in self._groups):
            return named
        return [rule for group in self._groups if "*" in group.agents for rule in group.rules]

    def matching_rule(self, agent: str, url: str) -> Rule | None:
        """Return the rule that decides this URL, or None when nothing matches."""

        parts = urlsplit(url)
        path = _normalize(parts.path or "/") + (f"?{_normalize(parts.query)}" if parts.query else "")
        if path == "/robots.txt":
            return None
        best: Rule | None = None
        for rule in self._rules_for(agent):
            if not _compiled(rule.pattern).match(path):
                continue
            if best is None or (len(rule.pattern), rule.allow) > (len(best.pattern), best.allow):
                best = rule
        return best

    def allowed(self, agent: str, url: str) -> bool:
        rule = self.matching_rule(agent, url)
        return rule is None or rule.allow
