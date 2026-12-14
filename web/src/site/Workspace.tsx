import { hosted } from "./api";
import { Access } from "./Access";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CheckError, Service, StartCheck } from "./AddressForm";
import { EXAMPLE_ID, type ExampleRecording } from "./example";
import { briefMarkdown, download, pagesCsv, reportHtml } from "./exporters";
import { Wordmark } from "./Logo";
import { dateText, indexCrawl, plural } from "./pageFacts";
import { HOME, type SiteRoute, type Tab } from "./route";
import { indexSections, pathOf } from "./sections";
import { deleteCrawl, emptyWork, loadCrawl, loadWork, saveWork } from "./store";
import type { Crawl, CrawlSummary, SavedAnswer, SitePage, SiteWork, WorkStatus } from "./types";
import { GATE_FAILED, useGate } from "./useGate";
import type { Desk, PageFilter } from "./views/desk";
import { HistoryView } from "./views/HistoryView";
import { IssuesView } from "./views/IssuesView";
import { LinksView } from "./views/LinksView";
import { OverviewView } from "./views/OverviewView";
import { PageReport } from "./views/PageReport";
import { PagesView } from "./views/PagesView";

type Props = {
  route: SiteRoute;
  fresh: Crawl | null;
  example: ExampleRecording | null;
  exampleError: string;
  history: CrawlSummary[];
  service: Service;
  notice: string;
  error: CheckError | null;
  onRoute: (route: SiteRoute, replace?: boolean) => void;
  onStart: StartCheck;
  onHistory: () => void;
};

const STOPPED: Record<Crawl["report"]["stop_reason"], string> = {
  finished: "",
  page_limit: "We stopped at the page limit, so some pages weren’t read and some issues may be missing.",
  time_limit: "We ran out of time, so some pages weren’t read and some issues may be missing.",
  rate_limited: "We stopped early because your site asked us to slow down. Some pages weren’t read.",
};
const KEPT_RECHECKS = 60;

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
          <h1 tabIndex={-1}>{isExample ? "The example didn’t load" : "That report isn’t in this browser"}</h1>
          <p>{isExample ? exampleError : "Reports are kept only in the browser that made them. It may have been deleted, or made on another device."}</p>
          <button type="button" className="button button-solid" onClick={() => onRoute(HOME)}>Check a website</button>
        </>
      ) : <p role="status">Opening the report</p>}
    </main>
  );
}

