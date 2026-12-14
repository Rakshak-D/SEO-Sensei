import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect, test, type BrowserContext, type CDPSession, type Page } from "@playwright/test";

/*
 * The extension is loaded exactly as shipped. DevTools' triggerAction stands in for a click on the
 * toolbar icon, which is what grants activeTab: opening the popup any other way gives it no access.
 */
const directory = resolve("../frontend");
type Sent = { status?: number; headers?: Record<string, string>; body?: string };
type Extension = { context: BrowserContext; page: Page; id: string };

const good = (more = "", head = "") => `<!doctype html><html lang="en"><head><title>Taking a dog on the ferry to Skerra island</title>
<meta name="description" content="Dogs travel free on every sailing. What to bring, where to sit and how to book a space on deck.">
<meta name="viewport" content="width=device-width"><meta property="og:title" content="Dogs"><meta property="og:description" content="Dogs travel free"><meta property="og:image" content="/dog.png">
${head}</head><body><h1>Taking a dog</h1><p>${"Dogs are welcome on deck two. ".repeat(30)}</p>${more}</body></html>`;

let profile: string;
let browser: CDPSession;
let extension: Extension;
let options: Page;
let server: Server;
let site: string;
let pages: Record<string, (signedIn: boolean) => Sent>;

test.beforeEach(async () => {
  pages = {};
  server = createServer((request, response) => {
    const { status = 200, headers = {}, body = "" } = (pages[request.url ?? ""]?.(Boolean(request.headers.cookie)) ?? (request.url!.startsWith("/?") ? { body: good() } : { status: 404 }));
    response.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Set-Cookie": "signed-in=1", ...headers }).end(body);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  profile = mkdtempSync(join(tmpdir(), "seo-sensei-extension-"));
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    // The public name stands for a published website; everything stays on this computer.
    args: ["--enable-unsafe-extension-debugging", `--disable-extensions-except=${directory}`, `--load-extension=${directory}`, "--host-resolver-rules=MAP ferries.example 127.0.0.1"],
  });
  browser = await context.browser()!.newBrowserCDPSession();
  const page = context.pages()[0]!;
  await page.goto("chrome://extensions");
  const [installed] = await page.evaluate(async () => {
    const { chrome } = globalThis as unknown as { chrome: { developerPrivate: { getExtensionsInfo(): Promise<{ id: string; manifestErrors: unknown[]; runtimeErrors: unknown[] }[]> } } };
    return chrome.developerPrivate.getExtensionsInfo();
  });
  expect(installed!.manifestErrors).toEqual([]);
  extension = { context, page, id: installed!.id };
  options = await context.newPage();
  await options.goto(`chrome-extension://${installed!.id}/options.html`);
});

test.afterEach(async () => {
  await extension.context.close();
  await new Promise((done) => server.close(done));
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
});

/** The popup isn't a tab, so it's driven from the options page, which shares its origin. */
const inPopup = <T>(work: string, argument = ""): Promise<T> => options.evaluate(async ([work, argument]) => {
  const { chrome } = globalThis as unknown as { chrome: { extension: { getViews(filter: object): Window[] } } };
  const popup = chrome.extension.getViews({ type: "popup" })[0]?.document;
  if (!popup) return null;
  if (work === "close") return popup.defaultView!.close();
  if (work === "busy") return popup.getElementById("main")?.getAttribute("aria-busy");
  if (work === "press") {
    const button = [...popup.querySelectorAll<HTMLElement>("button, summary")].find((item) => item.textContent!.includes(argument!));
    if (!button) throw new Error(`No button says “${argument}”`);
    return button.click();
  }
  return popup.body?.textContent ?? "";
}, [work, argument]) as Promise<T>;
/** Chrome takes a moment to let go of a closed popup, and won't open another until it has. */
async function closePopup() {
  await inPopup("close");
  await expect.poll(() => inPopup("text")).toBeNull();
}
const press = (name: string) => inPopup<void>("press", name);
const popupText = () => expect.poll(() => inPopup<string>("text"));

async function clickIcon(address?: string) {
  const { page, id } = extension;
  // A popup left from the last step would answer in place of the new one.
  await closePopup();
  if (address) await page.goto(address);
  await page.bringToFront();
  const { targetInfos } = await browser.send("Target.getTargets", { filter: [{ type: "tab" }] });
  const tab = targetInfos.find((target) => target.url === page.url())!;
  await browser.send("Extensions.triggerAction" as "Target.getTargets", { id, targetId: tab.targetId } as object);
  await expect.poll(() => inPopup("busy")).toBe("false");
}

