import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

/** Mean RGB of a central patch of the preview canvas. */
async function previewRgb(page: Page) {
  return page.evaluate(() => {
    const c = document.querySelector('canvas[aria-label="Timeline preview"]') as HTMLCanvasElement;
    const d = c.getContext("2d")!.getImageData(c.width / 2 - 40, c.height / 2 - 40, 80, 80).data;
    const s = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k]! += d[i + k]!;
    return s.map((v) => v / (d.length / 4));
  });
}

test("grading a clip changes the GPU preview and renders in the cloud", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Graded Cut", "Video");
  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "clip.mp4"));
  await expect(page.getByRole("button", { name: /clip\.mp4, video/ })).toHaveAccessibleName(/ready/, { timeout: 60_000 });
  await page.getByRole("link", { name: "Open timeline" }).click();
  await page.getByRole("button", { name: "Add clip.mp4 to timeline" }).click();
  await page.waitForTimeout(1500); // first frame decoded and painted
  const before = await previewRgb(page);

  await page.getByRole("button", { name: /^clip\.mp4, 4\.0 seconds/ }).first().click();
  await page.getByRole("button", { name: "Colour" }).click();
  const gain = page.getByRole("slider", { name: "Gain", exact: true });
  await gain.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowRight"); // toward red
  await page.waitForTimeout(500);
  const after = await previewRgb(page);
  // Warm gain shifts the red/green balance (red may already be clipped in the test pattern).
  const balance = (c: number[]) => c[0]! - c[1]!;
  expect(balance(after) - balance(before)).toBeGreaterThan(8);
  expect(before[2]! - after[2]!).toBeGreaterThan(5); // blue down

  await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByLabel("Preset").selectOption({ label: "H.264 · 720p" });
  await page.getByRole("button", { name: "Start render" }).click();
  await page.getByRole("link", { name: "Close" }).click();
  await page.getByRole("tab", { name: "Exports" }).click();
  await expect(page.getByText("Succeeded")).toBeVisible({ timeout: 90_000 });
  expect(errors).toEqual([]);
});
