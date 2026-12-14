import type { SVGProps } from "react";

function Icon({ children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg className="icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="square" aria-hidden="true" focusable="false" {...props}>{children}</svg>
  );
}

export const ArrowIcon = () => <Icon><path d="M3 10h13M11 5l5 5-5 5" /></Icon>;
export const BackIcon = () => <Icon><path d="M17 10H4M9 5l-5 5 5 5" /></Icon>;
export const CloseIcon = () => <Icon><path d="M5 5l10 10M15 5L5 15" /></Icon>;
export const PlusIcon = () => <Icon><path d="M10 4v12M4 10h12" /></Icon>;
export const MinusIcon = () => <Icon><path d="M4 10h12" /></Icon>;
export const ExternalIcon = () => <Icon><path d="M8 4H4v12h12v-4M11 4h5v5M16 4l-7 7" /></Icon>;
export const SortIcon = ({ down }: { down: boolean }) => <Icon width="12" height="12"><path d={down ? "M4 7l6 6 6-6" : "M4 13l6-6 6 6"} /></Icon>;

/** Station marks, shared by the map and every list so a shape always means the same thing. */
export type Mark = "open" | "barred" | "broken" | "unlinked";

export function StationShape({ mark, x = 0, y = 0, r = 7 }: { mark: Mark; x?: number; y?: number; r?: number }) {
  const s = r / 7;
  return (
    <g className={`station-shape mark-${mark}`} transform={`translate(${x} ${y}) scale(${s})`}>
      {mark === "barred" && <><circle r="8.5" className="shape-red" /><rect x="-5" y="-1.7" width="10" height="3.4" className="shape-white" /></>}
      {mark === "broken" && <><circle r="8.5" className="shape-white" /><path d="M-5.5-5.5l11 11M5.5-5.5l-11 11" className="shape-cross" /></>}
      {mark === "unlinked" && <circle r="7" className="shape-dashed" />}
      {mark === "open" && <circle r="6.5" className="shape-open" />}
    </g>
  );
}

/** Beside text, a page in good standing gets a tick. The map keeps its plain circles. */
export function MarkIcon({ mark, station = false }: { mark: Mark; station?: boolean }) {
  return (
    <svg className="mark-icon" viewBox="-10 -10 20 20" width="20" height="20" aria-hidden="true">
      {mark === "open" && !station ? <><circle r="8.5" className="mark-good" /><path d="M-4 .3-1 3.300 4.300-3" className="mark-tick" /></> : <StationShape mark={mark} />}
    </svg>
  );
}
