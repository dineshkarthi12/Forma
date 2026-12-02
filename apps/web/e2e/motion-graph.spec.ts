import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

async function previewMean(page: Page) {
  return page.evaluate(() => {
    const c = document.querySelector('canvas[aria-label="Timeline preview"]') as HTMLCanvasElement;
    const d = c.getContext("2d")!.getImageData(c.width / 2 - 40, c.height / 2 - 40, 80, 80).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += (d[i]! + d[i + 1]! + d[i + 2]!) / 3;
    return s / (d.length / 4);
  });
}

test("motion graph editor: keyframes, easing and bezier handles drive the preview and persist", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Motion Cut", "Video");
  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "clip.mp4"));
  await expect(page.getByRole("button", { name: /clip\.mp4, video/ })).toHaveAccessibleName(/ready/, { timeout: 60_000 });
  await page.getByRole("link", { name: "Open timeline" }).click();
  await page.getByRole("button", { name: "Add clip.mp4 to timeline" }).click();
  await page.getByRole("button", { name: /^clip\.mp4, 4\.0 seconds/ }).first().click();
  await page.getByRole("button", { name: "Graph editor" }).click();
  const graph = page.getByRole("region", { name: "Graph editor" });
  await graph.getByRole("tab", { name: "Opacity" }).click();

  // Key 1 at the playhead (frame 0, opacity 1); key 2 by double-clicking three quarters along.
  await graph.getByRole("button", { name: "Keyframe at playhead" }).click();
  const plot = graph.getByRole("group", { name: /Opacity curve/ });
  const box = (await plot.boundingBox())!;
  const x75 = box.x + 48 + (box.width - 62) * 0.75;
  await page.mouse.dblclick(x75, box.y + box.height / 2);
  const keys = graph.getByRole("slider", { name: /Opacity keyframe at frame/ });
  await expect(keys).toHaveCount(2);

  // Keyboard: drop the second key to opacity 0 (Shift = ×10 steps of 0.01).
  await keys.nth(1).focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press("Shift+ArrowDown");
  await expect(keys.nth(1)).toHaveAttribute("aria-valuenow", "0");
  const endFrame = Number((await keys.nth(1).getAttribute("aria-label"))!.match(/frame (\d+)/)![1]);

  // Preview follows the curve: opaque at the start, black at the second key.
  await page.mouse.click(box.x + 49, box.y + box.height - 40); // seek to the clip start via the graph background
  await page.waitForTimeout(800);
  const start = await previewMean(page);
  await page.mouse.click(x75 + 1, box.y + 20); // seek to the second key via the graph background
  await page.waitForTimeout(800);
  expect(start).toBeGreaterThan(40);
  expect(await previewMean(page)).toBeLessThan(6);

  // Easing preset, then a handle drag turns it into a custom bezier.
  await keys.nth(0).focus();
  await graph.getByLabel("Segment easing").selectOption("easeInOut");
  const handle = graph.getByRole("slider", { name: "Ease-out handle" });
  await expect(handle).toBeVisible();
  const hb = (await handle.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 - 30, hb.y + hb.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
  await expect(graph.getByLabel("Segment easing")).toHaveValue("bezier");

  // Persisted in the project document.
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await page.getByRole("button", { name: /^clip\.mp4, 4\.0 seconds/ }).first().click();
  await page.getByRole("button", { name: "Graph editor" }).click();
  const g2 = page.getByRole("region", { name: "Graph editor" });
  await expect(g2.getByRole("tab", { name: "Opacity •" })).toBeVisible();
  await g2.getByRole("tab", { name: "Opacity •" }).click();
  await expect(g2.getByRole("slider", { name: `Opacity keyframe at frame ${endFrame}` })).toHaveAttribute("aria-valuenow", "0");
  await g2.getByRole("slider", { name: /Opacity keyframe at frame 0/ }).focus();
  await expect(g2.getByLabel("Segment easing")).toHaveValue("bezier");
  expect(errors).toEqual([]);
});
