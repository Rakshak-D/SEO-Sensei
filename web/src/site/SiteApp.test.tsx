import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetSession } from "./api";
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
  forgetSession();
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

async function check(address: string, button = "Check my website") {
  const box = await screen.findByLabelText("Your website’s address");
  await userEvent.clear(box);
  await userEvent.type(box, address);
  await userEvent.click(screen.getByRole("button", { name: button }));
}
const sent = (path: string) => calls.filter((call) => call.path === path);

describe("starting a check", () => {
  it("opens the report and warns when the browser can't store it", async () => {
    handlers["/crawl"] = () => lines(events);
    render(<SiteApp />);
    await check("saltmarsh.example");
    expect(await screen.findByRole("heading", { level: 1, name: "saltmarsh.example" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "3 of your 53 pages can’t appear in search" })).toBeInTheDocument();
    expect(sent("/crawl")[0]!.body).toEqual({ url: "https://saltmarsh.example/", scope: "site" });
    expect(sent("/crawl")[0]!.headers.get("X-CSRF-Token")).toBe(session.csrf_token);
    // jsdom has no IndexedDB, which is what a locked-down browser looks like.
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t save the report");
  });

  it("can check just one page", async () => {
    handlers["/crawl"] = () => json({ error: { code: "invalid_url", message: "x" } }, 422);
    render(<SiteApp />);
    await userEvent.click(await screen.findByRole("radio", { name: "Just one page" }));
    await check("saltmarsh.example/help/", "Check this page");
    await waitFor(() => expect(sent("/crawl")[0]!.body).toEqual({ url: "https://saltmarsh.example/help/", scope: "page" }));
  });

  it("fills in what the extension sent and waits for a click", async () => {
    window.history.replaceState({}, "", "/?check-page=https%3A%2F%2Fa.example%2Fb");
    render(<SiteApp />);
    expect(await screen.findByLabelText("Your website’s address")).toHaveValue("https://a.example/b");
    expect(screen.getByRole("radio", { name: "Just one page" })).toBeChecked();
    expect(sent("/crawl")).toHaveLength(0);
  });

  it("offers the address a site moved to and checks it only when asked", async () => {
    handlers["/crawl"] = () => lines([{ type: "failure", code: "moved_host", message: "This address redirects elsewhere.", suggested_url: "https://www.other.example/" }]);
    render(<SiteApp />);
    await check("other.example");
    const retry = await screen.findByRole("button", { name: "Check www.other.example instead" });
    expect(sent("/crawl")).toHaveLength(1);
    await userEvent.click(retry);
    await waitFor(() => expect(sent("/crawl").at(-1)!.body).toMatchObject({ url: "https://www.other.example/" }));
  });

  it("explains a limit, a bad address and a server with checks switched off", async () => {
    handlers["/crawl"] = () => json({ error: { code: "rate_limited", message: "x" } }, 429, { "Retry-After": "600" });
    const { unmount } = render(<SiteApp />);
    await check("not a site");
    expect(screen.getByText(/doesn[’']t look like a web address/)).toBeInTheDocument();
    expect(sent("/crawl")).toHaveLength(0);
    await check("a.example");
    expect(await screen.findByText(/reached the limit for now. Try again in about 10 minutes/)).toBeInTheDocument();
    unmount();
    forgetSession();
    handlers["/session"] = () => json({}, 404);
    render(<SiteApp />);
    expect((await screen.findAllByText(/live checks switched off/)).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Check my website" })).toBeDisabled();
  });

  it("reuses its session, and replaces one the server no longer knows", async () => {
    let refused = false;
    handlers["/crawl"] = () => {
      if (refused) return lines([{ type: "failure", code: "x", message: "Site is down.", suggested_url: null }]);
      refused = true;
      return json({ error: { code: "guest_session_required", message: "x" } }, 401);
    };
    render(<SiteApp />);
    await check("a.example");
    expect(await screen.findByText("Site is down.")).toBeInTheDocument();
    await check("b.example");
    await waitFor(() => expect(sent("/crawl")).toHaveLength(3));
    expect(sent("/session")).toHaveLength(2);
  });
});

describe("working in a report", () => {
  const open = async (search: string) => {
    window.history.replaceState({}, "", search);
    render(<SiteApp />);
    await screen.findByRole("heading", { level: 1, name: "saltmarsh.example" });
  };

  it("answers what, why, where and how for an issue, and moves it to fixed", async () => {
    await open("/?crawl=example&tab=issues&issue=noindex");
    const issue = within(screen.getByRole("article"));
    for (const name of ["Pages that tell Google to stay away", "Why it matters", "How to fix it", "2 pages affected", "Check that it worked"]) {
      expect(issue.getByRole("heading", { name })).toBeInTheDocument();
    }
    await userEvent.click(issue.getByRole("button", { name: "Mark as fixed" }));
    expect(screen.getByRole("radio", { name: "Fixed 1" })).toBeInTheDocument();
  });

  it("checks a fix by reading the pages again", async () => {
    const pages = events.flatMap((event) => (event.type === "page" ? [event.page] : []));
    handlers["/crawl"] = () => lines(events);
    handlers["/recheck"] = (init) => json({ pages: JSON.parse(String(init.body)).urls.map((url: string) => ({ ...pages.find((page) => page.url === url)!, barrier: url.includes("vessay") ? "noindex" : null })) });
    render(<SiteApp />);
    await check("saltmarsh.example");
    await userEvent.click(await screen.findByRole("link", { name: /^Issues/ }));
    await userEvent.click(within(screen.getByRole("article")).getByRole("button", { name: "Check again" }));
    const issue = within(screen.getByRole("article"));
    expect(await issue.findByText("Fixed")).toBeInTheDocument();
    expect(issue.getByText("Still there")).toBeInTheDocument();
    expect(sent("/recheck")).toHaveLength(1);
  });

  it("puts drafts in editable boxes with the quote they rest on", async () => {
    handlers["/drafts"] = (init) => json({ drafts: JSON.parse(String(init.body)).pages.map((page: { url: string }) => ({ url: page.url, text: `Draft for ${new URL(page.url).pathname}`, quote: "Sailing times", supported: true, concern: null })) });
    await open("/?crawl=example&tab=issues&issue=duplicate_title");
    await userEvent.click(screen.getByRole("button", { name: /^Write .*titles/ }));
    const box = await screen.findByDisplayValue("Draft for /timetables/winter/");
    expect(screen.getAllByText("From the page: “Sailing times”").length).toBeGreaterThan(1);
    await userEvent.type(box, "!");
    expect(screen.getByDisplayValue("Draft for /timetables/winter/!")).toBeInTheDocument();
  });

  it("shows only quoted points in an answer and none when nothing could be quoted", async () => {
    handlers["/ask"] = () => json({ answer: "Dogs go free.", claims: [{ statement: "Dogs travel free.", url: "https://saltmarsh.example/help/dogs/", quote: "Dogs travel free on leads." }], discarded: 2 });
    await open("/?crawl=example");
    await userEvent.click(screen.getByText("Ask a question about what your pages say"));
    const box = screen.getByRole("textbox");
    await userEvent.type(box, "Can I bring a dog?{Enter}");
    expect(await screen.findByText("“Dogs travel free on leads.”")).toBeInTheDocument();
    handlers["/ask"] = () => json({ answer: "Ferries are run by pirates.", claims: [], discarded: 1 });
    await userEvent.type(box, "Who runs it?{Enter}");
    await waitFor(() => expect(sent("/ask")).toHaveLength(2));
    expect(await screen.findByText(/couldn’t back an answer with a quote/)).toBeInTheDocument();
    expect(screen.queryByText(/pirates/)).not.toBeInTheDocument();
  });

  it("works without AI", async () => {
    handlers["/session"] = () => json({ ...session, ai_available: false });
    await open("/?crawl=example&tab=issues&issue=duplicate_title");
    expect(screen.getByRole("heading", { name: "How to fix it" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Write|Show me the steps/ })).not.toBeInTheDocument();
  });

  it("says so when a report is not in this browser", async () => {
    window.history.replaceState({}, "", "/?crawl=gone");
    render(<SiteApp />);
    expect(await screen.findByRole("heading", { name: "That report isn’t in this browser" })).toBeInTheDocument();
  });
});
