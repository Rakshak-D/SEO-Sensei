import { readFileSync } from "node:fs";
import { crawlFromEvents } from "./example";
import { eventSchema, type Crawl, type CrawlEvent } from "./types";

export const readFixture = (name: string) => JSON.parse(readFileSync(`public/fixtures/${name}`, "utf8"));

/** The two recorded example crawls, oldest first. For tests only. */
export function exampleCrawls(): [Crawl, Crawl] {
  return readFixture("saltmarsh.json").crawls.map((item: { id: string; at: string; events: CrawlEvent[] }) =>
    crawlFromEvents(item.id, item.at, item.events.map((event) => eventSchema.parse(event)), true)!);
}
