import { recheckPages, RECHECK_BATCH } from "./api";
import type { Crawl, Job, SitePage } from "./types";

/** These depend on links from every other page, so only a full check can settle them. */
const WHOLE_SITE = new Set(["near_duplicates", "orphans", "deep_pages", "no_sitemap"]);
const BY_SOURCE = new Set(["broken_links", "redirect_links"]);
const MAX_PAGES = 30;

export type Outcome = "fixed" | "still" | "unknown";
export type IssueCheck = { outcomes: Map<string, Outcome>; fixed: number; still: number; unknown: number };

export const OUTCOME_LABEL: Record<Outcome, string> = { fixed: "Fixed", still: "Still there", unknown: "" };

export const canRecheck = (job: Job) => !WHOLE_SITE.has(job.id);

/** The pages to open again, whole items at a time so every answer rests on everything it needs. */
export function pagesToOpen(job: Job): string[] {
  const urls = new Set<string>();
  for (const item of job.items) {
    const needed = BY_SOURCE.has(job.id) ? [item.url, ...item.sources.map((source) => source.url)] : [item.url];
    if (urls.size && new Set([...urls, ...needed]).size > MAX_PAGES) break;
    for (const url of needed) urls.add(url);
  }
  return [...urls];
}

const same = (value: string | null) => (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();

export function judge(job: Job, crawl: Crawl, fresh: Map<string, SitePage>): IssueCheck {
  const now = new Map(crawl.pages.map((page) => [page.url, fresh.get(page.url) ?? page]));
  const outcomes = new Map<string, Outcome>();
  for (const item of job.items) {
    const page = fresh.get(item.url);
    let outcome: Outcome = "unknown";
    if (BY_SOURCE.has(job.id)) {
      const sources = item.sources.map((source) => fresh.get(source.url));
      const read = sources.filter((source) => source?.state === "ok");
      if (page?.state === "ok" || (job.id === "broken_links" && page?.state === "redirect")) outcome = "fixed";
      else if (read.some((source) => source!.links.some((link) => link.url === item.url))) outcome = "still";
      else if (read.length && read.length === item.source_total) outcome = "fixed";
    } else if (page) {
      outcome = judgePage(job, page, item.target, now);
    }
    outcomes.set(item.url, outcome);
  }
  const count = (wanted: Outcome) => [...outcomes.values()].filter((value) => value === wanted).length;
  return { outcomes, fixed: count("fixed"), still: count("still"), unknown: count("unknown") + Math.max(0, job.affected - job.items.length) };
}

function judgePage(job: Job, page: SitePage, target: string | null, now: Map<string, SitePage>): Outcome {
  const verdict = (fixed: boolean): Outcome => (fixed ? "fixed" : "still");
  switch (job.id) {
    case "robots_txt": return verdict(page.state !== "blocked");
    case "sitemap_stale": return verdict(!page.in_sitemap || (page.state === "ok" && page.barrier !== "canonical_elsewhere"));
    case "sitemap_missing": return verdict(page.in_sitemap);
  }
  if (page.state !== "ok") return "unknown";
  switch (job.id) {
    case "noindex": return verdict(page.barrier !== "noindex");
    case "needs_javascript": return verdict(!page.needs_javascript);
    case "canonical_target": return verdict(page.canonical !== target);
    case "duplicate_title":
    case "duplicate_description": {
      const field = job.id === "duplicate_title" ? "title" : "description";
      const mine = same(page[field]);
      const shared = [...now.values()].some((other) => other.url !== page.url && other.state === "ok" && same(other[field]) === mine);
      return verdict(Boolean(mine) && !shared);
    }
  }
  return verdict(!page.checks.some((check) => check.issue === job.id));
}

export async function readAgain(urls: string[], token: string | null): Promise<Map<string, SitePage>> {
  const pages = new Map<string, SitePage>();
  for (let index = 0; index < urls.length; index += RECHECK_BATCH) {
    for (const page of await recheckPages(urls.slice(index, index + RECHECK_BATCH), index ? null : token)) pages.set(page.url, page);
  }
  return pages;
}
