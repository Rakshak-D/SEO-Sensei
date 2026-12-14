import { useCallback, useEffect, useRef, useState } from "react";
import type { Service } from "./AddressForm";
import { ApiError, getSession, hosted, normalizeAddress } from "./api";
import { loadExample, type ExampleRecording } from "./example";
import { EXAMPLE_ID } from "./example";
import { Landing } from "./Landing";
import { LiveView } from "./LiveView";
import { HOME, readRequest, readRoute, writeRoute, type SiteRoute } from "./route";
import { findPageReport, listCrawls, saveCrawl } from "./store";
import type { Crawl, CrawlSummary, Scope } from "./types";
import { useCrawl } from "./useCrawl";
import { Workspace } from "./Workspace";

const SWITCHED_OFF = "This server has live checks switched off. The example report still works.";
const OFFLINE = "We can’t reach the server right now, so live checks are unavailable. The example report still works.";

export function SiteApp() {
  const [route, setRoute] = useState<SiteRoute>(() => readRoute(window.location.search));
  const [requested, setRequested] = useState(() => {
    const extension = hosted && new URLSearchParams(window.location.hash.slice(1)).get("page");
    if (extension && normalizeAddress(extension)) return { url: extension, scope: "page" as const };
    const request = readRequest(window.location.search);
    const url = request && normalizeAddress(request.url);
    return request && url ? { url, scope: request.scope } : null;
  });
  const [service, setService] = useState<Service>({ state: "checking", session: null, message: "" });
  const [example, setExample] = useState<ExampleRecording | null>(null);
  const [exampleError, setExampleError] = useState("");
  const [history, setHistory] = useState<CrawlSummary[]>([]);
  const [fresh, setFresh] = useState<Crawl | null>(null);
  const [notice, setNotice] = useState("");

  const go = useCallback((next: SiteRoute, replace = false) => {
    window.history[replace ? "replaceState" : "pushState"]({}, "", writeRoute(next));
    setRoute(next);
    setRequested(null);
  }, []);

  const open = useCallback((next: Partial<SiteRoute> & { crawl: string }) => {
    go({ ...HOME, ...next });
    window.scrollTo(0, 0);
  }, [go]);

  const refreshHistory = useCallback(() => { listCrawls().then(setHistory, () => setHistory([])); }, []);

  const finished = useCallback((crawl: Crawl) => {
    setFresh(crawl);
    setNotice("");
    open({ crawl: crawl.id });
    saveCrawl(crawl).then(refreshHistory, () => setNotice("This browser couldn’t save the report. Use “Share or export” before you leave."));
  }, [open, refreshHistory]);
  const { live, begin, stop } = useCrawl(finished);

  useEffect(() => {
    const controller = new AbortController();
    const expire = () => setService({ state: "off", session: null, message: "Sign in to run a live page check." });
    window.addEventListener("operator-expired", expire);
    getSession().then(
      (session) => !controller.signal.aborted && setService(session.crawl_max_pages
        ? { state: "ready", session, message: "" }
        : { state: "off", session, message: SWITCHED_OFF }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const unreachable = error instanceof ApiError && ["offline", "service_unavailable"].includes(error.code);
        setService({ state: "off", session: null, message: unreachable ? OFFLINE : SWITCHED_OFF });
      },
    );
    loadExample().then(setExample, () => setExampleError("The example report couldn’t be loaded. Reload to try again."));
    listCrawls().then(setHistory, () => undefined);
    const back = () => setRoute(readRoute(window.location.search));
    window.addEventListener("popstate", back);
    return () => { window.removeEventListener("operator-expired", expire); controller.abort(); window.removeEventListener("popstate", back); };
  }, []);

  // A page sent by the extension may already have a report here. Show that before offering a new check.
  const looked = useRef(false);
  useEffect(() => {
    if (hosted || looked.current || requested?.scope !== "page") return;
    looked.current = true;
    findPageReport(requested.url).then((found) => {
      if (found) go({ ...HOME, crawl: found, tab: "pages", page: requested.url }, true);
    }, () => undefined);
  }, [requested, go]);

  const start = useCallback((url: string, scope: Scope, token: string | null) => {
    window.scrollTo(0, 0);
    void begin(url, scope, token);
  }, [begin]);

  const busy = live.status === "starting" || live.status === "running";
  useEffect(() => {
    if (busy) document.title = `Checking ${new URL(live.url).hostname} | SEO Sensei`;
    else if (!route.crawl) document.title = "SEO Sensei: find and fix what’s wrong with your website";
  }, [busy, live.url, route.crawl]);

  const failed = live.status === "failed" ? live : null;
  if (busy) return <LiveView live={live} onStop={stop} />;
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      {route.crawl && (!hosted || service.state === "ready" || route.crawl === EXAMPLE_ID) ? (
        <Workspace key={route.crawl} route={route} fresh={fresh?.id === route.crawl ? fresh : null} example={example} exampleError={exampleError}
          history={hosted && service.state !== "ready" ? [] : history} service={service} notice={notice} error={failed?.error ?? null} onRoute={go} onStart={start} onHistory={refreshHistory} />
      ) : (
        <Landing service={service} example={example} exampleError={exampleError} history={hosted && service.state !== "ready" ? [] : history} error={failed?.error ?? null}
          asked={failed ? { url: failed.url, scope: failed.scope, ready: false } : requested && { ...requested, ready: true }} onStart={start} onOpen={open} />
      )}
    </>
  );
}
