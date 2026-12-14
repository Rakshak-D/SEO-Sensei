import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SiteApp } from "./SiteApp";
import { readFixture } from "./testing";
import type { CrawlEvent } from "./types";

const session = { csrf_token: "c".repeat(43), expires_in: 3600, bot_check_required: false, turnstile_sitekey: null, turnstile_action: null, crawl_max_pages: 40, ai_available: true };
const events: CrawlEvent[] = readFixture("saltmarsh.json").crawls[1].events;
const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const lines = (items: unknown[]) => new Response(items.map((item) => JSON.stringify(item)).join("\n") + "\n", { status: 200 });

type Handler = (init: RequestInit) => Response | Promise<Response>;
let handlers: Record<string, Handler>;
let calls: { path: string; body: Record<string, unknown> | null; headers: Headers }[];

beforeEach(() => {
  window.history.replaceState({}, "", "/");
  window.scrollTo = vi.fn() as never;
  calls = [];
  handlers = { "/session": () => json(session) };
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit = {}) => {
    if (input.startsWith("/fixtures/")) return json(readFixture(input.slice(10)));
    const path = input.replace("/api/guest/v1", "");
    calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : null, headers: new Headers(init.headers) });
    return handlers[path]?.(init) ?? json({}, 404);
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function crawlFrom(address: string) {
  await userEvent.type((await screen.findAllByLabelText("Website address"))[0]!, address);
  await userEvent.click(screen.getAllByRole("button", { name: "Crawl site" })[0]!);
}

describe("crawling from the landing page", () => {
  it("reads the stream, opens the result and warns when the browser can't store it", async () => {
    handlers["/crawl"] = () => lines(events);
    render(<SiteApp />);
    await crawlFrom("saltmarsh.example");
    expect(await screen.findByRole("heading", { level: 1, name: "saltmarsh.example" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "50 of 53 pages are open to search engines." })).toBeInTheDocument();
    const crawl = calls.find((call) => call.path === "/crawl")!;
    expect(crawl.body).toEqual({ url: "https://saltmarsh.example/" });
    expect(crawl.headers.get("X-CSRF-Token")).toBe(session.csrf_token);
    // jsdom has no IndexedDB, which is what a locked-down browser looks like.
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t save the crawl");
  });

  it("offers the address a site moved to and crawls it only when asked", async () => {
    handlers["/crawl"] = () => lines([{ type: "failure", code: "moved_host", message: "This address redirects elsewhere.", suggested_url: "https://www.other.example/" }]);
    render(<SiteApp />);
    await crawlFrom("other.example");
    const retry = await screen.findByRole("button", { name: "Crawl www.other.example instead" });
    expect(calls.filter((call) => call.path === "/crawl")).toHaveLength(1);
    await userEvent.click(retry);
    await waitFor(() => expect(calls.filter((call) => call.path === "/crawl").at(-1)!.body).toEqual({ url: "https://www.other.example/" }));
  });

  it("explains a limit, a bad address and a server without crawling", async () => {
    handlers["/crawl"] = () => json({ error: { code: "rate_limited", message: "x" } }, 429, { "Retry-After": "600" });
    const { unmount } = render(<SiteApp />);
    await crawlFrom("not a site");
    expect(screen.getByText(/doesn't look like a web address/)).toBeInTheDocument();
    expect(calls.some((call) => call.path === "/crawl")).toBe(false);
    await userEvent.clear(screen.getAllByLabelText("Website address")[0]!);
    await crawlFrom("a.example");
    expect(await screen.findByText(/reached the limit for now. Try again in about 10 minutes/)).toBeInTheDocument();
    unmount();
    handlers["/session"] = () => json({}, 404);
    render(<SiteApp />);
    expect((await screen.findAllByText(/live crawling switched off/)).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Crawl site" })[0]).toBeDisabled();
  });
});

describe("working in the example", () => {
  const open = async (search: string) => {
    window.history.replaceState({}, "", search);
    render(<SiteApp />);
    await screen.findByRole("heading", { level: 1, name: "saltmarsh.example" });
  };

  it("moves a job to done and keeps it out of the open list", async () => {
    await open("/?crawl=example&tab=jobs&job=noindex");
    const detail = within(screen.getByRole("article"));
    await userEvent.click(detail.getByRole("radio", { name: "Done" }));
    expect(detail.getByText(/Crawl again to confirm it/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Jobs" })).queryByRole("button", { name: /Remove noindex/ })).not.toBeInTheDocument();
  });

  it("puts drafts in editable boxes with the quote they rest on", async () => {
    handlers["/drafts"] = (init) => json({ drafts: JSON.parse(String(init.body)).pages.map((page: { url: string }) => ({ url: page.url, text: `Draft for ${new URL(page.url).pathname}`, quote: "Sailing times", supported: true, concern: null })) });
    await open("/?crawl=example&tab=jobs&job=duplicate_title");
    await userEvent.click(screen.getByRole("button", { name: "Draft 7 titles" }));
    const box = await screen.findByDisplayValue("Draft for /timetables/winter/");
    expect(screen.getAllByText("From the page: “Sailing times”")).toHaveLength(7);
    await userEvent.type(box, "!");
    expect(screen.getByDisplayValue("Draft for /timetables/winter/!")).toBeInTheDocument();
  });

  it("shows only quoted points in an answer and none when nothing could be quoted", async () => {
    handlers["/ask"] = () => json({ answer: "Dogs go free.", claims: [{ statement: "Dogs travel free.", url: "https://saltmarsh.example/help/dogs/", quote: "Dogs travel free on leads." }], discarded: 2 });
    await open("/?crawl=example&tab=ask");
    await userEvent.type(screen.getByLabelText("Question"), "Can I bring a dog?{Enter}");
    expect(await screen.findByText("“Dogs travel free on leads.”")).toBeInTheDocument();
    expect(screen.getByText(/2 unsupported points were removed/)).toBeInTheDocument();
    handlers["/ask"] = () => json({ answer: "Ferries are run by pirates.", claims: [], discarded: 1 });
    await userEvent.type(screen.getByLabelText("Question"), "Who runs it?{Enter}");
    expect(await screen.findByText(/couldn’t back an answer with a quote/)).toBeInTheDocument();
    expect(screen.queryByText(/pirates/)).not.toBeInTheDocument();
  });

  it("says so when a crawl is not in this browser", async () => {
    window.history.replaceState({}, "", "/?crawl=gone");
    render(<SiteApp />);
    expect(await screen.findByRole("heading", { name: "That crawl isn’t in this browser" })).toBeInTheDocument();
  });
});
