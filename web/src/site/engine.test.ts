import { describe, expect, it } from "vitest";
import { ApiError, normalizeAddress, parseLines } from "./api";
import { compareCrawls } from "./compare";
import { exampleCrawls } from "./testing";
import { briefMarkdown, jobMarkdown, pagesCsv } from "./exporters";
import { clickRoute, layoutMap, trackPoints, tracksBetween } from "./mapLayout";
import { readRoute, writeRoute } from "./route";
import { indexSections, OTHER, pageName } from "./sections";
import { emptyWork } from "./store";
import type { CrawlEvent, SitePage } from "./types";

const [earlier, latest] = exampleCrawls();
const start = latest.start.start_url;
const page = (url: string, more: Partial<SitePage> = {}): SitePage => ({ ...latest.pages[1]!, url, parent: "https://a.example/", depth: 1, state: "ok", barrier: null, ...more });

describe("map layout", () => {
  const sections = indexSections(latest.pages, start);
  const frame = layoutMap(latest.pages, start, sections, 2);

  it("gives every page that is not a redirect its own station", () => {
    const shown = latest.pages.filter((item) => item.state !== "redirect");
    expect(frame.stations.size).toBe(shown.length);
    const spots = [...frame.stations.values()].map(({ x, y }) => `${Math.round(x)},${Math.round(y)}`);
    expect(new Set(spots).size).toBe(spots.length);
  });

  it("puts each page in the band for its click depth", () => {
    for (const item of latest.pages) {
      const point = frame.stations.get(item.url);
      if (!point || item.url === start) continue;
      const zone = frame.zones.find((candidate) => point.x >= candidate.x && point.x < candidate.x + candidate.width);
      expect(zone?.depth).toBe(item.depth);
    }
  });

  it("draws level or 45 degree track and leaves unlinked pages off it", () => {
    for (const track of frame.tracks) {
      const points = trackPoints(track, frame);
      expect(points.length).toBeGreaterThan(1);
      points.slice(1).forEach((point, index) => {
        const dx = Math.abs(point.x - points[index]!.x);
        const dy = Math.abs(point.y - points[index]!.y);
        expect(dx < 0.5 || dy < 0.5 || Math.abs(dx - dy) < 0.5).toBe(true);
      });
    }
    const unlinked = latest.pages.filter((item) => item.depth === null && item.state === "ok");
    expect(unlinked.length).toBeGreaterThan(0);
    for (const item of unlinked) expect(frame.tracks.some((track) => track.to === item.url)).toBe(false);
  });

  it("follows the clicks that lead to a page", () => {
    const pages = new Map(latest.pages.map((item) => [item.url, item]));
    const target = `${start}islands/vessay/bird-reserve/`;
    const route = clickRoute(pages, target);
    expect(route[0]).toBe(start);
    expect(route).toHaveLength(pages.get(target)!.depth! + 1);
    expect(tracksBetween(frame, route.at(-2)!, target, start)).not.toBeNull();
  });

  it("survives a single page and a large flat site", () => {
    const home = page("https://a.example/", { depth: 0, parent: null });
    expect(layoutMap([home], home.url, indexSections([home], home.url)).stations.size).toBe(1);
    const flat = [home, ...Array.from({ length: 120 }, (_, i) => page(`https://a.example/s${i % 14}/p${i}/`))];
    const index = indexSections(flat, home.url);
    expect(index.order.length).toBeLessThanOrEqual(8);
    expect(layoutMap(flat, home.url, index).stations.size).toBe(121);
  });
});

describe("sections", () => {
  it("looks inside a folder that holds the whole site", () => {
    const urls = ["docs/a/1", "docs/a/2", "docs/b/1", "docs/b/2", "docs/b/3", "docs/c", "about"].map((path) => page(`https://a.example/${path}`));
    expect(indexSections(urls, "https://a.example/").order).toEqual(["docs/a", "docs/b", OTHER]);
  });

  it("does not count a redirect as a page in a section", () => {
    const pages = [page("https://a.example/start"), page("https://a.example/start/", { state: "redirect" }), page("https://a.example/x/1"), page("https://a.example/x/2")];
    expect(indexSections(pages, "https://a.example/").order).toEqual([OTHER, "x"].reverse());
  });

  it("names pages from the address and borrows the page's own capitals", () => {
    expect(pageName("https://a.example/routes/port-ansel-holm/", "Port Ansel to Holm ferry")).toBe("Port Ansel Holm");
    expect(pageName("https://a.example/journal/page/2/")).toBe("Page 2");
  });
});

