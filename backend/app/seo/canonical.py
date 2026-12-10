"""Source-level canonical observations from HTML and HTTP Link fields."""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass
from urllib.parse import SplitResult, urljoin, urlsplit

from .models import CanonicalRelationship


_LINK_TOKEN = re.compile(r'<[^<>]*>|"(?:[^"\\]|\\.)*"|[^<",]+|[<",]')
_LINK_TARGET = re.compile(r"^\s*<([^>]*)>(.*)$", re.DOTALL)
_LINK_PARAMETER = re.compile(r'\s*;\s*([!#$%&\'*+.^_`|~0-9a-zA-Z-]+)(?:\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s"]+)))?')
_ALTERNATE_PARAMETERS = frozenset({"hreflang", "lang", "media", "type"})
_INVALID_URL_CHARACTERS = re.compile(r'[\x00-\x20\x7f<>"\\]')


@dataclass(frozen=True)
class CanonicalObservation:
    relationship: CanonicalRelationship
    evidence: str
    raw: str | None = None
    resolved: str | None = None


def _link_values(field: str) -> Iterator[str]:
    start = 0
    for token in _LINK_TOKEN.finditer(field):
        if token.group() == ",":
            yield field[start : token.start()]
            start = token.end()
    yield field[start:]


def _header_canonicals(fields: tuple[str, ...]) -> Iterator[tuple[str, bool]]:
    for field in fields:
        for value in _link_values(field):
            match = _LINK_TARGET.fullmatch(value)
            if match is None:
                continue
            target, parameters = match.groups()
            position = 0
            parsed: dict[str, str] = {}
            while (parameter := _LINK_PARAMETER.match(parameters, position)) is not None:
                name, quoted, token = parameter.groups()
                parsed.setdefault(name.lower(), re.sub(r"\\(.)", r"\1", quoted) if quoted is not None else token or "")
                position = parameter.end()
            if "canonical" in parsed.get("rel", "").lower().split():
                usable = not parameters[position:].strip() and not (
                    parsed.keys() & (_ALTERNATE_PARAMETERS | {"anchor"})
                )
                yield target, usable


def _resolve(target: str, base: str) -> tuple[str, SplitResult] | None:
    if not target or len(target) > 2_048 or "#" in target or _INVALID_URL_CHARACTERS.search(target):
        return None
    try:
        raw = urlsplit(target)
        if raw.scheme and not raw.netloc:
            return None
        resolved = urljoin(base, target)
        parsed = urlsplit(resolved)
        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username is not None
            or len(resolved) > 2_048
        ):
            return None
        if parsed.port == 0:
            return None
        return resolved, parsed
    except ValueError:
        return None


def _target_key(url: SplitResult) -> tuple[str, str | None, int, str, str]:
    return url.scheme, url.hostname, url.port or (443 if url.scheme == "https" else 80), url.path or "/", url.query


def inspect_canonicals(
    html_links: list[tuple[str, bool]], link_headers: tuple[str, ...], final_url: str, base_href: str | None
) -> CanonicalObservation:
    base = _resolve(base_href or "", final_url)
    html_base = base[0] if base else final_url
    targets: dict[tuple[str, str | None, int, str, str], tuple[str, str, SplitResult]] = {}
    evidence: list[str] = []
    displayed: set[tuple[str, tuple[str, str | None, int, str, str]]] = set()
    valid_count = invalid_count = ignored_count = 0

    for source, declarations, resolution_base in (
        ("HTML", iter(html_links), html_base),
        ("HTTP Link", _header_canonicals(link_headers), final_url),
    ):
        for target, usable in declarations:
            if not usable:
                ignored_count += 1
                continue
            parsed = _resolve(target, resolution_base)
            if parsed is None:
                invalid_count += 1
                continue
            resolved, parts = parsed
            valid_count += 1
            key = _target_key(parts)
            targets.setdefault(key, (target, resolved, parts))
            identity = (source, key)
            if len(evidence) < 4 and identity not in displayed:
                displayed.add(identity)
                excerpt = resolved if len(resolved) <= 380 else f"{resolved[:377]}..."
                evidence.append(f"{source}: {excerpt}")

    if valid_count > len(displayed):
        evidence.append(f"{valid_count - len(displayed)} additional valid declarations")
    if invalid_count:
        evidence.append(f"{invalid_count} declarations with invalid URLs")
    if ignored_count:
        evidence.append(f"Ignored {ignored_count} out-of-scope or qualified declarations")
    observed = " | ".join(evidence) or "No canonical declaration was found in the HTML or response Link headers."

    if len(targets) > 1:
        return CanonicalObservation("conflicting", observed)
    if invalid_count:
        return CanonicalObservation("malformed", observed)
    if not targets:
        return CanonicalObservation("ignored" if ignored_count else "missing", observed)

    target, resolved, parts = next(iter(targets.values()))
    if valid_count > 1:
        relationship: CanonicalRelationship = "duplicate"
    elif parts.hostname != urlsplit(final_url).hostname:
        relationship = "valid_other_host"
    elif not urlsplit(target).scheme:
        relationship = "relative"
    else:
        relationship = "valid_same_host"
    return CanonicalObservation(relationship, observed, target, resolved)
