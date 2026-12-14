import { expect, test } from "@playwright/test";

test("a visitor crawls a controlled site through the real ingress, session and API", async ({ page }) => {
  await page.goto("/");
  const request = page.waitForRequest((item) => item.url().endsWith("/api/guest/v1/crawl"));
  const response = page.waitForResponse((item) => item.url().endsWith("/api/guest/v1/crawl"));
  await page.getByLabel("Website address").first().fill("https://phase2d.test/pages/all-pass");
  await page.getByRole("button", { name: "Crawl site" }).first().click();

  const sent = await request;
  expect(sent.postDataJSON()).toEqual({ url: "https://phase2d.test/pages/all-pass" });
  expect(sent.headers()["x-csrf-token"]).toBeTruthy();
  expect(sent.headers()["authorization"]).toBeUndefined();
  expect((await response).headers()["cache-control"]).toContain("no-store");

  await expect(page.getByRole("heading", { level: 1, name: "phase2d.test" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "1 of 3 pages is open to search engines." })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "phase2d.test" })).toBeVisible();

  const cookies = await page.context().cookies();
  expect(cookies.find((cookie) => cookie.name === "__Host-seo_sensei_guest")).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });
});

test("a destination outside the allowed network is refused in plain words", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Website address").first().fill("https://blocked.example/");
  await page.getByRole("button", { name: "Crawl site" }).first().click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page).not.toHaveURL(/crawl=/);
});