test("explains a page’s problems, shows them on the page and confirms the fix", async () => {
  let fixed = false;
  pages["/dogs"] = () => ({ body: fixed ? good('<img src="/dog.png" width="80" height="60" alt="A dog on deck">', '<link rel="canonical" href="/dogs">') : good('<img src="/dog.png" width="80" height="60">', '<meta name="robots" content="noindex">') });
  await clickIcon(`${site}/dogs`);
  await popupText().toContain("This page is hidden from search");
  await popupText().toContain("Images with no description");
  await popupText().toContain("1 of 1 image, such as dog.png");

  await press("Show me on the page");
  const image = extension.page.locator("img");
  await expect(image).toHaveCSS("outline-style", "solid");
  await press("Stop showing");
  await expect(image).toHaveCSS("outline-style", "none");

  fixed = true;
  await press("Reload and check again");
  await popupText().toContain("Nothing to fix on this page");
  await popupText().toContain("Fixed: This page tells Google to stay away, Images with no description");

  await clickIcon();
  await popupText().toContain("Fixed: This page tells Google to stay away");
});

test("sees what a signed-out search engine is sent", async () => {
  pages["/header"] = () => ({ body: good(), headers: { "X-Robots-Tag": "otherbot: noindex, googlebot: noindex" } });
  pages["/other-bot"] = () => ({ body: good(), headers: { "X-Robots-Tag": "otherbot: noindex" } });
  pages["/private"] = (signedIn) => (signedIn ? { body: good() } : { status: 302, headers: { Location: "/sign-in" } });
  pages["/sign-in"] = () => ({ body: good() });
  pages["/app"] = () => ({ body: '<!doctype html><html lang="en"><head><title>App</title></head><body><script>document.body.append("word ".repeat(200))</script></body></html>' });
  for (const [path, expected] of [["/header", "X-Robots-Tag"], ["/other-bot", "Nothing to fix"], ["/sign-in", "Nothing to fix"], ["/private", "Signed-out visitors are sent elsewhere"], ["/app", "This page arrives almost empty"]] as const) {
    await clickIcon(site + path);
    await popupText().toContain(expected);
  }
});

test("shows page text as text", async () => {
  pages["/hostile"] = () => ({ body: good("<h2>&lt;img src=x onerror=alert(1)&gt;</h2>") });
  await clickIcon(`${site}/hostile`);
  await press("Contents");
  await popupText().toContain("<img src=x onerror=alert(1)>");
});

test("hands a public page to the app, and says so when the app is down", async () => {
  pages["/dogs"] = () => ({ body: good() });
  pages["/favicon.svg"] = () => ({});
  const address = `${site.replace("127.0.0.1", "ferries.example")}/dogs`;

  await options.getByLabel("Where your SEO Sensei app runs").fill(site);
  await options.getByRole("button", { name: "Save and test" }).click();
  await expect(options.getByRole("status")).toHaveText("Saved. Something is answering at that address.");
  for (const [button, query] of [["Open full report", { "check-page": address }], ["Check whole website", { "check-site": new URL(address).origin }]] as const) {
    await clickIcon(address);
    const opened = extension.context.waitForEvent("page");
    await press(button);
    const tab = await opened;
    await tab.waitForURL((url) => url.origin === site);
    expect(Object.fromEntries(new URL(tab.url()).searchParams)).toEqual(query);
    await tab.close();
  }

  await options.getByLabel("Where your SEO Sensei app runs").fill("http://localhost:1");
  await options.getByRole("button", { name: "Save and test" }).click();
  await expect(options.getByRole("status")).toContainText("nothing answered there");
  await clickIcon(address);
  await press("Open full report");
  await popupText().toContain("SEO Sensei isn’t answering at localhost:1");
});

test("explains pages it can’t read or pass on", async () => {
  await clickIcon("chrome://version");
  await popupText().toContain("Open a website first");
  pages["/dogs"] = () => ({ body: good() });
  await clickIcon(`${site}/dogs`);
  await popupText().toContain("only on your computer or network");
});

test("accepts only a safe app address and erases the old token", async () => {
  await options.evaluate(() => (globalThis as unknown as { chrome: { storage: { local: { set(value: object): Promise<void> } } } }).chrome.storage.local.set({ seoSenseiApiConfig: { token: "left over" } }));
  await options.reload();
  const address = options.getByLabel("Where your SEO Sensei app runs");
  await expect(address).toHaveValue("https://seo-sensei-rd.onrender.com");
  for (const [value, message] of [["http://seo.example", "starts with https"], ["https://me:secret@seo.example", "Leave out the user name"], ["not a site", "isn’t a web address"]] as const) {
    await address.fill(value);
    await options.getByRole("button", { name: "Save and test" }).click();
    await expect(options.getByRole("status")).toContainText(message);
  }
  const stored = await options.evaluate(() => (globalThis as unknown as { chrome: { storage: { local: { get(): Promise<object> } } } }).chrome.storage.local.get());
  expect(stored).toEqual({});
});
