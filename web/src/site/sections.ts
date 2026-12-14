import type { SitePage } from "./types";

/** How many sections get a line of their own before the rest share one. */
const MAX_LINES = 8;
export const OTHER = "*";

export type SectionIndex = {
  /** Line ids in the order the crawler first met them. */
  order: string[];
  of: (url: string) => string;
  label: (id: string) => string;
  /** 1–8, matching the --line-n colours. */
  tone: (id: string) => number;
};

export function pathOf(url: string): string {
  try {
    const parsed = new URL(url);
    return decodeURI(parsed.pathname) + parsed.search;
  } catch {
    return url;
  }
}

const segments = (url: string) => pathOf(url).split("?")[0]!.split("/").filter(Boolean);

function words(value: string): string {
  const text = value.replace(/\.(html?|php|aspx?)$/i, "").replace(/[-_+]+/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : value;
}

/** The name comes from the address; `spelling` (a heading or title) restores capitals like "Port Ansel". */
export function pageName(url: string, spelling = ""): string {
  const name = nameFromPath(url);
  if (!spelling) return name;
  const known = new Map(spelling.split(/[^\p{L}\p{N}'’]+/u).filter(Boolean).map((word) => [word.toLowerCase(), word]));
  return name
    .split(" ")
    .map((word, index) => {
      const spelled = known.get(word.toLowerCase());
      return spelled ? (index ? spelled : spelled.charAt(0).toUpperCase() + spelled.slice(1)) : word;
    })
    .join(" ");
}

function nameFromPath(url: string): string {
  const parts = segments(url);
  const last = parts.at(-1);
  if (!last) return "Home";
  const name = /^\d+$/.test(last) && parts.length > 1 ? `${words(parts.at(-2)!)} ${last}` : words(last);
  const query = pathOf(url).split("?")[1];
  return query ? `${name} ?${query}` : name;
}

export function indexSections(pages: readonly Pick<SitePage, "url" | "state">[], startUrl: string): SectionIndex {
  const firstSegment = (url: string) => segments(url)[0] ?? "";
  // A redirect is not a page, so it never earns a section a line.
  const urls = pages.filter((page) => page.state !== "redirect" && page.url !== startUrl).map((page) => page.url);
  const prefix = new Map(urls.map((url) => [url, firstSegment(url)]));
  const count = () => {
    const totals = new Map<string, number>();
    for (const id of prefix.values()) totals.set(id, (totals.get(id) ?? 0) + 1);
    return totals;
  };

  // A site that lives under one folder (/docs, /en) is mapped by what is inside it.
  for (let level = 1; level <= 2; level += 1) {
    const biggest = [...count()].sort((a, b) => b[1] - a[1])[0];
    if (!biggest || urls.length < 6 || biggest[1] < urls.length * 0.6) break;
    const inside = urls.filter((url) => prefix.get(url) === biggest[0]);
    const next = new Map(inside.map((url) => [url, segments(url).slice(0, level + 1).join("/")]));
    const groups = new Map<string, number>();
    for (const id of next.values()) groups.set(id, (groups.get(id) ?? 0) + 1);
    if ([...groups.values()].filter((size) => size > 1).length < 2) break;
    for (const [url, id] of next) prefix.set(url, id);
  }

  const totals = count();
  const own = new Set(
    [...totals]
      .filter(([id, size]) => id !== "" && size > 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, totals.size > MAX_LINES ? MAX_LINES - 1 : MAX_LINES)
      .map(([id]) => id),
  );
  const order: string[] = [];
  let needsOther = false;
  for (const url of urls) {
    const id = prefix.get(url)!;
    if (!own.has(id)) needsOther = true;
    else if (!order.includes(id)) order.push(id);
  }
  if (needsOther) {
    if (order.length === MAX_LINES) order.pop();
    order.push(OTHER);
  }
  const known = new Set(order);
  const of = (url: string) => {
    const id = prefix.get(url) ?? firstSegment(url);
    return known.has(id) ? id : OTHER;
  };
  return {
    order,
    of,
    label: (id) => (id === OTHER ? (order.length === 1 ? "All pages" : "Other pages") : words(id.split("/").at(-1)!)),
    tone: (id) => (id === OTHER ? MAX_LINES : (Math.max(0, order.indexOf(id)) % (MAX_LINES - 1)) + 1),
  };
}
