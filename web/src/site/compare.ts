import type { Crawl, Job, SitePage, WorkStatus } from "./types";

export type JobChange = {
  id: string;
  title: string;
  impact: Job["impact"];
  state: "resolved" | "new" | "changed";
  before: number;
  after: number;
  fixed: string[];
  added: string[];
};
export type Comparison = {
  added: SitePage[];
  removed: SitePage[];
  opened: SitePage[];
  closed: SitePage[];
  retitled: { url: string; before: string; after: string }[];
  jobs: JobChange[];
  /** Marked done by the visitor, yet the newer crawl still finds them. */
  stillPresent: Job[];
  /** One of the crawls stopped early, so a missing page may only be unvisited. */
  partial: boolean;
};

const isOpen = (page: SitePage) => page.state === "ok" && page.barrier === null;

export function compareCrawls(before: Crawl, after: Crawl, statuses: Record<string, { status: WorkStatus; at: string }> = {}): Comparison {
  const old = new Map(before.pages.map((page) => [page.url, page]));
  const now = new Map(after.pages.map((page) => [page.url, page]));
  const shared = after.pages.filter((page) => old.has(page.url));
  const oldJobs = new Map(before.report.jobs.map((job) => [job.id, job]));
  const newJobs = new Map(after.report.jobs.map((job) => [job.id, job]));

  const jobs: JobChange[] = [];
  for (const id of new Set([...oldJobs.keys(), ...newJobs.keys()])) {
    const previous = oldJobs.get(id);
    const next = newJobs.get(id);
    const was = new Set(previous?.items.map((item) => item.url));
    const is = new Set(next?.items.map((item) => item.url));
    const fixed = [...was].filter((url) => !is.has(url));
    const added = [...is].filter((url) => !was.has(url));
    if (previous && next && !fixed.length && !added.length && previous.affected === next.affected) continue;
    jobs.push({
      id,
      title: (next ?? previous)!.title,
      impact: (next ?? previous)!.impact,
      state: !next ? "resolved" : !previous ? "new" : "changed",
      before: previous?.affected ?? 0,
      after: next?.affected ?? 0,
      fixed,
      added,
    });
  }
  const rank = { resolved: 0, new: 1, changed: 2 };
  jobs.sort((a, b) => rank[a.state] - rank[b.state] || Math.abs(b.before - b.after) - Math.abs(a.before - a.after));

  return {
    added: after.pages.filter((page) => !old.has(page.url)),
    removed: before.pages.filter((page) => !now.has(page.url)),
    opened: shared.filter((page) => isOpen(page) && !isOpen(old.get(page.url)!)),
    closed: shared.filter((page) => !isOpen(page) && isOpen(old.get(page.url)!)),
    retitled: shared
      .map((page) => ({ url: page.url, before: old.get(page.url)!.title ?? "", after: page.title ?? "" }))
      .filter((change) => change.before !== change.after),
    jobs,
    stillPresent: after.report.jobs.filter((job) => {
      const mark = statuses[job.id];
      return mark?.status === "done" && mark.at < after.at;
    }),
    partial: !before.report.complete || !after.report.complete,
  };
}
