"""What the extension may ask for, hold and do. web/e2e/extension.spec.ts installs and uses it."""

from __future__ import annotations

import json
import re
from pathlib import Path

from backend.app.seo import rules
from backend.app.site.wording import PAGE_ISSUES


FRONTEND = Path(__file__).parents[1] / "frontend"
SOURCE = "\n".join(
    path.read_text(encoding="utf-8") for path in sorted(FRONTEND.iterdir()) if path.suffix in {".js", ".html"}
)


def test_manifest_asks_only_for_the_open_tab_and_storage() -> None:
    manifest = json.loads((FRONTEND / "manifest.json").read_text(encoding="utf-8"))
    assert sorted(manifest["permissions"]) == ["activeTab", "scripting", "storage"]
    # Without these, Chrome shows no "read your data on all websites" warning.
    assert not {"host_permissions", "optional_host_permissions", "content_scripts", "background"} & manifest.keys()
    assert "externally_connectable" not in manifest and "web_accessible_resources" not in manifest
    assert "script-src 'self'" in manifest["content_security_policy"]["extension_pages"]
    files = [*manifest["icons"].values(), *manifest["action"]["default_icon"].values(), manifest["options_page"]]
    assert all((FRONTEND / file).is_file() for file in [*files, manifest["action"]["default_popup"]])


def test_extension_holds_no_server_credential() -> None:
    assert not re.search(r"authorization|bearer|password=|csrf", SOURCE, re.IGNORECASE)
    assert ":8000" not in SOURCE
    # The token that version 1 stored is erased and never read.
    assert re.findall(r"[^;\n]*seoSenseiApiConfig[^;\n]*", SOURCE) == [
        'export const forgetOldToken = () => chrome.storage.local.remove("seoSenseiApiConfig")'
    ]


def test_page_text_cannot_become_markup_or_code() -> None:
    for unsafe in ("innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "new Function", "eval("):
        assert unsafe not in SOURCE
    assert not re.search(r"<script(?![^>]*\bsrc=)", SOURCE)
    assert not re.search(r"\son[a-z]+=\"", SOURCE)


def test_only_the_open_page_and_the_app_are_fetched() -> None:
    assert re.findall(r"fetch\(([^,]+),", SOURCE) == ['origin + "/release"', "`${origin}/favicon.svg`", "location.href"]
    assert 'credentials: "omit"' in (FRONTEND / "inspect.js").read_text(encoding="utf-8")


def test_wording_and_thresholds_match_the_full_report() -> None:
    script = (FRONTEND / "rules.js").read_text(encoding="utf-8")
    limits = dict(re.findall(r"(\w+): (\d+)", script[script.index("LIMITS") : script.index("IMPACT")]))
    assert {name: int(value) for name, value in limits.items()} == {
        "titleShort": rules.TITLE_SHORT,
        "titleLong": rules.TITLE_LONG,
        "descriptionShort": rules.DESCRIPTION_SHORT,
        "descriptionLong": rules.DESCRIPTION_LONG,
        "fewWords": rules.VISIBLE_WORD_WARNING,
    }
    titles = set(re.findall(r'add\("\w+", "\w+", "([^"]+)"', script))
    only_here = {
        "Signed-out visitors get an error",
        "Signed-out visitors are sent elsewhere",
        "This page arrives almost empty",
        "This page tells Google to stay away",
        "Another address is shown instead",
    }
    assert titles - only_here <= {wording.title for wording in PAGE_ISSUES.values()}
    assert len(titles) > 15
