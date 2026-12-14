# Deterministic SEO scoring

SEO Sensei uses deterministic scoring model version `1.8`. The score summarizes the fetched evidence for the checks below. Search rankings, current index status, traffic, user experience and rich-result eligibility require separate evidence.

## Categories and weights

| Category | Weight |
| --- | ---: |
| Technical / indexability | 30 |
| Metadata | 20 |
| Headings / content structure | 15 |
| Links | 10 |
| Images | 10 |
| Structured data | 5 |
| Social metadata | 5 |
| HTML signals | 5 |

The eight weights still sum to 100. The score calculation is unchanged from version `1.0`:

1. For each category, sum the applicable check points and maximum points.
2. Divide category points by category maximum. If the category has no applicable checks, use a ratio of `1` so optional page features do not reduce the score.
3. Multiply the ratio by the category weight and round that category contribution to two decimal places.
4. Sum the rounded category contributions, round to the nearest integer, and clamp the result to `0..100`.

Formally, for category `c`, `category_c = round2(weight_c * (sum(points_c) / sum(max_points_c)))`; an empty denominator uses ratio `1`. `overall = clamp(round(sum(category_c)), 0, 100)`, using Python's built-in `round` behavior (ties to even). Checks, weights, and thresholds are deterministic and use no current time, randomness, Gemini output, or network access in the scoring calculation.

## Version 1.8 observations

