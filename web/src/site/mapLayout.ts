import type { SectionIndex } from "./sections";
import type { SitePage } from "./types";

/**
 * A transit diagram of a crawl: sections are lines, pages are stations and
 * every band to the right is one more click from the start page.
 */
const PITCH = 94;
const ROW = 68;
const LANE_GAP = 22;
const LANE_HEAD = 46;
const TOP = 34;
const LEFT = 44;
const TRUNK_STEP = 11;
const ENTRY = 112;
const BAND_PAD = 18;

export type Point = { x: number; y: number };
export type Lane = { id: string; y: number; trunkX: number; entryX: number; connected: boolean };
export type Zone = { depth: number | null; x: number; width: number };
/** A stretch of track that ends at `to`. `from` is a station, or null for the start page. */
export type Track = { to: string; from: string | null; line: string };
export type MapFrame = {
  width: number;
  height: number;
  home: Point;
  homeWidth: number;
  lanes: Lane[];
  zones: Zone[];
  stations: Map<string, Point & { line: string }>;
  tracks: Track[];
};

type Placed = { url: string; band: number; column: number; row: number; from: string | null };
type LanePlan = { id: string; placed: Placed[]; rows: number };

const onMap = (page: SitePage) => page.state !== "redirect";

function planLane(id: string, pages: SitePage[], bands: number, perRow: number): LanePlan {
  const rows: boolean[][] = [];
  const placed = new Map<string, Placed>();
  const isFree = (row: number, from: number, to: number) => {
    for (let band = from; band <= to; band += 1) if (rows[row]?.[band]) return false;
    return true;
  };
  const occupy = (row: number, from: number, to: number) => {
    rows[row] ??= [];
    for (let band = from; band <= to; band += 1) rows[row]![band] = true;
  };

  for (let band = 1; band <= bands; band += 1) {
    const orphanBand = band === bands;
    const here = pages.filter((page) => (page.depth === null ? orphanBand : !orphanBand && page.depth === band));
    const groups = new Map<string, SitePage[]>();
    for (const page of here) {
      const parent = page.parent ? placed.get(page.parent) : undefined;
      const key = !orphanBand && parent && parent.band === band - 1 ? parent.url : "";
      groups.set(key, [...(groups.get(key) ?? []), page]);
    }
    // The last parent on a row carries the line on; earlier ones branch below it without crossing.
    const ordered = [...groups].sort(([a], [b]) => {
      const left = placed.get(a);
      const right = placed.get(b);
      if (!left || !right) return left ? 1 : right ? -1 : 0;
      return left.row - right.row || right.column - left.column;
    });
    for (const [key, members] of ordered) {
      const parent = placed.get(key);
      for (let index = 0; index < members.length; index += perRow) {
        const chunk = members.slice(index, index + perRow);
        const before = [...placed.values()].filter((item) => item.row === 0 && item.band < band).at(-1);
        const origin = parent ?? (orphanBand ? undefined : before);
        let row = origin?.row ?? 0;
        while (!(isFree(row, band, band) && (row === (origin?.row ?? 0) || orphanBand || isFree(row, origin?.band ?? 1, band)))) {
          row += 1;
        }
        occupy(row, row === (origin?.row ?? 0) || orphanBand ? band : (origin?.band ?? 1), band);
        chunk.forEach((page, column) => {
          placed.set(page.url, {
            url: page.url,
            band,
            column,
            row,
            from: column > 0 ? chunk[column - 1]!.url : (origin?.url ?? null),
          });
        });
      }
    }
  }
  return { id, placed: [...placed.values()], rows: Math.max(1, rows.length) };
}

function measure(plans: LanePlan[], bands: number) {
  const columns = Array.from({ length: bands + 1 }, () => 0);
  for (const plan of plans) {
    for (const item of plan.placed) columns[item.band] = Math.max(columns[item.band]!, item.column + 1);
  }
  const trunks = Math.max(1, Math.ceil(plans.length / 2));
  const start = LEFT + trunks * TRUNK_STEP + ENTRY;
  const zones: Zone[] = [{ depth: 0, x: 0, width: start }];
  let x = start;
  for (let band = 1; band <= bands; band += 1) {
    if (!columns[band]) continue;
    const width = columns[band]! * PITCH + BAND_PAD;
    zones.push({ depth: band === bands ? null : band, x, width });
    x += width;
  }
  const height = TOP + plans.reduce((sum, plan) => sum + LANE_HEAD + (plan.rows - 1) * ROW + LANE_GAP, 0) + 10;
  return { zones, width: Math.max(x, start + PITCH), height };
}

