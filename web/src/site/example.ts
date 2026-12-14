import { z } from "zod";
import { answerSchema, draftSchema, eventSchema, type Crawl, type CrawlEvent } from "./types";

const EXAMPLE_AI = z.object({
  model: z.string(),
  titles: z.array(draftSchema),
  ask: answerSchema.extend({ question: z.string() }),
});
export type ExampleAi = z.infer<typeof EXAMPLE_AI>;

export const EXAMPLE_ID = "example";
const recordingSchema = z.object({
  crawls: z.array(z.object({ id: z.string(), at: z.string(), events: z.array(eventSchema) })),
});

export type ExampleRecording = { latest: Crawl; earlier: Crawl; events: CrawlEvent[] };

export function crawlFromEvents(id: string, at: string, events: CrawlEvent[], example: boolean): Crawl | null {
  let start: Crawl["start"] | null = null;
  let report: Crawl["report"] | null = null;
  const pages: Crawl["pages"] = [];
  for (const event of events) {
    if (event.type === "start") start = event;
    else if (event.type === "page") pages.push(event.page);
    else if (event.type === "report") report = event;
  }
  return start && report ? { id, at, example, start, pages: settleRoutes(pages, report), report } : null;
}

/** A page can be read from the sitemap before a link to it turns up, so the shortest click route is settled at the end. */
function settleRoutes(pages: Crawl["pages"], report: Crawl["report"]): Crawl["pages"] {
  const depths = new Map(report.positions.map((position) => [position.url, position.depth]));
  return pages.map((page) => {
    const depth = depths.has(page.url) ? depths.get(page.url)! : page.depth;
    if (!depth) return { ...page, depth, parent: null };
    const fits = (parent: string) => depths.get(parent) === depth - 1;
    if (page.parent && fits(page.parent)) return { ...page, depth };
    const parent = pages.find((other) => fits(other.url) && other.links.some((link) => link.url === page.url));
    return { ...page, depth, parent: parent?.url ?? page.parent };
  });
}

async function fetchFixture(name: string): Promise<unknown> {
  const response = await fetch(`/fixtures/${name}`);
  if (!response.ok) throw new Error("The example crawl couldn't be loaded.");
  return response.json();
}

let recording: Promise<ExampleRecording> | null = null;

export function loadExample(): Promise<ExampleRecording> {
  recording ??= (async () => {
    const { crawls } = recordingSchema.parse(await fetchFixture("saltmarsh.json"));
    const [earlier, latest] = crawls.map((item) => crawlFromEvents(item.id, item.at, item.events, true));
    if (!earlier || !latest) throw new Error("The example crawl is incomplete.");
    return { earlier, latest, events: crawls[1]?.events ?? [] };
  })().catch((error: unknown) => {
    recording = null;
    throw error;
  });
  return recording;
}

export async function loadExampleAi(): Promise<ExampleAi> {
  return EXAMPLE_AI.parse(await fetchFixture("saltmarsh-ai.json"));
}
