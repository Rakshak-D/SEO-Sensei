import { defineConfig } from "@playwright/test";

/** Installs the unpacked extension in a throwaway Chromium profile and uses it. */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "extension.spec.ts",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  reporter: process.env.CI ? "github" : "list",
});