export function layoutMap(pages: SitePage[], startUrl: string, sections: SectionIndex, aspect = 1.9): MapFrame {
  const shown = pages.filter((page) => onMap(page) && page.url !== startUrl);
  const deepest = Math.max(1, ...shown.map((page) => page.depth ?? 1));
  const bands = deepest + 1;
  const byLine = sections.order
    .map((id) => ({ id, pages: shown.filter((page) => sections.of(page.url) === id) }))
    .filter((line) => line.pages.length);

  let best: { plans: LanePlan[]; size: ReturnType<typeof measure>; fit: number } | null = null;
  for (let perRow = 3; perRow <= 10; perRow += 1) {
    const plans = byLine.map((line) => planLane(line.id, line.pages, bands, perRow));
    const size = measure(plans, bands);
    const fit = Math.min(aspect / size.width, 1 / size.height);
    if (!best || fit > best.fit * 1.02) best = { plans, size, fit };
  }
  const { plans, size } = best!;

  const stations: MapFrame["stations"] = new Map();
  const tracks: Track[] = [];
  const zoneX = new Map(size.zones.map((zone) => [zone.depth ?? bands, zone.x]));
  const laneYs: number[] = [];
  let y = TOP;
  for (const plan of plans) {
    laneYs.push(y + LANE_HEAD);
    y += LANE_HEAD + (plan.rows - 1) * ROW + LANE_GAP;
  }
  const middle = Math.floor((plans.length - 1) / 2);
  const home: Point = { x: LEFT, y: laneYs[middle] ?? TOP + LANE_HEAD };
  const trunks = Math.max(1, Math.ceil(plans.length / 2));
  const lanes = plans.map((plan, index): Lane => {
    const distance = Math.abs(index - middle);
    const laneY = laneYs[index]!;
    for (const item of plan.placed) {
      stations.set(item.url, {
        x: zoneX.get(item.band)! + BAND_PAD / 2 + PITCH / 2 + item.column * PITCH,
        y: laneY + item.row * ROW,
        line: plan.id,
      });
      if (item.band < bands) tracks.push({ to: item.url, from: item.from, line: plan.id });
    }
    return {
      id: plan.id,
      y: laneY,
      trunkX: LEFT + (trunks - Math.min(distance, trunks)) * TRUNK_STEP,
      entryX: LEFT + trunks * TRUNK_STEP + 14,
      connected: plan.placed.some((item) => item.band < bands),
    };
  });
  stations.set(startUrl, { ...home, line: "" });
  return { ...size, home, homeWidth: trunks * TRUNK_STEP, lanes, stations, tracks };
}

/** The bends of one track: level, 45 degrees, level. */
export function trackPoints(track: Track, frame: MapFrame): Point[] {
  const end = frame.stations.get(track.to);
  const lane = frame.lanes.find((item) => item.id === track.line);
  if (!end || !lane) return [];
  if (track.from !== null) {
    const start = frame.stations.get(track.from);
    if (!start) return [];
    const drop = end.y - start.y;
    if (Math.abs(drop) < 1) return [start, end];
    if (start.x + Math.abs(drop) < end.x - 12) return [start, { x: start.x + Math.abs(drop), y: end.y }, end];
    return [start, { x: start.x, y: end.y - Math.sign(drop) * 20 }, { x: start.x + 20, y: end.y }, end];
  }
  const rise = lane.y - frame.home.y;
  const points: Point[] = [];
  if (Math.abs(rise) < 1) points.push(frame.home);
  else {
    const chamfer = Math.min(Math.abs(rise), 20);
    points.push(
      { x: lane.trunkX, y: frame.home.y },
      { x: lane.trunkX, y: lane.y - Math.sign(rise) * chamfer },
      { x: lane.trunkX + chamfer, y: lane.y },
    );
  }
  const drop = end.y - lane.y;
  if (drop > 1) {
    const branch = lane.entryX + 92;
    points.push(
      { x: branch - 16, y: lane.y },
      { x: branch, y: lane.y + 16 },
      { x: branch, y: end.y - 16 },
      { x: branch + 16, y: end.y },
    );
  }
  points.push(end);
  return points;
}

