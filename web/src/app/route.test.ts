import { describe, expect, it } from "vitest";
import { routeFromSearch, routeSearch } from "./route";

describe("operator review routes", () => {
  it("round-trips a filtered findings view", () => {
    const search = routeSearch({ view: "findings", mode: "all", q: "title", status: "fail", check: "", source: "live", operator: true });
    expect(routeFromSearch(search)).toEqual({ view: "findings", mode: "all", q: "title", status: "fail", check: "", source: "live", operator: true });
  });

  it.each([
    ["", false],
    ["?crawl=example&tab=jobs", false],
    ["?view=overview&source=guest", false],
    ["?view=xray", false],
    ["?access=operator", true],
    ["?view=overview&source=demo", true],
  ])("decides which app %s opens", (search, operator) => {
    expect(routeFromSearch(search).operator).toBe(operator);
  });
});
