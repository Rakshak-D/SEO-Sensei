import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { StationShape } from "./icons";
import {
  blendFrames, clickRoute, labelLines, layoutMap, roundedPath, trackPoints, tracksBetween, type MapFrame,
} from "./mapLayout";
import { accessText, clicksText, markOf } from "./pageFacts";
import { OTHER, pageName, pathOf, type SectionIndex } from "./sections";
import type { SitePage } from "./types";

export type MapLayer = "sections" | "access" | "weight";

type Props = {
  pages: SitePage[];
  startUrl: string;
  sections: SectionIndex;
  label: string;
  layer?: MapLayer;
  /** Share of internal link weight per page, for the "weight" layer. */
  weight?: Map<string, number>;
  selected?: string | null;
  /** When set, everything else steps back. */
  lit?: ReadonlySet<string> | null;
  /** When set, only these stations have been reached yet. */
  reached?: ReadonlySet<string> | null;
  current?: string | null;
  compact?: boolean;
  /** Fill the width and let the page scroll, instead of fitting a box. */
  wide?: boolean;
  minScale?: number;
  maxScale?: number;
  zoom?: number;
  onSelect?: (url: string) => void;
};

const reducedMotion = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

function useGlide(target: MapFrame): MapFrame {
  const [frame, setFrame] = useState(target);
  const shown = useRef(target);
  useEffect(() => {
    const from = shown.current;
    if (from === target) return;
    const still = reducedMotion();
    const started = performance.now();
    let handle = requestAnimationFrame(function step(now) {
      const t = still ? 1 : Math.min(1, (now - started) / 420);
      const next = blendFrames(from, target, 1 - (1 - t) ** 4);
      shown.current = next;
      setFrame(next);
      if (t < 1) handle = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(handle);
  }, [target]);
  return frame;
}

function useBox(element: React.RefObject<HTMLElement | null>) {
  const [box, setBox] = useState({ width: 1200, height: 640 });
  useLayoutEffect(() => {
    const node = element.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (width > 0) setBox((old) => (Math.abs(old.width - width) < 2 && Math.abs(old.height - height) < 2 ? old : { width, height }));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [element]);
  return box;
}

const PITCH_HALF = 45;
const spelling = (page?: SitePage) => `${page?.title ?? ""} ${page?.h1[0] ?? ""}`;
const zoneName = (depth: number | null) => (depth === null ? "No link found" : depth === 0 ? "Start" : depth === 1 ? "1 click" : `${depth} clicks`);

export function NetworkMap({
  pages, startUrl, sections, label, layer = "sections", weight, selected = null, lit = null, reached = null, current = null,
  compact = false, wide = false, minScale = 0.78, maxScale = 1.2, zoom = 1, onSelect,
}: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const box = useBox(scroller);
  // Only a real change of shape should re-plan the lines.
  const aspect = wide || compact ? 2 : Math.round((box.width / Math.max(320, box.height)) * 4) / 4;
  const target = useMemo(() => layoutMap(pages, startUrl, sections, aspect), [pages, startUrl, sections, aspect]);
  const frame = useGlide(target);
  const byUrl = useMemo(() => new Map(pages.map((page) => [page.url, page])), [pages]);
  const order = useMemo(() => [startUrl, ...target.tracks.map((track) => track.to),
    ...[...target.stations.keys()].filter((url) => url !== startUrl && byUrl.get(url)?.depth === null)], [target, startUrl, byUrl]);
  const [focusUrl, setFocusUrl] = useState(startUrl);
  const [hover, setHover] = useState<string | null>(null);

  const fit = Math.min(box.width / target.width, compact || wide ? Infinity : box.height / target.height);
  const scale = Math.min(maxScale, Math.max(minScale, fit)) * zoom;
  const tabStop = target.stations.has(focusUrl) ? focusUrl : startUrl;

  const route = useMemo(() => (selected && byUrl.has(selected) ? clickRoute(byUrl, selected) : []), [selected, byUrl]);
  const hops = useMemo(() => route.slice(1).map((url, index) => {
    const from = route[index]!;
    return { from, to: url, tracks: tracksBetween(target, from, url, startUrl) };
  }), [route, target, startUrl]);

  useEffect(() => {
    if (!selected || !scroller.current) return;
    const point = target.stations.get(selected);
    const node = scroller.current;
    if (!point || typeof node.scrollTo !== "function") return;
    const x = point.x * scale;
    const y = point.y * scale;
    const inside = x > node.scrollLeft + 60 && x < node.scrollLeft + node.clientWidth - 60 && y > node.scrollTop + 60 && y < node.scrollTop + node.clientHeight - 60;
    if (!inside) node.scrollTo({ left: x - node.clientWidth / 2, top: y - node.clientHeight / 2, behavior: reducedMotion() ? "auto" : "smooth" });
  }, [selected, target, scale]);

  function move(event: KeyboardEvent<SVGGElement>, url: string) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect?.(url);
      return;
    }
    const direction = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key];
    if (!direction) return;
    event.preventDefault();
    const here = target.stations.get(url)!;
    let best: { url: string; cost: number } | null = null;
    for (const [other, point] of target.stations) {
      const dx = point.x - here.x;
      const dy = point.y - here.y;
      const along = dx * direction[0]! + dy * direction[1]!;
      if (other === url || along < 4) continue;
      const cost = along + Math.abs(dx * direction[1]! + dy * direction[0]!) * 2.5;
      if (!best || cost < best.cost) best = { url: other, cost };
    }
    if (!best) return;
    setFocusUrl(best.url);
    scroller.current?.querySelector<SVGGElement>(`[data-station="${CSS.escape(best.url)}"]`)?.focus();
  }

  const isReached = (url: string) => !reached || reached.has(url);
  const dims = (url: string) => (lit ? !lit.has(url) : false);
  const interactive = Boolean(onSelect);

  return (
    <div className={`map-scroll${compact ? " map-compact" : ""}`} ref={scroller}>
      <svg className={`network layer-${layer}${lit ? " has-lit" : ""}`} width={frame.width * scale} height={frame.height * scale}
        viewBox={`0 0 ${frame.width} ${frame.height}`} role={interactive ? "group" : "img"} aria-label={label}>
        {frame.zones.map((zone, index) => (
          <g key={zone.depth ?? "none"}>
            <rect className={`zone zone-${index % 2}`} x={zone.x} y={0} width={zone.width} height={frame.height} />
            {!compact && <text className="zone-name" x={zone.x + (zone.depth === 0 ? 14 : 12)} y={20}>{zoneName(zone.depth)}</text>}
          </g>
        ))}
        <g className="tracks">
          {frame.tracks.map((track) => (
            <path key={track.to} data-line={sections.tone(track.line)} className={isReached(track.to) ? "track is-reached" : "track"}
              d={roundedPath(trackPoints(track, frame))} pathLength={1} />
          ))}
        </g>
        {hops.length > 0 && (
          <g className="route" aria-hidden="true">
            {hops.map((hop) => {
              if (hop.tracks) return hop.tracks.map((track) => <path key={`${hop.to}:${track.to}`} className="route-track" d={roundedPath(trackPoints(track, frame))} />);
              const a = frame.stations.get(hop.from);
              const b = frame.stations.get(hop.to);
              return a && b ? <path key={hop.to} className="route-walk" d={`M${a.x} ${a.y}L${b.x} ${b.y}`} /> : null;
            })}
          </g>
        )}
        {!compact && frame.lanes.map((lane) => (
          <text key={lane.id} className="lane-name" data-line={sections.tone(lane.id)} x={lane.entryX - 2} y={lane.y - 13}>
            {labelLines(sections.label(lane.id), 13)[0]}
          </text>
        ))}
        {order.map((url) => {
          const point = frame.stations.get(url);
          const page = byUrl.get(url);
          if (!point) return null;
          const isHome = url === startUrl;
          const mark = page ? markOf(page) : "open";
          const name = isHome ? "Start page" : pageName(url, spelling(page));
          const share = weight?.get(url) ?? 0;
          const lines = labelLines(name);
          const radius = layer === "weight" && mark === "open" ? 3 + Math.sqrt(share) * 4.6 : 0;
          const lift = Math.max(14, radius + 6);
          const classes = ["station", isReached(url) ? "is-reached" : "", dims(url) ? "is-dim" : "", lit?.has(url) ? "is-lit" : "",
            url === selected ? "is-selected" : "", url === current ? "is-current" : "", route.includes(url) ? "on-route" : ""].filter(Boolean).join(" ");
          return (
            <g key={url} className={classes} data-station={url} data-line={sections.tone(point.line || OTHER)} transform={`translate(${point.x} ${point.y})`}
              {...(interactive ? {
                role: "button",
                tabIndex: url === tabStop ? 0 : -1,
                "aria-pressed": url === selected,
                "aria-label": `${name}, ${pathOf(url)}. ${page ? `${clicksText(page.depth)}. ${accessText(page)}.` : ""}`,
                onClick: () => { setFocusUrl(url); onSelect?.(url); },
                onKeyDown: (event: KeyboardEvent<SVGGElement>) => move(event, url),
                onFocus: () => setFocusUrl(url),
                onPointerEnter: () => setHover(url),
                onPointerLeave: () => setHover((value) => (value === url ? null : value)),
              } : {})}>
              {interactive && <rect className="station-hit" x={isHome ? -16 : -PITCH_HALF} y={-40} width={isHome ? frame.homeWidth + 32 : PITCH_HALF * 2} height={58} />}
              <circle className="station-focus" r={isHome ? 0 : 12.5} />
              {isHome ? (
                <rect className="home" x={-12} y={-12} width={frame.homeWidth + 24} height={24} rx={12} />
              ) : layer === "weight" && mark === "open" ? (
                <circle className="weight" r={radius} />
              ) : (
                <StationShape mark={mark} />
              )}
              {!compact && !isHome && (
                <text className="station-name" textAnchor="middle" y={lines.length > 1 ? -lift - 14 : -lift}>
                  {lines.map((line, index) => <tspan key={index} x={0} dy={index ? 13.5 : 0}>{index ? line : `${line} `}</tspan>)}
                </text>
              )}
              {layer === "weight" && !compact && hover === url && <text className="station-figure" textAnchor="middle" y={Math.max(28, radius + 15)}>{share.toFixed(1)}%</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}


/** The same network for narrow screens: one vertical strip per line. */
export function LineStrips({ pages, sections, startUrl, selected, lit, onSelect, reached, limit = Infinity }: {
  limit?: number;
  pages: SitePage[];
  sections: SectionIndex;
  startUrl: string;
  selected?: string | null;
  lit?: ReadonlySet<string> | null;
  reached?: ReadonlySet<string> | null;
  onSelect?: (url: string) => void;
}) {
  const shown = pages.filter((page) => page.state !== "redirect" && page.url !== startUrl && (!reached || reached.has(page.url)));
  return (
    <div className="strips">
      {sections.order.slice(0, limit).map((id) => {
        const members = shown.filter((page) => sections.of(page.url) === id).sort((a, b) => (a.depth ?? 99) - (b.depth ?? 99));
        if (!members.length) return null;
        return (
          <section key={id} className="strip" data-line={sections.tone(id)}>
            <h3>{sections.label(id)}</h3>
            <ol>
              {members.map((page) => (
                <li key={page.url} className={`${lit && !lit.has(page.url) ? "is-dim" : ""} mark-row-${markOf(page)}`}>
                  <button type="button" aria-pressed={page.url === selected} onClick={() => onSelect?.(page.url)}>
                    <svg viewBox="-11 -11 22 22" width="22" height="22" aria-hidden="true"><StationShape mark={markOf(page)} /></svg>
                    <span>{pageName(page.url, spelling(page))}</span>
                    <small>{clicksText(page.depth)}</small>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
