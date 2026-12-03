import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

/** Stats over the edited canvas: count and centroid of near-white pixels, and the RGB at a point. */
async function canvasStats(page: Page, at?: [number, number]) {
  return page.evaluate((at) => {
    const c = document.querySelector('canvas[aria-label="Edited image"]') as HTMLCanvasElement | null;
    if (!c || c.width < 10) return null;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let n = 0, sx = 0, sy = 0;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (d[i]! > 235 && d[i + 1]! > 235 && d[i + 2]! > 235) { n++; sx += x; sy += y; }
    }
    const p = at ? Array.from(d.subarray(((Math.round(at[1] * c.height) * c.width) + Math.round(at[0] * c.width)) * 4, ((Math.round(at[1] * c.height) * c.width) + Math.round(at[0] * c.width)) * 4 + 3)) : null;
    return { white: n, cx: n ? sx / n / c.width : 0, cy: n ? sy / n / c.height : 0, rgb: p };
  }, at ?? null);
}

test("text & shapes: add, edit, move, resize, GPU preview, persist and export", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Poster", "Photo");
  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "grey.jpg"));
  const tile = page.getByRole("button", { name: /grey\.jpg, image/ });
  await expect(tile).toHaveAccessibleName(/ready/, { timeout: 30_000 });
  await tile.click();
  await expect.poll(async () => (await canvasStats(page))?.white ?? -1).toBe(0);

  await page.getByRole("button", { name: "Text & shapes" }).click();
  await expect(page.getByRole("application", { name: "Text and shapes" })).toBeVisible();
  await page.getByRole("button", { name: "Add text" }).click();
  await page.getByLabel("Text content").fill("FORMA");
  const item = page.getByRole("button", { name: "Text: FORMA" });
  await expect(item).toBeVisible();
  await expect.poll(async () => (await canvasStats(page))!.white).toBeGreaterThan(800);
  let s = (await canvasStats(page))!;
  expect(Math.abs(s.cx - 0.5)).toBeLessThan(0.03);
  expect(Math.abs(s.cy - 0.5)).toBeLessThan(0.05);

  // Keyboard move: 4 × 5% to the left.
  await item.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowLeft");
  await expect.poll(async () => (await canvasStats(page))!.cx).toBeLessThan(0.33);

  // Drag move up to y ≈ 25%.
  const ib = (await item.boundingBox())!;
  const cb = (await page.locator('canvas[aria-label="Edited image"]').boundingBox())!;
  await page.mouse.move(ib.x + ib.width / 2, ib.y + ib.height / 2);
  await page.mouse.down();
  await page.mouse.move(ib.x + ib.width / 2, cb.y + cb.height * 0.25, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await canvasStats(page))!.cy).toBeLessThan(0.3);

  // Rectangle: red fill, then enlarge with its resize handle.
  await page.getByRole("button", { name: "Add rectangle" }).click();
  await page.getByLabel("Fill colour").fill("#ff0000");
  await expect.poll(async () => (await canvasStats(page, [0.5, 0.5]))!.rgb).toEqual([255, 0, 0]);
  expect((await canvasStats(page, [0.5, 0.68]))!.rgb![0]).toBeLessThan(200); // below the 20%-tall box
  const handle = page.getByRole("button", { name: "Resize" });
  const hb = (await handle.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 + 20, cb.y + cb.height * 0.85, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await canvasStats(page, [0.5, 0.68]))!.rgb).toEqual([255, 0, 0]);

  // GPU live preview (mid-drag on a global slider) still shows text and shapes.
  await page.getByRole("button", { name: "Adjust" }).click();
  const thumb = page.getByRole("slider", { name: "Exposure" });
  const tb = (await thumb.boundingBox())!;
  await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await page.mouse.down();
  await page.mouse.move(tb.x + tb.width / 2 + 30, tb.y + tb.height / 2, { steps: 4 });
  await expect(page.getByText(/^GPU \d+ ms$/)).toBeVisible();
  const mid = (await canvasStats(page, [0.5, 0.5]))!;
  expect(mid.white).toBeGreaterThan(800);
  expect(mid.rgb![0]).toBeGreaterThan(240);
  expect(mid.rgb![1]).toBeLessThan(20);
  await page.mouse.up();

  // Persisted.
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect.poll(async () => (await canvasStats(page))?.white ?? 0).toBeGreaterThan(800);
  await page.getByRole("button", { name: "Text & shapes" }).click();
  await expect(page.getByRole("list", { name: "Overlay items" }).getByRole("listitem")).toHaveCount(2);

  // Full-resolution export.
  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog", { name: "Export image" });
  await dialog.getByLabel("Format").selectOption("image/png");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export" }).click();
  const file = (await (await download).path())!;
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 32 * 1024 * 1024 });
  expect(raw.length).toBe(1200 * 800 * 3);
  const px = (x: number, y: number) => Array.from(raw.subarray((y * 1200 + x) * 3, (y * 1200 + x) * 3 + 3));
  expect(px(600, 400)).toEqual([255, 0, 0]);
  let white = 0;
  for (let y = 0; y < 400; y++) for (let x = 0; x < 600; x++) { const [r, g, b] = px(x, y); if (r! > 235 && g! > 235 && b! > 235) white++; }
  expect(white).toBeGreaterThan(2000); // the moved "FORMA" (top-left quadrant), at full resolution
  expect(errors).toEqual([]);
});
