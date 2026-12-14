"""Bounded sitemap parsing that refuses document type and entity declarations."""

from __future__ import annotations

import re
from xml.etree import ElementTree


_DECLARATION = re.compile(r"<!\s*(?:DOCTYPE|ENTITY)", re.IGNORECASE)


def parse_sitemap(text: str, *, limit: int = 2_000) -> tuple[list[str], list[str]]:
    """Return page URLs and child sitemap URLs. Malformed files return nothing."""

    if _DECLARATION.search(text):
        return [], []
    try:
        root = ElementTree.fromstring(text.lstrip("﻿ \t\r\n"))
    except (ElementTree.ParseError, ValueError):
        return [], []
    is_index = root.tag.rsplit("}", 1)[-1].lower() == "sitemapindex"
    found: list[str] = []
    for entry in root:
        for child in entry:
            if child.tag.rsplit("}", 1)[-1].lower() == "loc" and child.text and child.text.strip():
                found.append(child.text.strip()[:2_048])
                break
        if len(found) >= limit:
            break
    return ([], found) if is_index else (found, [])