describe("comparing crawls", () => {
  it("reports what was fixed, what is new and what opened up", () => {
    const change = compareCrawls(earlier, latest);
    expect(change.jobs.find((job) => job.id === "noindex")).toMatchObject({ state: "changed", before: 4, after: 2 });
    expect(change.jobs.find((job) => job.id === "near_duplicates")).toMatchObject({ state: "new", before: 0 });
    expect(change.opened.map((item) => item.url.replace(start, ""))).toContain("help/baggage/"); // was a 404
    expect(change.opened).toHaveLength(5);
    expect(change.closed.map((item) => item.url)).toEqual([`${start}islands/vessay/`]);
  });

  it("finds nothing when a crawl is compared with itself", () => {
    const change = compareCrawls(latest, latest);
    expect([change.jobs, change.added, change.removed, change.opened, change.closed, change.retitled].flat()).toEqual([]);
  });

  it("flags a job marked done before a crawl that still finds it", () => {
    const before = compareCrawls(earlier, latest, { noindex: { status: "done", at: "2026-12-01T00:00:00Z" } });
    expect(before.stillPresent.map((job) => job.id)).toEqual(["noindex"]);
    const after = compareCrawls(earlier, latest, { noindex: { status: "done", at: "2026-12-30T00:00:00Z" } });
    expect(after.stillPresent).toEqual([]);
  });
});

describe("exports", () => {
  it("keeps page text from running as a spreadsheet formula or breaking a row", () => {
    const hostile = { ...latest, pages: [page(`${start}x`, { title: '=HYPERLINK("http://evil.example")', description: 'a "b", c\nd' })] };
    const csv = pagesCsv(hostile);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.example"")"`);
    expect(csv).toContain('"a ""b"", c\nd"');
  });

  it("escapes page text in Markdown and outgrows any fence inside a snippet", () => {
    const job = { ...latest.report.jobs[0]!, title: "Fix <img src=x> [a](b)", snippet: "```\n<b>", items: [] };
    const text = jobMarkdown(job);
    expect(text).toContain("Fix \\<img src=x\\> \\[a\\](b)");
    expect(text).toContain("````html");
  });

  it("leaves finished jobs out of the brief and carries drafts with their page", () => {
    const url = `${start}timetables/summer/`;
    const work = { ...emptyWork("saltmarsh.example"), statuses: { noindex: { status: "done" as const, at: "" } }, drafts: { [`title:${url}`]: "Summer sailings" } };
    const brief = briefMarkdown(latest, work);
    expect(brief).not.toContain("Remove noindex");
    expect(brief).toContain("Draft title: Summer sailings");
  });
});

describe("addresses and streams", () => {
  it.each([
    ["example.com", "https://example.com/"],
    [" http://example.com/a#b ", "http://example.com/a"],
    ["not a site", null],
    ["localhost", null],
    ["javascript:alert(1)", null],
    ["ftp://example.com", null],
  ])("reads %s", (value, expected) => expect(normalizeAddress(value)).toBe(expected));

  const stream = (chunks: Uint8Array[]) => new ReadableStream<Uint8Array>({ start(controller) { chunks.forEach((chunk) => controller.enqueue(chunk)); controller.close(); } });
  const failure = { type: "failure", code: "x", message: "Grüße", suggested_url: null };

  it("joins events split anywhere, even inside a character", async () => {
    const bytes = new TextEncoder().encode(`${JSON.stringify(failure)}\n\n${JSON.stringify(failure)}\n`);
    const cut = bytes.indexOf(0xc3) + 1;
    const events: CrawlEvent[] = [];
    for await (const event of parseLines(stream([bytes.slice(0, cut), bytes.slice(cut, cut + 30), bytes.slice(cut + 30)]))) events.push(event);
    expect(events).toEqual([failure, failure]);
  });

  it.each([["truncated", '{"type":"fail', "interrupted"], ["unknown", '{"type":"surprise"}\n', "contract_error"]])("rejects a %s event", async (_, text, code) => {
    const read = async () => { for await (const event of parseLines(stream([new TextEncoder().encode(text)]))) void event; };
    await expect(read()).rejects.toMatchObject({ code } satisfies Partial<ApiError>);
  });

  it("keeps page and job addresses through a reload", () => {
    const route = { crawl: "abc", tab: "jobs" as const, page: "https://a.example/?q=1&b=2", job: "title:x" };
    expect(readRoute(new URL(writeRoute(route), "http://x.example").search)).toEqual(route);
  });
});
