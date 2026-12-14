// Runs inside the open page, only after the visitor opens the popup. It reads; the one thing it can
// change is a temporary outline around elements the visitor asks to see.
(async () => {
  "use strict";

  const LIMIT = 400;
  const text = (value) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, LIMIT);
  const words = (value) => (value.match(/[\p{L}\p{N}][\p{L}\p{N}’'-]*/gu) ?? []).length;

  const tooSmall = (image) => {
    const { width, height } = image.getBoundingClientRect();
    return image.complete && width <= 2 && height <= 2;
  };
  const linkName = (link) =>
    text(link.textContent) ||
    text(link.getAttribute("aria-label")) ||
    text(link.title) ||
    text((link.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => (id && document.getElementById(id)?.textContent) || "").join(" ")) ||
    [...link.querySelectorAll("img[alt], [aria-label], svg title")].map((item) => text(item.getAttribute("alt") ?? item.getAttribute("aria-label") ?? item.textContent)).find(Boolean) ||
    "";

  const find = {
    images: () => [...document.images].filter((image) => !image.hasAttribute("alt") && !tooSmall(image)),
    links: () => [...document.querySelectorAll("a[href]")].filter((link) => !linkName(link)),
    headings: () => [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter((heading) => !text(heading.textContent) && !heading.querySelector("img[alt]:not([alt=''])")),
  };

  /** Directives that apply to every search engine or to Google. */
  function headerRules(value) {
    const rules = [];
    let applies = true;
    for (const part of (value ?? "").toLowerCase().split(",")) {
      const [, agent, rest] = /^\s*([a-z0-9_-]+)\s*:\s*(.*)$/.exec(part) ?? [];
      const named = agent && !/^(unavailable_after|max-snippet|max-image-preview|max-video-preview)$/.test(agent);
      if (named) applies = agent === "googlebot";
      if (applies) rules.push((named ? rest : part).trim());
    }
    return rules;
  }

  function structuredData() {
    const types = new Set();
    let broken = 0;
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const visit = (value) => {
          if (Array.isArray(value)) value.forEach(visit);
          else if (value && typeof value === "object") {
            [value["@type"]].flat().filter((type) => typeof type === "string").forEach((type) => types.add(text(type)));
            if (value["@graph"]) visit(value["@graph"]);
          }
        };
        visit(JSON.parse(script.textContent));
      } catch {
        broken += 1;
      }
    }
    return { types: [...types].slice(0, 12), broken };
  }

  function read(doc) {
    const meta = (name) => text(doc.querySelector(`meta[name="${name}" i], meta[property="${name}" i]`)?.getAttribute("content"));
    return {
      title: text(doc.title),
      description: text(doc.querySelector('meta[name="description" i]')?.getAttribute("content")),
      h1: [...doc.querySelectorAll("h1")].map((heading) => text(heading.textContent)).filter(Boolean).slice(0, 5),
      robots: [...doc.querySelectorAll('meta[name="robots" i], meta[name="googlebot" i]')].flatMap((tag) => (tag.content ?? "").toLowerCase().split(",").map((rule) => rule.trim())),
      canonicals: [...doc.querySelectorAll('link[rel~="canonical" i]')].map((link) => link.getAttribute("href") ?? "").slice(0, 5),
      meta,
    };
  }

  /** The same address, asked for without the visitor's cookies: what a search engine is sent. */
  async function signedOut() {
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), 6_000);
    try {
      const response = await fetch(location.href, { credentials: "omit", cache: "no-store", signal: control.signal });
      const type = response.headers.get("content-type") ?? "";
      const result = { status: response.status, url: response.url, headerRules: headerRules(response.headers.get("x-robots-tag")) };
      if (!response.ok || !type.includes("html")) return result;
      const doc = new DOMParser().parseFromString((await response.text()).slice(0, 3_000_000), "text/html");
      const { meta: _meta, ...page } = read(doc);
      doc.querySelectorAll("script, style, noscript, template").forEach((item) => item.remove());
      return { ...result, page: { ...page, words: words(doc.body?.textContent ?? "") } };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  let outlined = [];
  function show(kind) {
    const before = outlined;
    for (const { element, outline, offset } of before) Object.assign(element.style, { outline, outlineOffset: offset });
    outlined = [];
    if (!kind || before.kind === kind) return false;
    outlined = find[kind]().map((element) => ({ element, outline: element.style.outline, offset: element.style.outlineOffset }));
    outlined.kind = kind;
    for (const { element } of outlined) Object.assign(element.style, { outline: "4px solid #cf2318", outlineOffset: "2px" });
    outlined[0]?.element.scrollIntoView({ block: "center" });
    return outlined.length > 0;
  }
  globalThis.seoSenseiShow = show;

  const { meta, ...page } = read(document);
  const origin = location.origin;
  const links = [...document.querySelectorAll("a[href]")].filter((link) => /^https?:$/.test(link.protocol));
  const missingAlt = find.images();

  return {
    ...page,
    url: location.href.split("#")[0],
    html: document.contentType === "text/html" || document.contentType === "application/xhtml+xml",
    language: text(document.documentElement.lang),
    viewport: meta("viewport"),
    words: words(document.body?.innerText ?? ""),
    headings: [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")]
      .map((heading) => ({ level: Number(heading.tagName[1]), text: text(heading.textContent).slice(0, 120) }))
      .filter((heading) => heading.text)
      .slice(0, 60),
    emptyHeadings: find.headings().length,
    images: { total: document.images.length, missing: missingAlt.length, examples: missingAlt.slice(0, 3).map((image) => text(image.currentSrc || image.src).split("/").pop()?.split("?")[0] || "image") },
    links: { own: links.filter((link) => link.origin === origin).length, other: links.filter((link) => link.origin !== origin).length, unnamed: find.links().length },
    share: { title: meta("og:title"), description: meta("og:description"), image: meta("og:image") },
    structured: structuredData(),
    signedOut: await signedOut(),
  };
})();
