import { expect, test } from "@playwright/test";
import { buildSync } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * GPU (WebGL2) preview vs CPU engine, pixel by pixel, in a real browser.
 * Run: PW_CHROMIUM_PATH=… npx playwright test -c test-gpu
 */
test("GPU renderer matches the CPU engine", async ({ page }) => {
  const bundle = buildSync({ entryPoints: [join(here, "entry.ts")], bundle: true, write: false, format: "iife", platform: "browser", target: "es2022" });
  await page.setContent("<!doctype html><html><body></body></html>");
  await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
  const r = (await page.evaluate(() => (window as unknown as { golden: () => unknown }).golden())) as Record<string, { mean: number; p99: number; max: number }>;
  console.log(JSON.stringify(r, null, 1));
  expect(r).not.toHaveProperty("error");
  for (const [name, s] of Object.entries(r)) {
    expect(s, name).not.toHaveProperty("sizeMismatch");
    expect(s.mean, `${name} mean`).toBeLessThan(1);
    expect(s.p99, `${name} p99`).toBeLessThanOrEqual(4);
  }
});
