import type { Mark } from "./icons";
import type { Crawl, Impact, Effort, SitePage } from "./types";

export function markOf(page: SitePage): Mark {
  if (page.state === "error") return "broken";
  if (page.barrier && page.barrier !== "redirect") return "barred";
  if (page.depth === null) return "unlinked";
  return "open";
}

const BARRIERS: Record<NonNullable<SitePage["barrier"]>, string> = {
  noindex: "Told to stay out of search (noindex)",
  canonical_elsewhere: "Points search engines to another page",
  robots_txt: "Blocked by robots.txt",
  http_error: "Server returned an error",
  unreachable: "Could not be opened",
  redirect: "Redirects",
};

export function accessText(page: SitePage): string {
  if (page.barrier === "http_error" && page.status_code) {
    return page.status_code === 404 || page.status_code === 410 ? `Not found (HTTP ${page.status_code})` : `Returned an error (HTTP ${page.status_code})`;
  }
  if (page.barrier) return BARRIERS[page.barrier];
  return page.depth === null ? "Open, but nothing links to it" : "Open to search engines";
}

export const IMPACT: Record<Impact, string> = {
  blocking: "Blocks search",
  high: "High",
  medium: "Medium",
  low: "Low",
};
export const EFFORT: Record<Effort, string> = { quick: "Quick fix", moderate: "Some work", larger_job: "Bigger job" };

export const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

export function clicksText(depth: number | null): string {
  if (depth === null) return "Not linked";
  return depth === 0 ? "Start page" : plural(depth, "click");
}

export function dateText(iso: string, withTime = false): string {
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : { year: "numeric" }),
  }).format(new Date(iso));
}

export type CrawlIndex = {
  pages: Map<string, SitePage>;
  positions: Map<string, Crawl["report"]["positions"][number]>;
  incoming: Map<string, { url: string; anchor: string; navigation: boolean }[]>;
};

export function indexCrawl(crawl: Crawl): CrawlIndex {
  const incoming: CrawlIndex["incoming"] = new Map();
  for (const page of crawl.pages) {
    const seen = new Set<string>();
    for (const link of page.links) {
      if (link.url === page.url || seen.has(link.url)) continue;
      seen.add(link.url);
      const list = incoming.get(link.url) ?? [];
      list.push({ url: page.url, anchor: link.anchor, navigation: link.navigation });
      incoming.set(link.url, list);
    }
  }
  return {
    pages: new Map(crawl.pages.map((page) => [page.url, page])),
    positions: new Map(crawl.report.positions.map((position) => [position.url, position])),
    incoming,
  };
}
