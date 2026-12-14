import { useMemo, useState } from "react";
import { MarkIcon, MinusIcon, PlusIcon } from "../icons";
import { LineStrips, NetworkMap, type MapLayer } from "../NetworkMap";
import { useNarrow } from "../useNarrow";
import type { Desk } from "./desk";

const LAYERS: [MapLayer, string][] = [["sections", "Website sections"], ["access", "Search access"], ["weight", "Most linked"]];

/** How the pages connect. Nothing here is needed to finish a check. */
export function MapView({ desk }: { desk: Desk }) {
  const { crawl, sections } = desk;
  const narrow = useNarrow();
  const [layer, setLayer] = useState<MapLayer>("sections");
  const [zoom, setZoom] = useState(1);
  const [whole, setWhole] = useState(false);
  const weight = useMemo(() => new Map(crawl.report.positions.map((item) => [item.url, item.link_share])), [crawl]);
  const select = (url: string) => desk.go({ page: url });

  return (
    <section className="map-pane" aria-label="Site map">
      <p className="map-intro">Each coloured line is a section of your website and each circle is a page. Pages further from the start take more clicks to reach. Choose a page to open its report.</p>
      {narrow ? (
        <LineStrips pages={crawl.pages} sections={sections} startUrl={crawl.start.start_url} selected={null} onSelect={select} />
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
              <button type="button" className="zoom-whole" aria-pressed={whole} onClick={() => { setWhole(!whole); setZoom(1); }}>Fit to screen</button>
              <button type="button" aria-label="Zoom out" disabled={zoom <= 0.7} onClick={() => setZoom((value) => value / 1.2)}><MinusIcon /></button>
              <button type="button" aria-label="Zoom in" disabled={zoom >= 1.9} onClick={() => setZoom((value) => value * 1.2)}><PlusIcon /></button>
            </div>
          </div>
          <NetworkMap pages={crawl.pages} startUrl={crawl.start.start_url} sections={sections} layer={layer} weight={weight} zoom={zoom} minScale={whole ? 0.2 : 0.86}
            selected={null} onSelect={select} label={`Map of ${crawl.start.host}. Use the arrow keys to move between pages.`} />
          <p className="map-key">
            {layer === "weight" ? (
              <span>Bigger circles collect more links from your other pages. It’s an estimate from this check, not a Google figure.</span>
            ) : (
              <>
                <span><MarkIcon station mark="open" />Can appear in search</span><span><MarkIcon station mark="barred" />Kept out of search</span>
                <span><MarkIcon station mark="broken" />Broken</span><span><MarkIcon station mark="unlinked" />No links to it</span>
              </>
            )}
          </p>
        </>
      )}
    </section>
  );
}
