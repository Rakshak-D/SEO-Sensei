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


def test_inert_templates_do_not_change_page_observations() -> None:
    active_head = """
      <title>Desktop optics guide</title>
      <meta name="description" content="An active description.">
      <meta property="og:title" content="Optics guide">
      <link rel="alternate" hreflang="en-US" href="/en">
      <script type="application/ld+json">{"@type":"Article"}</script>
    """
    inert_head = """
      <template>
        <title>Card template</title>
        <meta name="description" content="Template description">
        <meta name="robots" content="noindex">
        <meta charset="windows-1252">
        <meta name="viewport" content="width=320">
        <meta property="og:title" content="Template preview">
        <link rel="alternate" hreflang="fr" href="/fr">
        <script type="application/ld+json">{placeholder}</script>
        <template><meta name="robots" content="nofollow"></template>
      </template>
    """
    inert_body = '<template><h4>Card title</h4><img src="/sample.png"><a href="/sample">Sample</a></template>'
    start = '<html lang="en"><head>'
    heading = "</head><body><h1><span>Choosing an</span>"
    end = '<span>optical lens</span></h1><h2>Details</h2><a href="/active">Read more</a><img src="/lens.png" alt="Lens"></body>'
    expected = analyze_html(start + active_head + heading + end, "https://example.com/", fetch())
    actual = analyze_html(
        start + inert_head + active_head + heading + inert_body + end, "https://example.com/", fetch()
    )
    assert actual == expected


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


def test_title_and_textarea_parse_tag_shaped_text_as_text() -> None:
    html = """<!doctype html><html lang="en"><head>
    <title>Compare <i>lens</i> &amp; &amp;lt; <meta name="robots" content="noindex"></title>
    <link rel="canonical" href="https://example.com/">
    </head><body><h1>Optics guide</h1>
    <textarea><h4>Example form value</h4><a href="/draft">Draft</a><img src="/sample.png"></textarea>
    <h2>Details</h2><a href="/actual">Actual link</a><img src="/actual.png" alt="Lens"></body></html>"""
    result = analyze_html(html, "https://example.com/", fetch())
    assert result.metadata.title == 'Compare <i>lens</i> & &lt; <meta name="robots" content="noindex">'
    assert result.metadata.robots_directives == []
    assert result.metadata.canonical_relationship == "valid_same_host"
    assert result.headings.h1 == ["Optics guide"]
    assert result.headings.h2 == ["Details"]
    assert result.headings.hierarchy_jumps == []
    assert result.links.total == 1
    assert result.images.total == 1


def test_unclosed_title_keeps_its_text_at_end_of_input() -> None:
    result = analyze_html("<title>Draft &amp; <h1>example</h1>", "https://example.com/", fetch())
    assert result.metadata.title == "Draft & <h1>example</h1>"
    assert result.headings.h1 == []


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


def test_lexical_counts_preserve_unicode_token_boundaries_and_tie_order() -> None:
    html = "<p>---- L'état L'ÉTAT İSTANBUL İstanbul CAFÉ café 'ab' -- co-op cafe\u0301</p><p>โลก</p>"
    result = analyze_html(html, "https://example.com/", fetch())

    assert result.lexical_signals.visible_word_count == 10
    assert [(term.term, term.count) for term in result.lexical_signals.frequent_terms] == [
        ("café", 2),
        ("i\u0307stanbul", 2),
        ("l'état", 2),
        ("'ab'", 1),
        ("----", 1),
        ("cafe", 1),
        ("co-op", 1),
    ]
    assert check(result, "visible_text").evidence.value == 10


def test_large_repeated_text_retains_exact_counts_and_omits_oversized_terms() -> None:
    html = f"<p>{'x' * 81} {'Solar ' * 100_001}</p>"
    result = analyze_html(html, "https://example.com/", fetch(bytes_read=len(html)))

    assert result.lexical_signals.visible_word_count == 100_002
    assert [(term.term, term.count) for term in result.lexical_signals.frequent_terms] == [("solar", 100_001)]


def test_lexical_word_count_handles_the_configurable_fetch_budget() -> None:
    html = "<p>" + "a " * 1_000_001 + "</p>"
    result = analyze_html(html, "https://example.com/", fetch(bytes_read=len(html)))

    assert result.lexical_signals.visible_word_count == 1_000_001
    assert check(result, "visible_text").evidence.value == 1_000_001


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


def test_canonical_conflict_reports_both_sources_even_after_repeated_html() -> None:
    url = "https://example.com/"
    html = "<head>" + '<link rel="canonical" href="/html-copy">' * 6 + "</head>"
    result = analyze_html(html, url, fetch(), link_headers=('<https://example.com/header-copy>; rel="canonical"',))
    finding = check(result, "canonical")
    assert result.metadata.canonical_relationship == "conflicting"
    assert result.metadata.canonical_resolved is None
    assert finding.status == CheckStatus.FAIL
    assert finding.finding_title == "Resolve conflicting canonical URLs"
    assert "HTML: https://example.com/html-copy" in finding.evidence.observed
    assert "HTTP Link: https://example.com/header-copy" in finding.evidence.observed


def test_link_field_keeps_commas_inside_urls_and_quoted_parameters() -> None:
    url = "https://example.com/"
    field = '</icon>; rel=icon; title="small, square; rel=canonical", </a,b>; REL="CANONICAL"'
    result = analyze_html("<html></html>", url, fetch(), link_headers=(field,))
    assert result.metadata.canonical_relationship == "relative"
    assert result.metadata.canonical_resolved == "https://example.com/a,b"
    assert "HTTP Link: https://example.com/a,b" in check(result, "canonical").evidence.observed


def test_matching_header_and_html_base_targets_are_duplicates() -> None:
    html = '<head><base href="/help/"><link rel="canonical" href="index"></head>'
    header = "<https://EXAMPLE.com:443/help/index>; rel=canonical"
    result = analyze_html(html, "https://example.com/", fetch(), link_headers=(header,))
    assert result.metadata.canonical_relationship == "duplicate"
    assert result.metadata.canonical_resolved == "https://example.com/help/index"
    assert check(result, "canonical").status == CheckStatus.WARNING


def test_out_of_scope_canonicals_do_not_override_a_header_declaration() -> None:
    html = """<head>
      <template><link rel="canonical" href="/template"></template>
      <link rel="canonical" hreflang="en" href="/alternate">
      </head><body><link rel="canonical" href="/body"></body>"""
    header = '<https://example.com/different>; rel=canonical; anchor="/other"'
    ignored = analyze_html(html, "https://example.com/", fetch(), link_headers=(header,))
    assert ignored.metadata.canonical_relationship == "ignored"
    assert check(ignored, "canonical").status == CheckStatus.WARNING
    result = analyze_html(
        html, "https://example.com/", fetch(), link_headers=(header, "<https://example.com/use>; rel=canonical")
    )
    assert result.metadata.canonical_relationship == "valid_same_host"
    assert result.metadata.canonical_resolved == "https://example.com/use"


def test_malformed_canonical_uses_no_resolved_target() -> None:
    for target in ("https://", "#fragment", "https://example.com:invalid/"):
        html = f'<head><link rel="canonical" href="{target}"></head>'
        result = analyze_html(html, "https://example.com/", fetch())
        assert result.metadata.canonical_relationship == "malformed"
        assert result.metadata.canonical_resolved is None
        assert check(result, "canonical").status == CheckStatus.FAIL
