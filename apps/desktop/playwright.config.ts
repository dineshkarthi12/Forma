import { defineConfig } from "@playwright/test";

export default defineConfig({ testDir: "./test/e2e", timeout: 120_000, expect: { timeout: 20_000 }, workers: 1, reporter: [["list"]] });
