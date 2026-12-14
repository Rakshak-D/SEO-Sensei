import { describe, expect, it } from "vitest";
import { exampleCrawls, readFixture as read } from "./testing";
import { answerSchema, draftSchema, eventSchema } from "./types";

describe("recorded example", () => {
  it("matches the contract the browser expects from the server", () => {
    const problems: string[] = [];
    for (const crawl of read("saltmarsh.json").crawls) {
      for (const event of crawl.events) {
        const result = eventSchema.safeParse(event);
        if (!result.success) problems.push(...result.error.issues.map((issue) => `${event.type} ${issue.path.slice(-3).join(".")}: ${issue.message}`));
      }
    }
    expect([...new Set(problems)]).toEqual([]);
  });

  it("only shows recorded AI quotes that are on the quoted page", () => {
    const [, latest] = exampleCrawls();
    const ai = read("saltmarsh-ai.json");
    const quotes = [...ai.titles.map((item: unknown) => draftSchema.parse(item)), ...answerSchema.parse(ai.ask).claims];
    for (const { url, quote } of quotes) {
      const page = latest!.pages.find((item) => item.url === url)!;
      expect([page.title, page.description, ...page.h1, page.excerpt].join(" ")).toContain(quote);
    }
  });
});
