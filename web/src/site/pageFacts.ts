import type { Mark } from "./icons";
import type { Crawl, Impact, Effort, Job, SitePage } from "./types";

export function markOf(page: SitePage): Mark {
  if (page.state === "error") return "broken";
  if (page.barrier && page.barrier !== "redirect") return "barred";
  if (page.depth === null) return "unlinked";
  return "open";
}

const BARRIERS: Record<NonNullable<SitePage["barrier"]>, string> = {
  noindex: "Tells Google to stay away (noindex)",
  canonical_elsewhere: "Sends search engines to another page",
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
  return page.depth === null ? "Can appear in search, but no page links to it" : "Can appear in search";
}

export const IMPACT: Record<Impact, string> = {
  blocking: "Urgent",
  high: "Important",
  medium: "Worth fixing",
  low: "Minor",
};
export const EFFORT: Record<Effort, string> = { quick: "Quick to fix", moderate: "Takes some work", larger_job: "Bigger job" };

/** Issue titles describe many pages. On one page's report, say it about that page. */
const ON_ONE_PAGE: Record<string, string> = {
  noindex: "This page tells Google to stay away",
  robots_txt: "Your robots.txt file blocks this page",
  needs_javascript: "This page arrives almost empty",
  canonical_target: "The preferred address doesn’t work",
  broken_links: "This address is linked to but doesn’t work",
  redirect_links: "Links go through this old address",
  orphans: "Nothing links to this page",
  deep_pages: "This page is buried too many clicks away",
  sitemap_stale: "Your sitemap lists this address, which isn’t a page",
  sitemap_missing: "This page is missing from your sitemap",
  duplicate_title: "Other pages share this title",
  duplicate_description: "Other pages share this description",
  near_duplicates: "Another page is almost identical",
};
export const titleOnPage = (job: { id: string; title: string }) => ON_ONE_PAGE[job.id] ?? job.title;

export const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

export function clicksText(depth: number | null): string {
  if (depth === null) return "No links to it";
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

export const IMPACT_MEANS: Record<Impact, string> = {
  blocking: "It keeps pages out of search results.",
  high: "It affects visitors or search engines now.",
  medium: "It makes pages harder to find, or less likely to be clicked.",
  low: "Tidy it up when you have time.",
};

export function scopeText(job: Job): string | null {
  if (!job.template) return null;
  const { section, affected, total } = job.template;
  const where = section === "*" ? `${affected} of your ${total} pages` : `${affected} of ${total} pages under ${section}`;
  return `${where} have this, so the cause is probably a shared template or theme setting. Fix it once there and they’re all fixed.`;
}

/** One sentence a person could repeat to someone else. */
export function headline(crawl: Crawl): string {
  const { indexable, total } = crawl.report;
  const hidden = total - indexable;
  if (!total) return "We couldn’t read any pages";
  if (!hidden) return total === 1 ? "This page can appear in search" : `All ${total} pages can appear in search`;
  if (hidden === total) return "Search engines can’t show this website";
  return `${hidden} of your ${total} pages can’t appear in search`;
}
