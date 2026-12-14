"""Plain-language wording for every issue a report can list.

Each entry answers what is wrong, why it matters, how to fix it and how to tell
that the fix worked. The single-page engine keeps its own precise wording; this
is the version written for someone who has never worked on search before.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from ..seo.rules import Impact


@dataclass(frozen=True)
class Wording:
    title: str
    why: str
    fix: str
    verify: str


_PUBLISH = "Publish the change, then use “Check again” here. "

SITE_ISSUES: dict[str, Wording] = {
    "noindex": Wording(
        "Pages that tell Google to stay away",
        "These pages contain a “noindex” instruction. However good they are, they won’t appear in search results. "
        "That’s right for a basket or login page, and wrong for anything you want people to find.",
        "Remove the noindex instruction from each page people should find. In a site builder, look for a page setting "
        "such as “hide from search engines” and switch it off. If hiding a page is deliberate, ignore this issue.",
        _PUBLISH + "The instruction should be gone. Google acts on it the next time it visits, which can take days.",
    ),
    "robots_txt": Wording(
        "Pages your robots.txt file blocks",
        "Your own pages link to these addresses, but a file called robots.txt tells search engines not to open them.",
        "If these pages should be found, remove or narrow the rule shown beside each one. If they’re private, "
        "robots.txt is the wrong tool: a blocked address can still appear in results, without its content. Use a "
        "login instead.",
        _PUBLISH + "The page should open normally.",
    ),
    "needs_javascript": Wording(
        "Pages that arrive almost empty",
        "The server sends nearly no text for these pages and relies on scripts to fill them in. This check, several AI "
        "assistants and some search engines don’t run those scripts, so they see a blank page.",
        "Have the text, headings and links included in the page when it’s first sent. Developers call this server-side "
        "rendering or static generation, and most frameworks have a setting for it.",
        _PUBLISH + "It should count the words you see in your browser.",
    ),
    "canonical_target": Wording(
        "Pages that point Google to a page it can’t use",
        "Each of these pages says another address is the “real” version (its canonical). That other address can’t "
        "appear in search, so neither one will.",
        "Change the canonical address on each page to a working page, or to the page itself.",
        _PUBLISH + "The address it points to should be open to search engines.",
    ),
    "broken_links": Wording(
        "Links that lead to an error page",
        "Visitors who click these links hit a dead end, and search engines stop following them.",
        "Change each link to a page that works. If the page moved, set up a redirect from the old address. Where a "
        "similar page exists, it’s suggested beside the broken one.",
        _PUBLISH + "It reopens the pages with the broken link and the address it goes to.",
    ),
    "redirect_links": Wording(
        "Links that go through an old address",
        "These links still work, but they send visitors to an old address that forwards them on. Each detour makes the "
        "page a little slower.",
        "Replace the old address with the new one wherever it’s linked.",
        _PUBLISH + "The links should go straight to the final address.",
    ),
    "orphans": Wording(
        "Pages nothing links to",
        "These pages are in your sitemap, but none of the pages we read links to them. Visitors can’t click their way "
        "there, and search engines take the missing links as a sign the page matters little.",
        "Add a link from the page people would be on just before they need this one. If a page is retired, remove it "
        "from the sitemap too.",
        "This depends on every other page, so check the whole website again after you add the links.",
    ),
    "deep_pages": Wording(
        "Pages buried too many clicks away",
        "It takes four or more clicks from your start page to reach these. Fewer visitors get that far, and search "
        "engines visit distant pages less often.",
        "Link to them from a page closer to the start, such as a section page or your menu.",
        "This depends on every other page, so check the whole website again after you add the links.",
    ),
    "no_sitemap": Wording(
        "No sitemap",
        "A sitemap is a file that lists your pages for search engines. Without one, pages that few others link to are "
        "easy to miss.",
        "Most site builders and SEO plugins can create one for you. Put it at /sitemap.xml and name it in robots.txt.",
        "Open /sitemap.xml on your site to see that it’s there, then check the whole website again.",
    ),
    "sitemap_stale": Wording(
        "Sitemap entries that don’t work",
        "Your sitemap, the list of pages you give search engines, includes addresses that fail, forward elsewhere or "
        "name another page as the real one.",
        "Regenerate the sitemap so it lists only working, final addresses.",
        _PUBLISH + "Those addresses should be gone from the sitemap.",
    ),
    "sitemap_missing": Wording(
        "Pages missing from your sitemap",
        "Visitors can reach these pages, but the list you give search engines leaves them out.",
        "Add them to the sitemap, or find out why the tool that builds it skips them.",
        "Check the whole website again after the sitemap is updated.",
    ),
    "duplicate_title": Wording(
        "Pages that share the same title",
        "The title is the headline people see in search results. When several pages share one, nobody can tell them "
        "apart, and Google has to guess which to show.",
        "Give each page a title that names what’s different about it: the place, product, date or task.",
        _PUBLISH + "Each title should be different.",
    ),
    "duplicate_description": Wording(
        "Pages that share the same description",
        "The description is the text under your headline in search results. Shared by several pages, it describes none "
        "of them.",
        "Write one or two sentences for each page about what a visitor gets there.",
        _PUBLISH + "Each description should be different.",
    ),
    "near_duplicates": Wording(
        "Pages that are almost identical",
        "The main text of these pages is nearly the same, so they compete with each other for the same searches.",
        "Keep the better page and redirect the other to it, or rewrite each one around what only it covers.",
        _PUBLISH + "The pages should no longer match.",
    ),
}

# Keyed by the single-page engine's finding title.
PAGE_ISSUES: dict[str, Wording] = {
    "Write a page title": Wording(
        "No page title",
        "The title is the headline people see in search results and on the browser tab. Without one, search engines "
        "make it up.",
        "Add a title that says what the page is, in about 30 to 60 characters.",
        _PUBLISH + "The title should appear in the page’s search preview.",
    ),
    "Make the page title more descriptive": Wording(
        "Page title is very short",
        "The title is the headline people see in search results. This short, it rarely tells them what the page holds.",
        "Add the detail someone would search for: the product, place or task, then your name.",
        _PUBLISH + "The new title should appear in the page’s search preview.",
    ),
    "Review the page title for repetition": Wording(
        "Page title is very long",
        "Search results have room for roughly 60 characters. The rest is usually cut off.",
        "Put the words that set this page apart first, and cut anything repeated on every page.",
        _PUBLISH + "The new title should fit in the page’s search preview.",
    ),
    "Add a page description": Wording(
        "No page description",
        "The description is the text under your headline in search results. Without one, the search engine picks a "
        "passage for you, and it may not be a good one.",
        "Write one or two sentences, about 80 to 155 characters, on what a visitor gets from the page.",
        _PUBLISH + "Your text should appear in the page’s search preview.",
    ),
    "Make the page description more useful": Wording(
        "Page description is very short",
        "The description is your chance to say why someone should click. Most of that space is unused.",
        "Say what the visitor gets from the page, in about 80 to 155 characters.",
        _PUBLISH + "The new text should appear in the page’s search preview.",
    ),
    "Review the page description for repetition": Wording(
        "Page description is very long",
        "Search results show roughly the first 155 characters. The rest is usually cut off.",
        "Put the most useful part first and trim the rest.",
        _PUBLISH + "The new text should fit in the page’s search preview.",
    ),
    "Add one main heading (H1)": Wording(
        "No main heading",
        "The main heading, called an H1, tells visitors and search engines what the page is about. This page has none.",
        "Make the visible headline of the page an H1. In most editors that’s the “Heading 1” style.",
        _PUBLISH + "It should find exactly one main heading.",
    ),
    "Choose one main heading": Wording(
        "More than one main heading",
        "Several headings are marked as the most important one, so it’s unclear what the page is mainly about. It’s a "
        "small thing, and easy to tidy.",
        "Keep the one that names the page as Heading 1 and change the others to Heading 2.",
        _PUBLISH + "It should find exactly one main heading.",
    ),
    "Give empty headings useful text": Wording(
        "Headings with no text",
        "The page has heading tags with nothing in them. Screen readers announce them, and search engines get nothing "
        "from them. They’re often left behind by an editor.",
        "Delete the empty headings, or give them text.",
        _PUBLISH + "No empty headings should be left.",
    ),
    "Put headings in a clear order": Wording(
        "Headings that skip a level",
        "The headings jump, for example from Heading 2 to Heading 4. People using a screen reader rely on the order to "
        "find their way around.",
        "Use Heading 2 for sections and Heading 3 inside them. Don’t choose a level for how it looks.",
        _PUBLISH + "The outline should have no gaps.",
    ),
    "Check images without alt text": Wording(
        "Images with no description",
        "Alt text describes an image to people who can’t see it and to search engines. These images have none.",
        "Describe what each image shows, in a short phrase. If an image is only decoration, give it empty alt text "
        '(alt="").',
        _PUBLISH + "Every image should have alt text, even if it’s empty.",
    ),
    "Review the canonical URL": Wording(
        "Preferred address not stated",
        "A page can often be opened at several addresses. A “canonical” link tells search engines which one to show. "
        "Without it they choose, and usually choose well, so this is a tidy-up and not an emergency.",
        "Add a canonical link to each page, naming its own full address. Most SEO plugins do this for you.",
        _PUBLISH + "The preferred address should match the page’s address.",
    ),
    "Resolve conflicting canonical URLs": Wording(
        "Two different preferred addresses",
        "The page names more than one address as its “canonical”, or real, version. Search engines may ignore them all.",
        "Keep one canonical link. Look for a theme and a plugin that both add one.",
        _PUBLISH + "It should find one preferred address.",
    ),
    "Consolidate repeated canonical declarations": Wording(
        "Preferred address stated twice",
        "The same canonical address is declared more than once. It works today, and can break when only one is updated.",
        "Remove the extra canonical link.",
        _PUBLISH + "It should find one declaration.",
    ),
    "Place the canonical in the page head or response headers": Wording(
        "Preferred address is in the wrong place",
        "The canonical link isn’t in the part of the page where search engines look for it, so they’ll ignore it.",
        "Move the canonical link into the page’s <head>.",
        _PUBLISH + "The preferred address should be recognised.",
    ),
    "Correct the canonical URL": Wording(
        "Preferred address is broken",
        "The canonical link doesn’t contain a usable web address.",
        "Replace it with the page’s full address, starting with https://.",
        _PUBLISH + "The preferred address should match the page’s address.",
    ),
    "Add useful page context": Wording(
        "No text on the page",
        "Search engines have nothing to read here, so they can’t tell what the page is about.",
        "Add text that says what the page is for. Text inside an image doesn’t count.",
        _PUBLISH + "It should count the words you added.",
    ),
    "Check whether this short page needs more context": Wording(
        "Very little text on the page",
        "There’s almost nothing to read here. That can be fine for a contact page, and a problem for a page you want "
        "found.",
        "Ask what someone arriving here wants to know, and answer it. Don’t add words only to make it longer.",
        _PUBLISH + "It should count the words you added.",
    ),
    "Check that the page answers its visitors' main question": Wording(
        "Short pages worth a second look",
        "These pages don’t say much. Short can be right, so this is a prompt to look and not a fault.",
        "Check that each page answers what its visitor came for. If it does, ignore this.",
        "There’s no target length. You decide when the page says enough.",
    ),
    "Add useful links to related pages": Wording(
        "Page with no links to the rest of your site",
        "Visitors and search engines can arrive here but have nowhere to go next.",
        "Link to one or two related pages from the text.",
        _PUBLISH + "It should find the new links.",
    ),
    "Make link text clear": Wording(
        "Links with no readable text",
        "Some links are only an icon or an image with no description, so screen readers and search engines can’t tell "
        "where they go.",
        "Add text to the link, alt text to the image inside it, or an aria-label.",
        _PUBLISH + "Every link should have readable text.",
    ),
    "Fix malformed structured data": Wording(
        "Structured data with errors",
        "Structured data is code that can earn extras in results, such as prices or ratings. This block can’t be read, "
        "so search engines skip it.",
        "Correct the JSON. A missing comma or quote is the usual cause. Google’s Rich Results Test points to the line.",
        _PUBLISH + "The code should read without errors.",
    ),
    "Add useful social sharing details": Wording(
        "Incomplete preview when shared",
        "When someone shares this page in a chat or on social media, the card may lack its title, text or picture.",
        "Add the four Open Graph tags: title, description, image and address. Most SEO plugins have fields for them.",
        _PUBLISH + "The sharing preview on the page report should look right.",
    ),
    "Add useful X sharing details": Wording(
        "Incomplete preview on X",
        "X has its own preview tags and falls back to the general ones. This only matters if people share you there.",
        "Add a twitter:card tag. If the general sharing preview is complete, that’s usually enough.",
        _PUBLISH + "The tags should be found.",
    ),
    "Declare the page language": Wording(
        "Language not stated",
        "Screen readers use this to pronounce the page, and browsers use it to offer a translation. Right now they "
        "have to guess.",
        'Add the language to the first tag of the page, for example <html lang="en">.',
        _PUBLISH + "The language should be listed on the page report.",
    ),
    "Add a viewport declaration": Wording(
        "Not set up for phones",
        "Without a viewport setting, phones show a shrunken desktop page that people have to pinch to read.",
        "Add the line of code below inside the page’s <head>.",
        _PUBLISH + "Open the page on your phone too.",
    ),
    "Verify the document encoding": Wording(
        "Text encoding is unclear",
        "The page doesn’t clearly say how its characters are stored, which can turn accents and quotes into odd symbols.",
        "Save the page as UTF-8 and say so with the line of code below.",
        _PUBLISH + "Accents and symbols should display correctly.",
    ),
    "Serve the page over HTTPS": Wording(
        "Page isn’t secure",
        "The address starts with http, so browsers mark the page “Not secure” and anyone on the network can read it.",
        "Turn on HTTPS with your host. It’s usually free. Then redirect the http address to the https one.",
        _PUBLISH + "The address should start with https.",
    ),
    "Review crawler-specific indexing restrictions": Wording(
        "Hidden from one particular search engine",
        "An instruction on this page applies to a single crawler other than Google.",
        "If that isn’t deliberate, remove the instruction shown below.",
        _PUBLISH + "The instruction should be gone.",
    ),
    "Review the page's crawl directives": Wording(
        "Page limits what search engines may do",
        "An instruction on this page restricts how search engines follow or show it.",
        "If that isn’t deliberate, remove the instruction shown below.",
        _PUBLISH + "The instruction should be gone.",
    ),
}

# The engine scores one page in isolation. Across a site, these matter less than a page nobody can reach.
_SITE_IMPACT = {
    "Add a page description": Impact.MEDIUM,
    "Add one main heading (H1)": Impact.MEDIUM,
    "Give empty headings useful text": Impact.MEDIUM,
    "Choose one main heading": Impact.LOW,
    "Review the canonical URL": Impact.LOW,
    # No search engine publishes a minimum length, so this is a prompt to look, not a fault.
    "Check whether this short page needs more context": Impact.LOW,
    "Check that the page answers its visitors' main question": Impact.LOW,
}


def issue_id(check_id: str, finding_title: str) -> str:
    """Stable identity for one kind of finding, shared by page records and site issues."""

    slug = re.sub(r"[^a-z0-9]+", "-", finding_title.lower()).strip("-")[:60]
    return f"{check_id}:{slug}"


def page_wording(finding_title: str, reason: str, recommendation: str) -> Wording:
    return PAGE_ISSUES.get(finding_title) or Wording(finding_title, reason, recommendation, _PUBLISH.strip())


def site_impact(finding_title: str, impact: Impact) -> Impact:
    return _SITE_IMPACT.get(finding_title, impact)
