import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const events: unknown[] = JSON.parse(readFileSync("public/fixtures/saltmarsh.json", "utf8")).crawls[1].events;
const session = { csrf_token: "c".repeat(43), expires_in: 3600, bot_check_required: false, turnstile_sitekey: null, turnstile_action: null, crawl_max_pages: 60, ai_available: true };

async function serveApi(page: Page, live = true) {
  await page.route("**/api/guest/v1/session", (route) => live ? route.fulfill({ json: session }) : route.fulfill({ status: 404, json: {} }));
  await page.route("**/api/guest/v1/crawl", (route) => route.fulfill({ contentType: "application/x-ndjson", body: events.map((event) => JSON.stringify(event)).join("\n") + "\n" }));
}

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((item) => `${item.id}: ${item.nodes.map((node) => node.target).join(", ")}`)).toEqual([]);
}

const pages = (events as { type: string; page?: { url: string; barrier: string | null } }[]).flatMap((event) => (event.type === "page" ? [event.page!] : []));

async function checkWebsite(page: Page) {
  await page.goto("/");
  await page.getByLabel("Your website’s address").fill("saltmarsh.example");
  await page.getByLabel("Your website’s address").press("Enter");
  await expect(page.getByRole("heading", { name: "3 of your 53 pages can’t appear in search" })).toBeVisible();
}

test("checks a website, fixes the top issue and confirms the fix", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await serveApi(page);
  await page.route("**/api/guest/v1/recheck", (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    return route.fulfill({ json: { pages: urls.map((url) => ({ ...pages.find((item) => item.url === url)!, barrier: null })) } });
  });
  await checkWebsite(page);

  await page.getByRole("link", { name: "Pages that tell Google to stay away" }).click();
  const issue = page.getByRole("article");
  for (const name of ["Why it matters", "How to fix it", "2 pages affected", "Check that it worked"]) await expect(issue.getByRole("heading", { name })).toBeVisible();
  await issue.getByRole("button", { name: "Check again" }).click();
  await expect(issue.getByText("Fixed", { exact: true })).toHaveCount(2);

  // The result, and the report, outlive the tab.
  await page.reload();
  await expect(issue.getByText("Fixed", { exact: true })).toHaveCount(2);

  await page.getByText("Share or export").click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Report to share/ }).click();
  expect((await download).suggestedFilename()).toMatch(/^saltmarsh\.example-.*\.html$/);

  await page.getByRole("link", { name: "SEO Sensei" }).click();
  await expect(page.getByRole("heading", { name: "Your reports" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("opens a page the extension sent in the report that already holds it", async ({ page }) => {
  await serveApi(page);
  await checkWebsite(page);
  await page.goto(`/?check-page=${encodeURIComponent("https://saltmarsh.example/help/")}`);
  await expect(page.getByRole("article", { name: "Report for /help/" })).toBeVisible();
  await page.goto(`/?check-page=${encodeURIComponent("https://elsewhere.example/")}`);
  await expect(page.getByLabel("Your website’s address")).toHaveValue("https://elsewhere.example/");
  await expect(page.getByRole("button", { name: "Check this page" })).toBeFocused();
});

test("moves around the map with the keyboard", async ({ page }) => {
  await serveApi(page, false);
  await page.goto("/?crawl=example&tab=pages&view=map");
  await page.getByRole("button", { name: /^Start page/ }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/page=/);
  await page.goBack();
  await expect(page.getByRole("radio", { name: "Site map" })).toBeChecked();
});

test("has no detectable accessibility faults or sideways scroll on any screen", async ({ page }) => {
  test.slow();
  await serveApi(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const screens = ["/", ...["", "&tab=issues&issue=broken_links", "&tab=pages", "&tab=pages&view=map", "&tab=pages&view=access", "&tab=links", "&tab=history", "&page=https://saltmarsh.example/timetables/summer/", "&page=https://saltmarsh.example/help/pets/"].map((query) => `/?crawl=example${query}`)];
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 800 });
    for (const screen of screens) {
      await page.goto(screen);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectAccessible(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${screen} at ${width}`).toBe(width);
    }
  }
});
