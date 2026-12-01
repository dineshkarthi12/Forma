import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a running stack: web (3000), API (4000) and the
 * media worker (see docs/testing/strategy.md). Set E2E_BASE_URL to override.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  use: { baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000", trace: "off", viewport: { width: 1440, height: 900 } },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        // Use a pre-installed Chromium when provided (CI images, sandboxes).
        launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
      },
    },
  ],
});