- A link counts as unreadable only when it has an `href` and gives a screen reader nothing to announce: no text, no `aria-label` or `title`, and no alt text on an image inside it. Earlier versions looked at visible text alone, so a logo link with correct alt text was reported and stayed reported after the suggested fix. Named anchors without an `href` and `href="#"` controls with text are no longer counted. [Accessible name computation](https://www.w3.org/TR/accname-1.2/)
- The score weights, check IDs and response shape are stable. Scores can rise by one or two points on pages with labelled icon links.

## Version 1.7 observations

- Title and textarea contents are read as text with one layer of HTML character reference decoding. Tag-shaped text inside them cannot add robots directives, headings, links or images. A title that reaches the end of the response retains its text. The early charset scan also resumes after these elements close, even if they contain tag-shaped text. [HTML parsing standard](https://html.spec.whatwg.org/multipage/parsing.html#parsing-elements-that-contain-only-text)
- The score weights, check IDs and response shape are stable. The source parser still approximates browser parsing and does not render the page.

## Version 1.6 observations

- Source observations skip HTML template fragments for page metadata, robots, hreflang, headings, anchors, images, text and JSON-LD. Canonical declarations inside templates can still appear as excluded evidence. The mixed-content check continues to count raw source matches. Script-inserted template content and declarative shadow rendering require browser rendering. [HTML template semantics](https://html.spec.whatwg.org/multipage/scripting.html#the-template-element)
- The check IDs, score weights and response shape are stable. The workbench compares audits from the same scoring version so changes in observation rules do not appear as site changes.

## Version 1.5 observations

- Decode the bounded response before analyzing metadata, headings or content. Selection checks for a Unicode byte-order mark, a supported HTTP charset, an early HTML meta declaration or an XML encoding signal. The HTML meta prescan reads up to 1,024 bytes and uses the web encoding labels, including the Windows-1252 interpretation of Latin-1.
- The encoding check earns 1/1 for an explicit supported encoding that decodes without byte replacement. Without a supported declaration, the analysis uses UTF-8 and the check earns 0/1. Invalid byte sequences trigger a review warning and the evidence identifies the loss. The `metadata.charset` field reports the selected explicit encoding when available.
- The fetcher uses a bounded source prescan with a deterministic UTF-8 fallback. Browser locale heuristics, late encoding changes, and full browser or XML parsing are outside this check. [HTML encoding detection](https://html.spec.whatwg.org/multipage/parsing.html#determining-the-character-encoding) · [Encoding labels](https://encoding.spec.whatwg.org/#names-and-labels)
- Visible word counts use Unicode word characters and allow internal apostrophes and hyphens. The report keeps up to ten frequent terms in descending frequency and alphabetical order for ties. Terms longer than 80 Unicode code points after lowercasing are omitted from the frequency list. Their source tokens still contribute to the word count when they contain a word character. Lexical counts allow up to 20 million, the maximum configured fetch size in bytes.

## Version 1.4 observations

- The canonical check uses supported page-level declarations from the fetched HTML head and final HTTP `Link` response fields. Relative HTML targets use the first head base with an href when usable, otherwise the response URL. HTTP targets use the response URL. Canonical attributes meant for alternate content, different-context header anchors, and HTML declarations outside the head are excluded from the preferred-target calculation.
- Distinct valid targets or an invalid declaration fail the check and earn 0/4. Matching duplicates, only excluded declarations, a missing declaration, a relative target or a different-host target raise a review warning and earn 2/4. One usable absolute same-host declaration earns 4/4. For conflict or invalid syntax, the audit leaves the resolved target empty.
- Evidence shows the source and resolved URLs for up to four distinct source-and-target pairs and counts additional observations. Targets are compared by scheme, host, effective port, path and query. The check reads static HTML and response fields. It performs no target fetch and makes no claim about Google's chosen canonical. [Google Search Central canonical guidance](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls) · [RFC 8288](https://www.rfc-editor.org/rfc/rfc8288.html)

## Version 1.3 observations

- The robots check separates Google web directives from restrictions aimed at another crawler. A generic or Googlebot-only `noindex` fails the check and earns 0/5. A matching `none` expands to `noindex` and `nofollow`.
- A crawler-specific indexing restriction outside Google web results or an applicable `nofollow` earns 3/5 and prompts a scope review. `noarchive` remains observable and earns no deduction. Evidence identifies the HTML or header source and its declared scope.
- The fetcher retains individual `X-Robots-Tag` fields for analysis. An unscoped field following a scoped one retains its own scope. Check IDs, weights and response fields are unchanged. The supported directives describe fetched source. Actual bot access, embedding behavior, date-based expiry and current index status require separate verification. [Google Search Central robots directives](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag)

## Version 1.2 observations

- Heading hierarchy uses the sequence of heading elements in the fetched source from H1 through H6. It reports unique downward-level skips, up to 20. Returning to a higher level is allowed. Grouped heading excerpts retain their existing H1–H3 shape.
- JSON-LD blocks must decode as strict JSON objects or arrays. Scalars, non-JSON constants, malformed documents and blocks beyond the decoder's supported nesting depth count as malformed. A parseable block still needs separate schema validation.
- Check IDs, category weights, point rules and API field shapes are stable. Corrected observations can change status and points for affected pages. The bundled fictional example remains a recorded version 1.1 report.

## Version 1.1 changes

- Category weights, existing title/description/visible-text thresholds, and all 23 stable check IDs remain unchanged.
- Finding impact, effort, action-first title, reason, safe snippet, review requirement, actionability, anatomy mapping, exclusions, and priority order are resolved by the single inspectable ruleset in `backend/app/seo/rules.py`. These presentation fields do not change check points or the score.
- The S1-B R1 correction refines those impact classifications without changing score calculation, check statuses, or check points. A final HTTP response outside `200..299` is blocking; a final `2xx` remains non-actionable for the HTTP-status check even if SafeFetcher followed redirects to reach it. A redirect warning is low impact for one or two observed redirects and high impact for three or more. The default configured redirect maximum is three, with configuration permitting up to ten.
- Visible-text finding priority is separate from its scoring thresholds. Zero words remains a failed check with 0/5 points and high impact. One through 99 words remains a warning with 3/5 points and high impact. 100 through 299 words remains a warning with 4/5 points and medium impact. At 300 or more words the check remains pass with 5/5 points and produces no visible-text finding.
- The response now includes a resolved `findings_summary` with raw status totals, actionable count, optional-note count, impact and effort totals, priority IDs, and one plain-language verdict. Existing response fields and status values remain present.
- An image with an empty `alt` attribute is not treated as missing: HTML alone cannot establish whether an empty value is appropriate for that image. Version 1.1 separately reports images with a present non-empty value, a present empty value, and no `alt` attribute. The old `with_alt` and `alt_coverage_percent` fields retain their compatible meaning: an `alt` attribute is present, whether empty or not. When every image has an `alt` attribute but one or more values are empty, `image_alt` changes from the version 1.0 warning and 7/10 points to a version 1.1 pass and 10/10 points. This can raise the overall score by up to three points; it does not claim that the analyzer knows whether any alt text is useful. An optional note explains the uncertainty.
- A missing optional JSON-LD block remains a non-actionable note, not a definite defect. Malformed JSON-LD is still actionable when the existing analyzer reports that condition.

## Checks and thresholds

- Technical/indexability: bounded HTML retrieval, HTTP status, HTTPS, supported HTML content type, redirect count, observed fetch duration, and robots/X-Robots directives. The HTTP-status score/status rule is unchanged: `2xx` passes, `3xx` warns, and `4xx/5xx` fails. Impact policy treats any final non-`2xx` response as blocking. A successful final `2xx` reached after a redirect is not blocking; any redirect-count finding is classified separately.
- Metadata: title presence and length, description presence and length, and canonical URL structure. Existing warning thresholds remain below 30 or above 60 title characters and below 50 or above 160 description characters. These are analyzer heuristics, not search-result display guarantees.
- Headings/content: H1 structure, heading-level jumps, and approximate visible-word count. The existing scoring boundaries remain `0`, `1..99`, `100..299`, and `300+` words, with the score/status behavior described above. These are bounded review heuristics, not universal content requirements. A short page may be appropriate for its purpose; the finding asks whether visitors get the context they need, and does not recommend a target word count.
- Links: internal-link presence, empty/placeholder anchor text, and link relationship attributes. `nofollow`, `sponsored`, or `ugc` alone are not treated as an actionable problem.
- Images: image count, legacy attribute-presence coverage, empty-attribute count, and missing-attribute count. Only missing `alt` attributes can create an image action. A human must determine whether an image conveys information; no decorative intent is inferred.
- Structured data: JSON-LD presence and parseability. This analyzer does not determine rich-result eligibility.
- Social metadata: Open Graph and X card metadata. These fields describe sharing previews and remain low-weight checks.
- HTML signals: language, viewport, and character-encoding declarations.

## Findings and verdicts

The same deterministic resolver derives raw passes, warnings, failures, and not-applicable checks; actionable findings; optional notes and explicit exclusions; impact/effort totals; the prioritized check IDs; and the verdict. Actionable findings are ordered by impact (`blocking`, `high`, `medium`, `low`), then effort (`quick`, `moderate`, `larger_job`), then original analyzer order. A warning or failure that is not actionable has an explicit exclusion reason.

The headline uses these rules: a blocking condition names the observed condition; otherwise any high-impact finding leads with the total actionable count and top high-priority issue; medium/low-only results say how many small fixes remain; zero actionable findings use `Nothing to fix in these checks.` This verdict does not claim Google has indexed, excluded, ranked, or processed a page.

The R1 boundary tests use final HTTP statuses `200`, `204`, `301`, `302`, `307`, `404`, and `500`, plus one redirect ending in `200`. Redirect counts `0`, `1`, `2`, `3`, the default configured maximum, and the metadata-supported maximum of `10` are tested. Visible-word inputs are generated from HTML and checked at exact counts `0`, `1`, `99`, `100`, `299`, and `300`. These priority changes do not alter score points or existing check statuses; the legacy score comparisons above therefore remain applicable.

The analyzer consumes bounded HTML and fetch metadata provided by the existing SafeFetcher. It performs no additional network or AI calls. Identical HTML, final URL, and fetch metadata produce identical scores and findings.

## Score comparison against version 1.0

Baseline values were recomputed in-process from the exact `origin/main` version 1.0 engine and models, then compared with version 1.1 using the same HTML bytes, URL, and controlled fetch metadata (`200`, `text/html`, exact byte length, zero redirects, and `0.25` seconds). Input SHA-256 values identify the exact files. The three files under `tests/fixtures/` are every checked-in HTML engine test fixture; the Northstar row is the existing UI sample used for compatibility verification.

| Input | SHA-256 | Score 1.0 | Score 1.1 | Difference | Reason |
| --- | --- | ---: | ---: | ---: | --- |
| `tests/fixtures/basic.html` | `919dc92cf04f343480cd4450cc3172cff2546299db3659714950fc5645977c48` | 84 | 84 | 0 | Existing applicable check points and weights are unchanged. |
| `tests/fixtures/hostile.html` | `e1b31c59cbee32677e0ad709454fce54673cea8f4e6b1c7ac4ec61bd1b1b6055` | 67 | 67 | 0 | Existing applicable check points and weights are unchanged. |
| `tests/fixtures/weak.html` | `9ad98243a038102990292ea96b8b71bf326be53c97a060c3f6ab15dcb27dc27d` | 55 | 55 | 0 | Existing applicable check points and weights are unchanged; its image has a missing attribute, not an empty one. |
| `web/public/fixtures/northstar-solar.html` (existing UI sample) | `6b68d41c5b9ac1de0f529d5441add8dadd838ab1572543622da4143adc79faae` | 90 | 90 | 0 | Existing applicable check points and weights are unchanged. |

For each row, all eight per-category contributions are identical between versions: basic `30, 16, 13, 5, 10, 3, 2, 5`; hostile `30, 8, 7, 5, 10, 3, 2, 2`; weak `30, 7, 7, 3.75, 0, 3, 2, 2`; Northstar `25, 18, 14, 10, 10, 5, 2.5, 5` (in the category order shown above). Each analysis retains the same 23 check IDs and statuses for these inputs. The version label and additive findings fields change; the numeric outputs above do not.

The status comparison was made against every stable check ID. `pass` means the ID is not in that input's warning, failure, or not-applicable set.

| Input | Warnings | Failures | Not applicable |
| --- | --- | --- | --- |
| Basic | `title`, `meta_description`, `visible_text`, `internal_links`, `json_ld`, `open_graph`, `twitter_metadata` | None | `link_relationships`, `image_alt` |
| Hostile | `title`, `canonical`, `visible_text`, `internal_links`, `json_ld`, `open_graph`, `twitter_metadata`, `html_lang`, `viewport`, `charset` | `meta_description`, `h1_structure` | `link_relationships`, `image_alt` |
| Weak | `title`, `canonical`, `visible_text`, `internal_links`, `anchor_text`, `json_ld`, `open_graph`, `twitter_metadata`, `html_lang`, `viewport`, `charset` | `meta_description`, `h1_structure`, `image_alt` | `link_relationships` |
| Northstar UI sample | `canonical`, `visible_text`, `open_graph`, `twitter_metadata` | `robots_directives` | `link_relationships` |

Version 1.1 behavior for an empty `alt` value is covered separately by deterministic engine tests because none of the checked-in input files has an empty-only image case. In that case, `image_alt` is `pass` and earns 10/10 points, while the optional note preserves the distinction between an observed empty attribute and the unknown intent behind it. The test also verifies that the score and finding summary are identical for repeated identical input.

## Limitations

The score does not measure Core Web Vitals, Lighthouse performance, mobile usability, backlinks, authority, rankings, traffic, search intent, topic coverage, rendered client-side content, or rich-result eligibility. HTTP fetch duration is one observed request and does not establish ongoing performance or its cause. Recommendations are bounded observations; snippet templates that depend on page intent are explicitly marked for human review.
