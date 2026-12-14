import { useCallback, useEffect, useState } from "react";
import type { Service } from "./AddressForm";
import { ApiError, getSession } from "./api";
import { loadExample, type ExampleRecording } from "./example";
import { Landing } from "./Landing";
import { LiveView } from "./LiveView";
import { readRoute, writeRoute, type SiteRoute } from "./route";
import { listCrawls, saveCrawl } from "./store";
import type { Crawl, CrawlSummary } from "./types";
import { useCrawl } from "./useCrawl";
import { Workspace } from "./Workspace";

const SWITCHED_OFF = "This server has live crawling switched off. The example still works.";

export function SiteApp() {
  const [route, setRoute] = useState<SiteRoute>(() => readRoute(window.location.search));
  const [service, setService] = useState<Service>({ state: "checking", session: null, message: "" });
  const [example, setExample] = useState<ExampleRecording | null>(null);
  const [exampleError, setExampleError] = useState("");
  const [history, setHistory] = useState<CrawlSummary[]>([]);
  const [fresh, setFresh] = useState<Crawl | null>(null);
  const [notice, setNotice] = useState("");

  const go = useCallback((next: SiteRoute, replace = false) => {
    window.history[replace ? "replaceState" : "pushState"]({}, "", writeRoute(next));
    setRoute(next);
  }, []);

  const open = useCallback((next: Partial<SiteRoute> & { crawl: string }) => {
    go({ tab: "map", page: null, job: null, ...next });
    window.scrollTo(0, 0);
  }, [go]);

  const refreshHistory = useCallback(() => { listCrawls().then(setHistory, () => setHistory([])); }, []);

  const finished = useCallback((crawl: Crawl) => {
    setFresh(crawl);
    setNotice("");
    open({ crawl: crawl.id });
    saveCrawl(crawl).then(refreshHistory, () => setNotice("This browser couldn’t save the crawl. Export it before you leave."));
  }, [open, refreshHistory]);
  const { live, begin, stop } = useCrawl(finished);

  useEffect(() => {
    const controller = new AbortController();
    getSession(controller.signal).then(
      (session) => setService(session.crawl_max_pages
        ? { state: "ready", session, message: "" }
        : { state: "off", session, message: SWITCHED_OFF }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const offline = error instanceof ApiError && error.code === "offline";
        setService({ state: "off", session: null, message: offline ? "The crawler can’t be reached right now. The example still works." : SWITCHED_OFF });
      },
    );
    loadExample().then(setExample, () => setExampleError("The example crawl couldn’t be loaded. Reload to try again."));
    listCrawls().then(setHistory, () => undefined);
    const back = () => setRoute(readRoute(window.location.search));
    window.addEventListener("popstate", back);
    return () => { controller.abort(); window.removeEventListener("popstate", back); };
  }, []);

  const start = useCallback((url: string, token: string | null) => {
    window.scrollTo(0, 0);
    // A session can expire while the page sits open, so a crawl asks for its own unless a check was just passed.
    void begin(url, token ? service.session : null, token);
  }, [begin, service.session]);

  const busy = live.status === "starting" || live.status === "running";
  useEffect(() => {
    if (busy) document.title = `Reading ${new URL(live.url).hostname} | SEO Sensei`;
    else if (!route.crawl) document.title = "SEO Sensei: see your site the way a crawler does";
  }, [busy, live.url, route.crawl]);

  const crawlError = live.status === "failed" ? live.error : null;
  if (busy) return <LiveView live={live} onStop={stop} />;
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      {route.crawl ? (
        <Workspace key={route.crawl} route={route} fresh={fresh?.id === route.crawl ? fresh : null} example={example} exampleError={exampleError}
          history={history} service={service} notice={notice} crawlError={crawlError} onRoute={go} onStart={start} onHistory={refreshHistory} />
      ) : (
        <Landing service={service} example={example} exampleError={exampleError} history={history} error={crawlError}
          lastUrl={live.status === "failed" ? live.url : ""} onStart={start} onOpen={open} />
      )}
    </>
  );
}
