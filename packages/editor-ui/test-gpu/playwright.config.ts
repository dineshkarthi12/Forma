import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  reporter: [["list"]],
  use: { launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {} },
});
