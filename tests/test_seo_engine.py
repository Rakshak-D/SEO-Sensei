from __future__ import annotations

from backend.app.seo.engine import analyze_html
from backend.app.seo.models import CheckStatus, FetchMetadata


def fetch(**overrides) -> FetchMetadata:
    values = {
        "requested_url": "https://example.com/",
        "final_url": "https://example.com/",
        "status_code": 200,
        "content_type": "text/html",
        "content_length": 500,
        "bytes_read": 500,
        "redirect_count": 0,
        "elapsed_time": 0.2,
    }
    values.update(overrides)
    return FetchMetadata(**values)


def check(result, check_id: str):
    return next(item for item in result.checks if item.id == check_id)


def test_metadata_and_transport_checks_are_deterministic() -> None:
    html = """<html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width'>
    <title>A useful title for a documented page</title>
    <meta name='description' content='A useful description that is long enough to be meaningful for this test page.'>
    <link rel='canonical' href='/guide'><meta name='robots' content='index, follow'>
    </head><body><h1>Guide</h1><h2>Details</h2><p>Content about a useful guide for visitors.</p></body></html>"""
    result = analyze_html(html, "https://example.com/guide", fetch())
    again = analyze_html(html, "https://example.com/guide", fetch())
    assert result.deterministic_score == again.deterministic_score
    assert result.metadata.title == "A useful title for a documented page"
    assert result.metadata.canonical_relationship == "relative"
    assert check(result, "title").status == CheckStatus.PASS
    assert check(result, "https").status == CheckStatus.PASS


def test_missing_short_and_long_metadata_is_reported() -> None:
    short = analyze_html(
        "<html><head><title>x</title><meta name='description' content='x'></head></html>",
        "https://example.com",
        fetch(),
    )
    assert check(short, "title").status == CheckStatus.WARNING
    assert check(short, "meta_description").status == CheckStatus.WARNING
    missing = analyze_html("<html><body></body></html>", "https://example.com", fetch())
    assert check(missing, "title").status == CheckStatus.FAIL
    assert check(missing, "meta_description").status == CheckStatus.FAIL
    long_page = analyze_html(
        f"<title>{'T' * 70}</title><meta name='description' content={'D' * 180!r}>",
        "https://example.com",
        fetch(),
    )
    assert check(long_page, "title").status == CheckStatus.WARNING
    assert check(long_page, "meta_description").status == CheckStatus.WARNING


def test_headings_images_links_and_social_signals() -> None:
    html = """<html><head><meta property='og:title' content='OG'><meta name='twitter:card' content='summary'>
    <link rel='alternate' hreflang='en-US' href='/en'><link rel='alternate' hreflang='bad_value' href='/bad'>
    </head><body><h1></h1><h3>Skipped</h3><img src='/a.png' alt='A'><img src='/b.png' alt=''>
    <a href='/inside'>Read this</a><a href='https://other.test' rel='nofollow sponsored ugc'></a></body></html>"""
    result = analyze_html(html, "https://example.com/", fetch())
    assert result.headings.empty_heading_count == 1
    assert result.headings.hierarchy_jumps == ["h1 to h3"]
    assert result.images.missing_alt == 0
    assert result.images.empty_alt == 1
    assert result.links.internal == 1
    assert result.links.external == 1
    assert result.links.empty_anchors == 1
    assert (result.links.nofollow, result.links.sponsored, result.links.ugc) == (1, 1, 1)
    assert len(result.hreflang.links) == 1
    assert result.hreflang.malformed_count == 1


def test_structured_data_robots_text_and_mixed_content() -> None:
    html = """<html><head><meta name='robots' content='noindex, nofollow'><script type='application/ld+json'>{"@type":"Article"}</script>
    <script type='application/ld+json'>{bad}</script></head><body><p>alpha alpha alpha useful content.</p>
    <img src='http://cdn.test/image.png'></body></html>"""
    result = analyze_html(html, "https://example.com/", fetch(x_robots_tag="noarchive"))
    assert set(result.metadata.robots_directives) == {"noindex", "nofollow", "noarchive"}
    assert result.structured_data.valid_blocks == 1
    assert result.structured_data.malformed_blocks == 1
    assert result.structured_data.types == ["Article"]
    assert result.lexical_signals.visible_word_count >= 4
    assert result.lexical_signals.frequent_terms[0].term == "alpha"
    assert result.metadata.mixed_content_reference_count == 1


