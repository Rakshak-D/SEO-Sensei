import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddressForm, type Service } from "./AddressForm";
import { EXAMPLE_ID, type ExampleRecording } from "./example";
import { briefMarkdown, download, pagesCsv } from "./exporters";
import { dateText, indexCrawl, plural } from "./pageFacts";
import type { SiteRoute, Tab } from "./route";
import { indexSections } from "./sections";
import { deleteCrawl, emptyWork, loadCrawl, loadWork, saveWork } from "./store";
import type { Crawl, CrawlSummary, SavedAnswer, SiteWork, WorkStatus } from "./types";
import { AccessView } from "./views/AccessView";
import { AskView } from "./views/AskView";
import { ChangesView } from "./views/ChangesView";
import { JobsView } from "./views/JobsView";
import { LinksView } from "./views/LinksView";
import { MapView } from "./views/MapView";
import { PagesView } from "./views/PagesView";
import type { Desk } from "./views/desk";

type Props = {
  route: SiteRoute;
  fresh: Crawl | null;
  example: ExampleRecording | null;
  exampleError: string;
  history: CrawlSummary[];
  service: Service;
  notice: string;
  crawlError: { message: string; suggestedUrl: string | null } | null;
  onRoute: (route: SiteRoute, replace?: boolean) => void;
  onStart: (url: string, token: string | null) => void;
  onHistory: () => void;
};

const STOPPED: Record<Crawl["report"]["stop_reason"], string> = {
  finished: "",
  page_limit: "Stopped at the page limit.",
  time_limit: "Stopped at the time limit.",
  rate_limited: "Stopped because the site asked the crawler to slow down.",
};

const HOME: SiteRoute = { crawl: null, tab: "map", page: null, job: null };

export function Workspace(props: Props) {
  const { route, fresh, example, exampleError, onRoute } = props;
  const isExample = route.crawl === EXAMPLE_ID;
  const [stored, setStored] = useState<Crawl | "missing" | null>(null);

  useEffect(() => {
    if (isExample || fresh || !route.crawl) return;
    let active = true;
    loadCrawl(route.crawl).then((crawl) => { if (active) setStored(crawl ?? "missing"); }, () => { if (active) setStored("missing"); });
    return () => { active = false; };
  }, [isExample, fresh, route.crawl]);

  const crawl = isExample ? (example?.latest ?? null) : (fresh ?? stored);
  if (crawl && crawl !== "missing") return <Loaded {...props} crawl={crawl} />;
  const missing = crawl === "missing" || (isExample && exampleError);
  return (
    <main id="main" className="desk-empty">
      {missing ? (
        <>
          <h1 tabIndex={-1}>{isExample ? "The example didn’t load" : "That crawl isn’t in this browser"}</h1>
          <p>{isExample ? exampleError : "Crawls are kept only in the browser that ran them. It may have been deleted, or run somewhere else."}</p>
          <button type="button" className="button button-solid" onClick={() => onRoute(HOME)}>Crawl a site</button>
        </>
      ) : <p role="status">Opening the crawl</p>}
    </main>
  );
}

