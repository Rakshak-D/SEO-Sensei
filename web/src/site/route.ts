export const TABS = ["map", "jobs", "pages", "links", "ask", "access", "changes"] as const;
export type Tab = (typeof TABS)[number];
export type SiteRoute = { crawl: string | null; tab: Tab; page: string | null; job: string | null };

export function readRoute(search: string): SiteRoute {
  const params = new URLSearchParams(search);
  const tab = params.get("tab") as Tab | null;
  return {
    crawl: params.get("crawl")?.slice(0, 80) || null,
    tab: tab && TABS.includes(tab) ? tab : "map",
    page: params.get("page")?.slice(0, 2_048) || null,
    job: params.get("job")?.slice(0, 200) || null,
  };
}

export function writeRoute(route: SiteRoute): string {
  if (!route.crawl) return "/";
  const params = new URLSearchParams({ crawl: route.crawl });
  if (route.tab !== "map") params.set("tab", route.tab);
  if (route.page) params.set("page", route.page);
  if (route.job) params.set("job", route.job);
  return `/?${params}`;
}