function Loaded({ crawl, route, example, history, service, notice, error, onRoute, onStart, onHistory }: Props & { crawl: Crawl }) {
  const { host, start_url: startUrl, scope } = crawl.start;
  const single = scope === "page";
  const [work, setWork] = useState<SiteWork>(() => emptyWork(host));
  const [storageProblem, setStorageProblem] = useState("");
  const [pageFilter, setPageFilter] = useState<PageFilter>("all");
  const touched = useRef(false);
  const gate = useGate(service.session);

  useEffect(() => {
    let active = true;
    loadWork(host).then((saved) => { if (active && !touched.current) setWork(saved); }, () => undefined);
    return () => { active = false; };
  }, [host]);

  useEffect(() => {
    if (!touched.current) return;
    saveWork(work).catch(() => setStorageProblem("This browser isn’t saving your progress. Download the report before you leave."));
  }, [work]);

  useEffect(() => { document.title = `${host} | SEO Sensei`; }, [host]);

  const change = useCallback((update: (work: SiteWork) => SiteWork) => {
    touched.current = true;
    setWork(update);
  }, []);

  const sections = useMemo(() => indexSections(crawl.pages, startUrl), [crawl, startUrl]);
  const index = useMemo(() => indexCrawl(crawl), [crawl]);
  // A reading older than this check has been overtaken by it.
  const reread = useMemo(
    () => new Map(Object.entries(work.rechecks).filter(([, entry]) => entry.at > crawl.at).map(([url, entry]) => [url, entry.page])),
    [work.rechecks, crawl.at],
  );
  const statusOf = (id: string): WorkStatus => work.statuses[id]?.status ?? "open";

  const go = (next: Partial<SiteRoute>, replace = false) => {
    onRoute({ ...route, ...next }, replace);
    if (!replace) window.scrollTo(0, 0);
  };
  const desk: Desk = {
    crawl,
    sections,
    index,
    work,
    route,
    service,
    aiReady: Boolean(service.session?.ai_available) && (!hosted || (!crawl.example && single)),
    fresh: reread,
    startCheck: onStart,
    statusOf,
    setStatus: (id, status) => change((old) => ({ ...old, statuses: { ...old.statuses, [id]: { status, at: new Date().toISOString() } } })),
    setDrafts: (drafts) => change((old) => ({ ...old, drafts: { ...old.drafts, ...drafts } })),
    addAnswer: (answer: SavedAnswer) => change((old) => ({ ...old, answers: [answer, ...old.answers].slice(0, 20) })),
    removeAnswer: (at) => change((old) => ({ ...old, answers: old.answers.filter((answer) => answer.at !== at) })),
    saveRechecks: (pages: Map<string, SitePage>) => change((old) => {
      const at = new Date().toISOString();
      const all = { ...old.rechecks, ...Object.fromEntries([...pages].map(([url, page]) => [url, { at, page }])) };
      const newest = Object.entries(all).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, KEPT_RECHECKS);
      return { ...old, rechecks: Object.fromEntries(newest) };
    }),
    setPlatform: (platform) => change((old) => ({ ...old, platform })),
    pageFilter,
    showPages: (filter) => {
      setPageFilter(filter);
      if (route.tab !== "pages") go({ tab: "pages", view: "list", page: null, issue: null });
    },
    go,
    openPage: (url) => go({ tab: "pages", page: url, issue: null }),
  };

  const tabs: [Tab, string, number | null][] = [
    ["overview", "Overview", null],
    ["issues", "Issues", crawl.report.jobs.filter((job) => statusOf(job.id) === "open").length],
    ["pages", "Pages", crawl.report.total],
    ["links", "Internal links", crawl.report.opportunities.length],
    ["history", "History", null],
  ];
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const here = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (here) nav.current!.scrollLeft = here.offsetLeft - nav.current!.offsetLeft - 24;
  }, [route.tab]);

  const startPage = index.pages.get(startUrl) ?? crawl.pages[0];
  const problem = notice || storageProblem || error?.message || (gate.failed ? GATE_FAILED : "");
  return (
    <div className="desk">
      <header className="desk-head">
        <div className="desk-bar">
          <a className="wordmark" href="/" onClick={(event) => { event.preventDefault(); onRoute(HOME); }}><Wordmark /></a>
          <div className="row">
            {hosted && service.state === "ready" && <Access service={service} />}
            {single && (
              <button type="button" className="text-button" onClick={() => go({ tab: route.tab === "history" ? "overview" : "history" })}>
                {route.tab === "history" ? "Back to the report" : "History"}
              </button>
            )}
            <button type="button" className="text-button" onClick={() => onRoute(HOME)}>{crawl.example ? "Check your own website" : "New check"}</button>
          </div>
        </div>
        <div className="desk-title">
          <div>
            <h1 tabIndex={-1}>{single ? `${host}${pathOf(startUrl)}`.replace(/\/$/, "") : host}</h1>
            <p>
              {crawl.example && "An example report on a made-up ferry company. "}
              Checked {dateText(crawl.at, !crawl.example)}{single ? ". One page." : `. ${plural(crawl.report.total, "page")} read.`} {STOPPED[crawl.report.stop_reason]}
            </p>
          </div>
          <div className="desk-tools">
            <ReportMenu crawl={crawl} work={work} onDeleted={() => { onHistory(); onRoute(HOME); }} onProblem={setStorageProblem} />
            {!crawl.example && !single && (
              <button type="button" className="button" disabled={gate.waiting || service.state === "off"} onClick={() => gate.request((token) => onStart(startUrl, scope, token))}>
                Check website again
              </button>
            )}
          </div>
        </div>
        {gate.widget && <div className="desk-gate">{gate.widget}</div>}
        {!single && (
          <nav ref={nav} className="tabs" aria-label="Report sections">
            {tabs.map(([id, label, count]) => (
              <a key={id} href={`/?crawl=${crawl.id}&tab=${id}`} aria-current={route.tab === id ? "page" : undefined}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey) return;
                  event.preventDefault();
                  go({ tab: id, issue: null, page: null });
                }}>
                {label}{count !== null && <span>{count}</span>}
              </a>
            ))}
          </nav>
        )}
      </header>
      {problem && <p className="desk-notice" role="alert">{problem}</p>}
      <main id="main" className="desk-main">
        {route.tab === "history" ? <HistoryView desk={desk} history={history} earlierExample={example?.earlier ?? null} onRoute={onRoute} />
          : single && startPage ? <PageReport desk={desk} page={startPage} />
            : route.tab === "issues" ? <IssuesView desk={desk} />
              : route.tab === "pages" ? <PagesView desk={desk} />
                : route.tab === "links" ? <LinksView desk={desk} />
                  : <OverviewView desk={desk} />}
      </main>
    </div>
  );
}

function ReportMenu({ crawl, work, onDeleted, onProblem }: { crawl: Crawl; work: SiteWork; onDeleted: () => void; onProblem: (text: string) => void }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const stem = `${crawl.start.host}-${crawl.at.slice(0, 10)}`;
  const close = () => { if (menu.current) menu.current.open = false; };
  useEffect(() => {
    const away = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !menu.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", away); };
  }, []);

  function remove() {
    close();
    if (!window.confirm(`Delete this report on ${crawl.start.host} from this browser?`)) return;
    deleteCrawl(crawl.id).then(onDeleted, () => onProblem("The report couldn’t be deleted."));
  }
  const save = (name: string, text: string, type: string) => { download(name, text, type); close(); };

  return (
    <details className="menu" ref={menu}>
      <summary className="button">Share or export</summary>
      <div>
        <button type="button" onClick={() => save(`${stem}-report.html`, reportHtml(crawl, work), "text/html")}><b>Report to share</b><span>One file anyone can open in a browser</span></button>
        <button type="button" onClick={() => save(`${stem}-issues.md`, briefMarkdown(crawl, work), "text/markdown")}><b>Issue list</b><span>Text with checkboxes, for a developer</span></button>
        <button type="button" onClick={() => save(`${stem}-pages.csv`, pagesCsv(crawl), "text/csv")}><b>Pages</b><span>Spreadsheet with one row per page</span></button>
        {!crawl.example && <button type="button" className="is-delete" onClick={remove}><b>Delete this report</b></button>}
      </div>
    </details>
  );
}
