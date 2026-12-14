export const TABS = ["overview", "issues", "pages", "links", "history"] as const;
export type Tab = (typeof TABS)[number];
/** Three ways to look at the same pages. */
export const PAGE_VIEWS = ["list", "map", "access"] as const;
export type PageView = (typeof PAGE_VIEWS)[number];
export type SiteRoute = { crawl: string | null; tab: Tab; view: PageView; page: string | null; issue: string | null };

export const HOME: SiteRoute = { crawl: null, tab: "overview", view: "list", page: null, issue: null };

/** Addresses saved before the sections were renamed still open the right place. */
const RENAMED: Record<string, Partial<SiteRoute>> = {
  map: { tab: "pages", view: "map" },
  jobs: { tab: "issues" },
  ask: { tab: "overview" },
  access: { tab: "pages", view: "access" },
  changes: { tab: "history" },
};

export function readRoute(search: string): SiteRoute {
  const params = new URLSearchParams(search);
  const tab = params.get("tab") ?? "";
  const view = params.get("view") as PageView | null;
  const page = params.get("page")?.slice(0, 2_048) || null;
  return {
    crawl: params.get("crawl")?.slice(0, 80) || null,
    tab: TABS.includes(tab as Tab) ? (tab as Tab) : page ? "pages" : "overview",
    view: view && PAGE_VIEWS.includes(view) ? view : "list",
    page,
    issue: (params.get("issue") ?? params.get("job"))?.slice(0, 200) || null,
    ...RENAMED[tab],
  };
}

export function writeRoute(route: SiteRoute): string {
  if (!route.crawl) return "/";
  const params = new URLSearchParams({ crawl: route.crawl });
  if (route.tab !== "overview") params.set("tab", route.tab);
  if (route.tab === "pages" && route.view !== "list") params.set("view", route.view);
  if (route.page) params.set("page", route.page);
  if (route.issue) params.set("issue", route.issue);
  return `/?${params}`;
}

/** The browser extension opens these. They fill in the form and wait for a click, so a link alone can't start a check. */
export function readRequest(search: string): { url: string; scope: "site" | "page" } | null {
  const params = new URLSearchParams(search);
  const page = params.get("check-page");
  const url = page ?? params.get("check-site");
  return url ? { url: url.slice(0, 2_048), scope: page ? "page" : "site" } : null;
}
