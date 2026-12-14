import { useMemo } from "react";
import { MarkIcon } from "./icons";
import { LineStrips, NetworkMap } from "./NetworkMap";
import { accessText, markOf, plural } from "./pageFacts";
import { indexSections, pathOf } from "./sections";
import type { LiveCrawl } from "./useCrawl";
import { useNarrow } from "./useReplay";

/** The map drawing itself while the server reads the site. */
export function LiveView({ live, onStop }: { live: LiveCrawl; onStop: () => void }) {
  const narrow = useNarrow();
  const startUrl = live.start?.start_url ?? live.url;
  const sections = useMemo(() => indexSections(live.pages, startUrl), [live.pages, startUrl]);
  const host = live.start?.host ?? new URL(live.url).hostname;
  const latest = live.pages.at(-1);
  const recent = live.pages.slice(-12).reverse();
  return (
    <div className="live">
      <header className="top">
        <a className="wordmark" href="/" onClick={(event) => { event.preventDefault(); onStop(); }}>SEO Sensei</a>
        <button type="button" className="button button-small" onClick={onStop}>Stop</button>
      </header>
      <main id="main">
        <div className="live-head">
          <h1 tabIndex={-1}>{host}</h1>
          <p role="status">
            {live.pages.length === 0 ? "Checking robots.txt and opening the start page" : `${plural(live.pages.length, "page")} read, ${live.queued} waiting`}
          </p>
        </div>
        <div className="live-body">
          <div className="live-map">
            {live.pages.length > 0 && (narrow
              ? <LineStrips pages={live.pages} sections={sections} startUrl={startUrl} />
              : <NetworkMap pages={live.pages} startUrl={startUrl} sections={sections} current={latest?.url ?? null} minScale={0.6} maxScale={1.1} label={`Map of ${host} so far`} />)}
          </div>
          <ol className="live-board" aria-label="Latest pages">
            {recent.map((page) => (
              <li key={page.url}><MarkIcon mark={markOf(page)} /><b>{pathOf(page.url)}</b><span>{page.state === "ok" && !page.barrier ? page.title : accessText(page)}</span></li>
            ))}
          </ol>
        </div>
      </main>
    </div>
  );
}
