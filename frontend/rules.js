// Turns what was read on the page into a short list of problems. Titles, thresholds and advice match
// the full report (backend/app/site/wording.py and backend/app/seo/rules.py); a test keeps them in step.

export const LIMITS = { titleShort: 30, titleLong: 60, descriptionShort: 50, descriptionLong: 160, fewWords: 100 };
export const IMPACT = { blocking: "Urgent", high: "Important", medium: "Worth fixing", low: "Minor" };
const ORDER = Object.keys(IMPACT);

const count = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;
const bare = (url) => url.replace(/[?#].*$/, "").replace(/\/$/, "");
const hidden = (rules) => rules.some((rule) => rule === "noindex" || rule === "none");

export function review(facts) {
  const problems = [];
  const add = (id, impact, title, seen, why, fix, more = {}) => problems.push({ id, impact, title, seen, why, fix, ...more });
  const { signedOut: sent } = facts;

  const inPage = hidden(facts.robots) || hidden(sent?.page?.robots ?? []);
  const inHeader = hidden(sent?.headerRules ?? []);
  if (inPage || inHeader) {
    add("noindex", "blocking", "This page tells Google to stay away",
      inHeader && !inPage ? "The server sends a “noindex” instruction with the page (X-Robots-Tag)." : "The page contains a “noindex” instruction.",
      "However good it is, this page won’t appear in search results. That’s right for a basket or login page, and wrong for anything you want people to find.",
      "Remove the noindex instruction. In a site builder, look for a page setting such as “hide from search engines” and switch it off.");
  }
  if (sent && sent.status >= 400) {
    add("signed_out_error", "high", "Signed-out visitors get an error",
      `Asked for without your cookies, the server answered ${sent.status}.`,
      "Search engines are never signed in. If they get this answer too, the page can’t be listed.",
      "If the page should be public, open it in a private window and fix what you see there. Some sites only refuse automatic requests, so check before changing anything.");
  } else if (sent?.url && bare(sent.url) !== bare(facts.url)) {
    add("signed_out_redirect", "high", "Signed-out visitors are sent elsewhere",
      `Asked for without your cookies, the page leads to ${sent.url.slice(0, 200)}.`,
      "Search engines are never signed in, so they’re sent away too and can’t list this page.",
      "That’s right for a private page. If this one should be public, let people open it without signing in.");
  }
  const arrivesEmpty = sent?.page && sent.page.words < 30 && facts.words >= 60;
  if (arrivesEmpty) {
    add("needs_javascript", "high", "This page arrives almost empty",
      `The server sends ${count(sent.page.words, "word")}. Scripts then bring it to ${facts.words}.`,
      "Several AI assistants and some search engines don’t run those scripts, so they see a blank page.",
      "Have the text, headings and links included in the page when it’s first sent. Developers call this server-side rendering or static generation.");
  } else if (sent?.page) {
    const late = [["title", "title"], ["description", "description"]].filter(([field]) => facts[field] && !sent.page[field]).map(([, name]) => name);
    if (facts.h1.length && !sent.page.h1.length) late.push("main heading");
    if (late.length) {
      add("added_by_scripts", "medium", `The ${late.join(" and ")} ${late.length === 1 ? "is" : "are"} added by scripts`,
        "It’s missing from the page the server sends.",
        "Search engines and sharing previews that don’t run scripts will never see it.",
        "Include it in the page’s HTML when it’s first sent.");
    }
  }

  const { title, description } = facts;
  if (!title) add("title", "high", "No page title", "There isn’t one.", "The title is the headline people see in search results and on the browser tab. Without one, search engines make it up.", "Add a title that says what the page is, in about 30 to 60 characters.");
  else if (title.length < LIMITS.titleShort) add("title", "medium", "Page title is very short", `It’s ${count(title.length, "character")} long.`, "The title is the headline people see in search results. This short, it rarely tells them what the page holds.", "Add the detail someone would search for: the product, place or task, then your name.");
  else if (title.length > LIMITS.titleLong) add("title", "medium", "Page title is very long", `It’s ${title.length} characters long.`, "Search results have room for roughly 60 characters. The rest is usually cut off.", "Put the words that set this page apart first, and cut anything repeated on every page.");

  if (!description) add("description", "medium", "No page description", "There isn’t one.", "The description is the text under your headline in search results. Without one, the search engine picks a passage for you, and it may not be a good one.", "Write one or two sentences, about 80 to 155 characters, on what a visitor gets from the page.");
  else if (description.length < LIMITS.descriptionShort) add("description", "medium", "Page description is very short", `It’s ${count(description.length, "character")} long.`, "The description is your chance to say why someone should click. Most of that space is unused.", "Say what the visitor gets from the page, in about 80 to 155 characters.");
  else if (description.length > LIMITS.descriptionLong) add("description", "medium", "Page description is very long", `It’s ${description.length} characters long.`, "Search results show roughly the first 155 characters. The rest is usually cut off.", "Put the most useful part first and trim the rest.");

  if (!facts.h1.length) add("h1", "medium", "No main heading", "No Heading 1 found.", "The main heading, called an H1, tells visitors and search engines what the page is about. This page has none.", "Make the visible headline of the page an H1. In most editors that’s the “Heading 1” style.");
  else if (facts.h1.length > 1) add("h1", "low", "More than one main heading", `${facts.h1.length} headings are marked as Heading 1.`, "Several headings are marked as the most important one, so it’s unclear what the page is mainly about.", "Keep the one that names the page as Heading 1 and change the others to Heading 2.");
  const jump = facts.headings.findIndex((heading, index) => index > 0 && heading.level > facts.headings[index - 1].level + 1);
  if (jump > 0) add("heading_order", "low", "Headings that skip a level", `“${facts.headings[jump].text.slice(0, 80)}” goes from Heading ${facts.headings[jump - 1].level} to Heading ${facts.headings[jump].level}.`, "People using a screen reader rely on the order to find their way around.", "Use Heading 2 for sections and Heading 3 inside them. Don’t choose a level for how it looks.");
  if (facts.emptyHeadings) add("empty_headings", "low", "Headings with no text", `${count(facts.emptyHeadings, "heading")} with nothing in ${facts.emptyHeadings === 1 ? "it" : "them"}.`, "Screen readers announce them, and search engines get nothing from them. They’re often left behind by an editor.", "Delete the empty headings, or give them text.", { show: "headings" });

  if (facts.images.missing) add("image_alt", "medium", "Images with no description", `${facts.images.missing} of ${count(facts.images.total, "image")}, such as ${facts.images.examples[0]}.`, "Alt text describes an image to people who can’t see it and to search engines.", "Describe what each image shows, in a short phrase. If an image is only decoration, give it empty alt text (alt=\"\").", { show: "images" });
  if (facts.links.unnamed) add("link_text", "medium", "Links with no readable text", `${count(facts.links.unnamed, "link")}.`, "These links are only an icon or an image with no description, so screen readers and search engines can’t tell where they go.", "Add text to the link, alt text to the image inside it, or an aria-label.", { show: "links" });

  const preferred = [...new Set(facts.canonicals.map((href) => resolve(href, facts.url)))];
  if (preferred.length > 1) add("canonical", "medium", "Two different preferred addresses", preferred.filter(Boolean).join(" and ").slice(0, 300), "The page names more than one address as its “canonical”, or real, version. Search engines may ignore them all.", "Keep one canonical link. Look for a theme and a plugin that both add one.");
  else if (preferred[0] === null) add("canonical", "medium", "Preferred address is broken", "The canonical link isn’t a usable web address.", "Search engines can’t tell which address to show.", "Replace it with the page’s full address, starting with https://.");
  else if (preferred[0] && bare(preferred[0]) !== bare(facts.url)) add("canonical", "high", "Another address is shown instead", `The page names ${preferred[0].slice(0, 200)} as the real version.`, "Search engines will usually list that address and leave this one out.", "That’s right for a copy of another page. If this is the real one, change the canonical link to its own address.");

  if (!facts.viewport) add("viewport", "high", "Not set up for phones", "There’s no viewport setting.", "Phones show a shrunken desktop page that people have to pinch to read.", "Add this inside the page’s <head>: <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">");
  if (!facts.language) add("language", "low", "Language not stated", "The page doesn’t say which language it’s in.", "Screen readers use this to pronounce the page, and browsers use it to offer a translation.", "Add the language to the first tag of the page, for example <html lang=\"en\">.");
  if (facts.url.startsWith("http:") && !isPrivate(facts.url)) add("https", "high", "Page isn’t secure", "The address starts with http.", "Browsers mark the page “Not secure” and anyone on the network can read it.", "Turn on HTTPS with your host. It’s usually free. Then redirect the http address to the https one.");
  if (facts.structured.broken) add("structured", "medium", "Structured data with errors", `${count(facts.structured.broken, "block")} can’t be read.`, "Structured data can earn extras in results, such as prices or ratings. Search engines skip what they can’t read.", "Correct the JSON. A missing comma or quote is the usual cause.");
  if (facts.words < LIMITS.fewWords && !arrivesEmpty) add("words", "low", "Very little text on the page", `About ${count(facts.words, "word")}.`, "There’s almost nothing to read here. That can be fine for a contact page, and a problem for a page you want found.", "Ask what someone arriving here wants to know, and answer it. Don’t add words only to make it longer.");
  const missing = ["title", "description", "image"].filter((field) => !facts.share[field]);
  if (missing.length) add("sharing", "low", "Incomplete preview when shared", `Missing: ${missing.join(", ")}.`, "When someone shares this page in a chat or on social media, the card may lack its title, text or picture.", "Add the Open Graph tags. Most SEO plugins have fields for them.");

  return problems.sort((a, b) => ORDER.indexOf(a.impact) - ORDER.indexOf(b.impact));
}

function resolve(href, base) {
  try {
    const url = new URL(href.trim(), base);
    return href.trim() && /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Pages on this computer or a private network. The server refuses to open these, so don't offer it. */
export function isPrivate(address) {
  const host = new URL(address).hostname.replace(/^\[|\]$/g, "");
  if (!host.includes(".") && !host.includes(":")) return true;
  if (/(^|\.)(localhost|local|internal|test|home\.arpa)$/.test(host)) return true;
  if (/^(0|10|127)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)) return true;
  return host === "::1" || host === "::" || /^(fc|fd|fe[89ab])/.test(host) && host.includes(":");
}

/** Everything seen broken this session and gone now, so reopening the popup doesn't lose the good news. */
export function compare(previous, problems) {
  const now = new Set(problems.map((problem) => problem.id));
  const before = [...(previous?.open ?? []), ...(previous?.fixed ?? [])];
  const fixed = [...new Map(before.filter((item) => !now.has(item.id)).map((item) => [item.id, item])).values()];
  return { open: problems.map(({ id, title }) => ({ id, title })), fixed };
}