export function roundedPath(points: Point[], radius = 12): string {
  if (points.length < 2) return "";
  const [first, ...rest] = points;
  let path = `M${first!.x} ${first!.y}`;
  rest.forEach((point, index) => {
    const next = rest[index + 1];
    const previous = points[index]!;
    if (!next) {
      path += `L${point.x} ${point.y}`;
      return;
    }
    const toward = (target: Point) => {
      const length = Math.hypot(target.x - point.x, target.y - point.y) || 1;
      const step = Math.min(radius, length / 2);
      return { x: point.x + ((target.x - point.x) / length) * step, y: point.y + ((target.y - point.y) / length) * step };
    };
    const enter = toward(previous);
    const leave = toward(next);
    path += `L${enter.x} ${enter.y}Q${point.x} ${point.y} ${leave.x} ${leave.y}`;
  });
  return path;
}

/** Glide between two layouts while a live crawl keeps adding pages. */
export function blendFrames(from: MapFrame, to: MapFrame, amount: number): MapFrame {
  if (amount >= 1) return to;
  const mix = (a: number, b: number) => a + (b - a) * amount;
  const stations: MapFrame["stations"] = new Map();
  for (const [url, target] of to.stations) {
    const origin = from.stations.get(url);
    stations.set(url, origin ? { ...target, x: mix(origin.x, target.x), y: mix(origin.y, target.y) } : target);
  }
  return {
    ...to,
    width: mix(from.width, to.width),
    height: mix(from.height, to.height),
    home: { x: mix(from.home.x, to.home.x), y: mix(from.home.y, to.home.y) },
    homeWidth: mix(from.homeWidth, to.homeWidth),
    lanes: to.lanes.map((lane) => {
      const origin = from.lanes.find((item) => item.id === lane.id);
      if (!origin) return lane;
      return {
        ...lane,
        y: mix(origin.y, lane.y),
        trunkX: mix(origin.trunkX, lane.trunkX),
        entryX: mix(origin.entryX, lane.entryX),
      };
    }),
    zones: to.zones.map((zone, index) => {
      const origin = from.zones[index];
      return origin ? { ...zone, x: mix(origin.x, zone.x), width: mix(origin.width, zone.width) } : zone;
    }),
    stations,
  };
}

/** Clicks from the start page to `url`, as the crawler first found it. */
export function clickRoute(pages: Map<string, SitePage>, url: string): string[] {
  const route: string[] = [];
  let current: string | null = url;
  while (current && !route.includes(current)) {
    route.unshift(current);
    current = pages.get(current)?.parent ?? null;
  }
  return route;
}

/** Track ending at `to`, walked back to `from`; null when the click jumps between lines. */
export function tracksBetween(frame: MapFrame, from: string, to: string, startUrl: string): Track[] | null {
  const byEnd = new Map(frame.tracks.map((track) => [track.to, track]));
  const walked: Track[] = [];
  let current = to;
  for (let guard = 0; guard < 80; guard += 1) {
    const track = byEnd.get(current);
    if (!track) return null;
    walked.unshift(track);
    const origin = track.from ?? startUrl;
    if (origin === from) return walked;
    if (origin === startUrl) return null;
    current = origin;
  }
  return null;
}

export function labelLines(name: string, limit = 15): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of name.split(" ")) {
    const piece = word.length > limit ? `${word.slice(0, limit - 1)}…` : word;
    if (!current) current = piece;
    else if (`${current} ${piece}`.length <= limit) current += ` ${piece}`;
    else {
      lines.push(current);
      current = piece;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= 2) return lines;
  const second = lines[1]!;
  return [lines[0]!, `${second.slice(0, limit - 1)}…`];
}