def test_canonical_variants_and_score_bounds() -> None:
    malformed = analyze_html("<link rel='canonical' href='javascript:alert(1)'>", "https://example.com", fetch())
    assert malformed.metadata.canonical_relationship == "malformed"
    other = analyze_html("<link rel='canonical' href='https://other.test/page'>", "https://example.com", fetch())
    assert other.metadata.canonical_relationship == "valid_other_host"
    empty = analyze_html("", "https://example.com", fetch())
    assert 0 <= empty.deterministic_score.overall_score <= 100
    assert "meta_keywords" not in empty.model_dump()
    assert "suggested_keywords" not in empty.model_dump()


def test_json_ld_reports_invalid_blocks_and_keeps_valid_neighbors() -> None:
    blocks = [
        "false",
        "null",
        '{"@type":"Invalid","count":NaN}',
        '[null,{"@type":["Article","Article"],"nested":{"@type":"Person"}}]',
    ]
    html = "".join(f'<script type="application/ld+json">{block}</script>' for block in blocks)
    result = analyze_html(html, "https://example.com/", fetch())
    assert result.structured_data.block_count == 4
    assert result.structured_data.malformed_blocks == 3
    assert result.structured_data.valid_blocks == 1
    assert result.structured_data.types == ["Article", "Person"]
    assert check(result, "json_ld").status == CheckStatus.FAIL


def test_heading_hierarchy_uses_document_order_through_h6() -> None:
    html = "<h1>Start</h1><h3>Deep</h3><h2>Next</h2><h4>Deeper</h4><h5>Detail</h5><h6>Final</h6>"
    result = analyze_html(html, "https://example.com/", fetch())
    assert result.headings.hierarchy_jumps == ["h1 to h3", "h2 to h4"]
    assert check(result, "heading_hierarchy").status == CheckStatus.WARNING

    html = "<h1>Start</h1><h2>Section</h2><h3>Detail</h3><h2>Next section</h2>"
    result = analyze_html(html, "https://example.com/", fetch())
    assert result.headings.hierarchy_jumps == []
    assert check(result, "heading_hierarchy").status == CheckStatus.PASS


def test_news_and_other_crawler_directives_are_scoped() -> None:
    html = '<meta name="GOOGLEBOT-News" content="none">'
    result = analyze_html(
        html, "https://example.com/", fetch(), robots_headers=("otherbot: noindex, nofollow", "max-snippet:50")
    )
    robots = check(result, "robots_directives")
    assert result.metadata.robots_directives == ["max-snippet"]
    assert robots.status == CheckStatus.WARNING
    assert robots.finding_title == "Review crawler-specific indexing restrictions"
    assert "HTML meta (googlebot-news): none" in robots.evidence.observed
    assert "X-Robots-Tag (otherbot): noindex, nofollow" in robots.evidence.observed


def test_unscoped_header_keeps_its_scope_after_a_separate_scoped_field() -> None:
    result = analyze_html("", "https://example.com/", fetch(), robots_headers=("otherbot: nofollow", "NONE"))
    robots = check(result, "robots_directives")
    assert robots.status == CheckStatus.FAIL
    assert result.metadata.robots_directives == ["noindex", "nofollow"]
    assert "X-Robots-Tag (all crawlers): none" in robots.evidence.observed


def test_googlebot_only_noindex_cannot_be_overridden_by_generic_index() -> None:
    html = '<meta name="robots" content="index, follow"><meta name="googlebot" content="noindex">'
    result = analyze_html(html, "https://example.com/", fetch())
    robots = check(result, "robots_directives")
    assert robots.status == CheckStatus.FAIL
    assert "HTML meta (googlebot): noindex" in robots.evidence.observed


def test_unrecognized_directive_content_does_not_become_a_noindex() -> None:
    result = analyze_html(
        '<meta name="robots" content="arbitrary words noindex">',
        "https://example.com/",
        fetch(x_robots_tag="unavailable_after: Wed, 25 Jun 2030 15:00:00 PST"),
    )
    assert check(result, "robots_directives").status == CheckStatus.PASS
    assert result.metadata.robots_directives == ["unavailable_after"]