function Loaded({ crawl, route, example, history, service, notice, crawlError, onRoute, onStart, onHistory }: Props & { crawl: Crawl }) {
  const { host, start_url: startUrl } = crawl.start;
  const [work, setWork] = useState<SiteWork>(() => emptyWork(host));
  const [storageProblem, setStorageProblem] = useState("");
  const touched = useRef(false);

  useEffect(() => {
    let active = true;
    loadWork(host).then((saved) => { if (active && !touched.current) setWork(saved); }, () => undefined);
    return () => { active = false; };
  }, [host]);

  useEffect(() => {
    if (!touched.current) return;
    saveWork(work).catch(() => setStorageProblem("This browser isn’t saving your changes. Export the fix list before you leave."));
  }, [work]);

  useEffect(() => { document.title = `${host} | SEO Sensei`; }, [host]);

  const change = useCallback((update: (work: SiteWork) => SiteWork) => {
    touched.current = true;
    setWork(update);
  }, []);

  const sections = useMemo(() => indexSections(crawl.pages, startUrl), [crawl, startUrl]);
  const index = useMemo(() => indexCrawl(crawl), [crawl]);
  const statusOf = (id: string): WorkStatus => work.statuses[id]?.status ?? "open";

  const go = (next: Partial<SiteRoute>, replace = false) => onRoute({ ...route, ...next }, replace);
  const desk: Desk = {
    crawl,
    sections,
    index,
    work,
    route,
    aiReady: Boolean(service.session?.ai_available),
    needsCrawlFirst: Boolean(service.session?.bot_check_required),
    statusOf,
    setStatus: (id, status) => change((old) => ({ ...old, statuses: { ...old.statuses, [id]: { status, at: new Date().toISOString() } } })),
    setDrafts: (drafts) => change((old) => ({ ...old, drafts: { ...old.drafts, ...drafts } })),
    addAnswer: (answer: SavedAnswer) => change((old) => ({ ...old, answers: [answer, ...old.answers].slice(0, 20) })),
    removeAnswer: (at) => change((old) => ({ ...old, answers: old.answers.filter((answer) => answer.at !== at) })),
    go,
    openPage: (url) => go({ tab: route.tab === "pages" ? "pages" : "map", page: url, job: null }),
  };

  const openJobs = crawl.report.jobs.filter((job) => statusOf(job.id) === "open").length;
  const tabs: [Tab, string, number | null][] = [
    ["map", "Map", null],
    ["jobs", "Jobs", openJobs],
    ["pages", "Pages", crawl.pages.length],
    ["links", "Links to add", crawl.report.opportunities.length],
    ["ask", "Ask", null],
    ["access", "Crawler access", null],
    ["changes", "Changes", null],
  ];
  const stem = `${host}-${crawl.at.slice(0, 10)}`;
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const here = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (here) nav.current!.scrollLeft = here.offsetLeft - nav.current!.offsetLeft - 24;
  }, [route.tab]);
  const others = history.filter((item) => item.id !== crawl.id);

  function remove() {
    if (!window.confirm(`Delete this crawl of ${host} from this browser?`)) return;
    deleteCrawl(crawl.id).then(() => { onHistory(); onRoute(HOME); }, () => setStorageProblem("The crawl couldn’t be deleted."));
  }

  return (
    <div className="desk">
      <header className="desk-head">
        <div className="desk-bar">
          <a className="wordmark" href="/" onClick={(event) => { event.preventDefault(); onRoute(HOME); }}>SEO Sensei</a>
          <AddressForm key={crawl.id} compact service={service} initial={crawl.example ? "" : startUrl} action={crawl.example ? "Crawl your site" : "Crawl again"}
            error={crawlError} onStart={onStart} />
        </div>
        <div className="desk-title">
          <h1 tabIndex={-1}>{host}</h1>
          <p>
            {crawl.example && "Fictional example. "}
            Crawled {dateText(crawl.at, !crawl.example)}. {plural(crawl.pages.length, "address", "addresses")} read. {STOPPED[crawl.report.stop_reason]}
            {crawl.report.not_visited > 0 && ` ${plural(crawl.report.not_visited, "linked page")} left unread, so some jobs may be missing.`}
          </p>
          <div className="desk-tools">
            {others.length > 0 && (
              <label className="picker"><span className="visually-hidden">Open another crawl</span>
                <select value="" onChange={(event) => { if (event.currentTarget.value) onRoute({ ...HOME, crawl: event.currentTarget.value }); }}>
                  <option value="">Other crawls</option>
                  {others.map((item) => <option key={item.id} value={item.id}>{item.host}, {dateText(item.at, true)}</option>)}
                </select>
              </label>
            )}
            <button type="button" className="button button-small" onClick={() => download(`${stem}-fixes.md`, briefMarkdown(crawl, work), "text/markdown")}>Export fix list</button>
            <button type="button" className="button button-small" onClick={() => download(`${stem}-pages.csv`, pagesCsv(crawl), "text/csv")}>Export pages</button>
            {!crawl.example && <button type="button" className="button button-small" onClick={remove}>Delete</button>}
          </div>
        </div>
        <nav ref={nav} className="tabs" aria-label="Crawl views">
          {tabs.map(([id, label, count]) => (
            <a key={id} href={`/?crawl=${crawl.id}&tab=${id}`} aria-current={route.tab === id ? "page" : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey) return;
                event.preventDefault();
                go({ tab: id, job: null, page: id === "map" || id === "pages" ? route.page : null });
              }}>
              {label}{count !== null && <span>{count}</span>}
            </a>
          ))}
        </nav>
      </header>
      {(notice || storageProblem) && <p className="desk-notice" role="alert">{notice || storageProblem}</p>}
      <main id="main" className={`desk-main desk-${route.tab}`}>
        {route.tab === "map" && <MapView desk={desk} />}
        {route.tab === "jobs" && <JobsView desk={desk} />}
        {route.tab === "pages" && <PagesView desk={desk} />}
        {route.tab === "links" && <LinksView desk={desk} />}
        {route.tab === "ask" && <AskView desk={desk} />}
        {route.tab === "access" && <AccessView desk={desk} />}
        {route.tab === "changes" && <ChangesView desk={desk} history={history} earlierExample={example?.earlier ?? null} />}
      </main>
    </div>
  );
}
