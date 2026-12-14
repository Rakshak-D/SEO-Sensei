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

test("crawls a site, works a job and finds both after a reload", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await serveApi(page);
  await page.goto("/");
  await page.getByLabel("Website address").first().fill("saltmarsh.example");
  await page.getByLabel("Website address").first().press("Enter");
  await expect(page.getByRole("heading", { name: "50 of 53 pages are open to search engines." })).toBeVisible();
  await expect(page).toHaveURL(/crawl=/);

  await page.getByRole("link", { name: /^Jobs/ }).click();
  const job = page.getByRole("button", { name: /Remove noindex/ });
  await job.click();
  await page.getByRole("article").getByRole("radio", { name: "Done" }).click();
  await expect(page.getByRole("radio", { name: /Done 1/ })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("radio", { name: /Done 1/ })).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export fix list" }).click();
  expect((await download).suggestedFilename()).toMatch(/^saltmarsh\.example-.*-fixes\.md$/);

  await page.getByRole("button", { name: "Crawl again" }).click();
  await expect(page.getByRole("heading", { name: /pages are open/ })).toBeVisible();
  await page.getByRole("link", { name: "Changes" }).click();
  await expect(page.getByRole("heading", { name: "Marked done, but still there" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("moves around the map with the keyboard", async ({ page }) => {
  await serveApi(page, false);
  await page.goto("/?crawl=example&tab=map");
  await page.getByRole("button", { name: /^Start page/ }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/page=/);
  await page.goBack();
  await expect(page.getByRole("heading", { name: /pages are open/ })).toBeVisible();
});

test("has no detectable accessibility faults or sideways scroll in any view", async ({ page }) => {
  test.slow();
  await serveApi(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const views = ["/", ...["map", "jobs", "pages", "links", "ask", "access", "changes"].map((tab) => `/?crawl=example&tab=${tab}`)];
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 800 });
    for (const view of views) {
      await page.goto(view);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectAccessible(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${view} at ${width}`).toBe(width);
    }
  }
});
