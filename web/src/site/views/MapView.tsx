import { useMemo, useState } from "react";
import { MarkIcon, MinusIcon, PlusIcon } from "../icons";
import { LineStrips, NetworkMap, type MapLayer } from "../NetworkMap";
import { accessText, IMPACT, markOf, plural } from "../pageFacts";
import { useNarrow } from "../useReplay";
import type { Desk } from "./desk";
import { PageLink } from "./desk";
import { Dossier } from "./Dossier";

const LAYERS: [MapLayer, string][] = [["sections", "Sections"], ["access", "Search access"], ["weight", "Link weight"]];

export function MapView({ desk }: { desk: Desk }) {
  const { crawl, index, sections, route } = desk;
  const narrow = useNarrow();
  const [layer, setLayer] = useState<MapLayer>("sections");
  const [zoom, setZoom] = useState(1);
  const [whole, setWhole] = useState(false);
  const selected = route.page ? index.pages.get(route.page) : undefined;
  const weight = useMemo(() => new Map(crawl.report.positions.map((item) => [item.url, item.link_share])), [crawl]);
  const barred = crawl.pages.filter((page) => ["barred", "broken"].includes(markOf(page)) && page.state !== "redirect");
  const unlinked = crawl.pages.filter((page) => markOf(page) === "unlinked");
  const jobs = crawl.report.jobs.filter((job) => desk.statusOf(job.id) === "open");
  const select = (url: string) => desk.go({ page: url === route.page ? null : url }, Boolean(route.page));

  return (
    <div className={selected ? "split" : "split summary-first"}>
      <section className="map-pane" aria-label="Site map">
        {narrow ? (
          <LineStrips pages={crawl.pages} sections={sections} startUrl={crawl.start.start_url} selected={route.page} onSelect={select} />
        ) : (
          <>
            <div className="map-tools">
              <fieldset className="segments">
                <legend className="visually-hidden">Colour the map by</legend>
                {LAYERS.map(([id, label]) => (
                  <label key={id}><input type="radio" name="layer" checked={layer === id} onChange={() => setLayer(id)} /><span>{label}</span></label>
                ))}
              </fieldset>
              <div className="zoom">
                <button type="button" className="zoom-whole" aria-pressed={whole} onClick={() => { setWhole(!whole); setZoom(1); }}>Whole map</button>
                <button type="button" aria-label="Zoom out" disabled={zoom <= 0.7} onClick={() => setZoom((value) => value / 1.2)}><MinusIcon /></button>
                <button type="button" aria-label="Zoom in" disabled={zoom >= 1.9} onClick={() => setZoom((value) => value * 1.2)}><PlusIcon /></button>
              </div>
            </div>
            <NetworkMap pages={crawl.pages} startUrl={crawl.start.start_url} sections={sections} layer={layer} weight={weight} zoom={zoom} minScale={whole ? 0.2 : 0.86}
              selected={route.page} onSelect={select} label={`Map of ${crawl.start.host}. Use the arrow keys to move between pages.`} />
            <p className="map-key">
              {layer === "weight" ? (
                <span>Bigger circles collect more internal links. It’s an estimate from this crawl’s links alone, not a Google figure.</span>
              ) : (
                <>
                  <span><MarkIcon mark="open" />Open</span><span><MarkIcon mark="barred" />Kept out of search</span>
                  <span><MarkIcon mark="broken" />Broken</span><span><MarkIcon mark="unlinked" />Not linked</span>
                </>
              )}
            </p>
          </>
        )}
      </section>
      {selected ? (
        <Dossier key={selected.url} desk={desk} page={selected} onClose={() => desk.go({ page: null })} />
      ) : (
        <aside className="side" aria-label="Summary">
          <h2>{crawl.report.verdict}</h2>
          {barred.length > 0 && (
            <ul className="plain-list">
              {barred.slice(0, 6).map((page) => <li key={page.url}><PageLink desk={desk} url={page.url} /><small>{accessText(page)}</small></li>)}
              {barred.length > 6 && <li><button type="button" className="text-button" onClick={() => desk.go({ tab: "access" })}>and {barred.length - 6} more</button></li>}
            </ul>
          )}
          {unlinked.length > 0 && <p>{plural(unlinked.length, "page")} in the sitemap can’t be reached by clicking.</p>}
          <h3>Do these first</h3>
          {jobs.length ? (
            <ol className="first-jobs">
              {jobs.slice(0, 4).map((job) => (
                <li key={job.id}>
                  <button type="button" onClick={() => desk.go({ tab: "jobs", job: job.id, page: null })}>
                    <b>{job.title}</b><span>{IMPACT[job.impact]}, {plural(job.affected, "page")}</span>
                  </button>
                </li>
              ))}
            </ol>
          ) : <p>No open jobs. Crawl again after your next change.</p>}
        </aside>
      )}
    </div>
  );
}
