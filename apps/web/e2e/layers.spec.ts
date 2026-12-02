import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

/** Mean luma of a 7×7 patch of the edited canvas at fractional coordinates. */
async function luma(page: Page, fx: number, fy: number) {
  return page.evaluate(([fx, fy]) => {
    const c = document.querySelector('canvas[aria-label="Edited image"]') as HTMLCanvasElement | null;
    if (!c || c.width < 10) return -1;
    const x = Math.round(fx! * c.width) - 3, y = Math.round(fy! * c.height) - 3;
    const d = c.getContext("2d")!.getImageData(x, y, 7, 7).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
    return s / 49;
  }, [fx, fy]);
}

test("layers: radial and brush masks, invert, handles, persistence and full-res export", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Layer Study", "Photo");
  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "grey.jpg"));
  const tile = page.getByRole("button", { name: /grey\.jpg, image/ });
  await expect(tile).toHaveAccessibleName(/ready/, { timeout: 30_000 });
  await tile.click();
  await expect(page.getByRole("slider", { name: "Exposure" })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => luma(page, 0.5, 0.5)).toBeGreaterThan(100);
  const base = await luma(page, 0.5, 0.5);

  // Radial gradient layer, +1 EV inside.
  await page.getByRole("button", { name: "Layers & masks" }).click();
  await page.getByLabel("New layer type").selectOption("radial");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const ev = page.getByRole("slider", { name: "Exposure" });
  await ev.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await expect(ev).toHaveAttribute("aria-valuenow", "1");
  await expect.poll(() => luma(page, 0.5, 0.5)).toBeGreaterThan(base + 30);
  expect(Math.abs((await luma(page, 0.03, 0.05)) - base)).toBeLessThan(3); // corner untouched

  // Invert flips inside/outside; undo restores.
  await page.getByRole("switch", { name: "Invert mask" }).click();
  await expect.poll(() => luma(page, 0.03, 0.05)).toBeGreaterThan(base + 30);
  expect(Math.abs((await luma(page, 0.5, 0.5)) - base)).toBeLessThan(3);
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect.poll(() => luma(page, 0.5, 0.5)).toBeGreaterThan(base + 30);

  // Drag the ellipse centre to the left quarter.
  const canvas = (await page.getByRole("img", { name: "Edited image" }).or(page.locator('canvas[aria-label="Edited image"]')).first().boundingBox())!;
  const centre = (await page.getByRole("button", { name: "Ellipse centre" }).boundingBox())!;
  await page.mouse.move(centre.x + centre.width / 2, centre.y + centre.height / 2);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * 0.25, canvas.y + canvas.height * 0.5, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => luma(page, 0.25, 0.5)).toBeGreaterThan(base + 30);
  await expect.poll(() => luma(page, 0.75, 0.5)).toBeLessThan(base + 3);

  // Brush layer: −2 EV painted along the bottom.
  await page.getByLabel("New layer type").selectOption("brush");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Paint" })).toHaveAttribute("aria-selected", "true");
  const ev2 = page.getByRole("slider", { name: "Exposure" });
  await ev2.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowLeft");
  await expect(ev2).toHaveAttribute("aria-valuenow", "-2");
  await page.mouse.move(canvas.x + canvas.width * 0.1, canvas.y + canvas.height * 0.85);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * 0.9, canvas.y + canvas.height * 0.85, { steps: 25 });
  await page.mouse.up();
  await expect.poll(() => luma(page, 0.5, 0.85)).toBeLessThan(base - 30);
  expect(Math.abs((await luma(page, 0.75, 0.62)) - base)).toBeLessThan(4); // outside both masks

  await page.getByRole("switch", { name: "Show mask overlay" }).click();
  await expect(page.getByRole("application", { name: "Mask of Brush" }).locator("canvas")).toBeVisible();

  // Persisted: reload and find both layers and their effect.
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByRole("slider", { name: "Exposure" })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => luma(page, 0.25, 0.5)).toBeGreaterThan(base + 30);
  await expect.poll(() => luma(page, 0.5, 0.85)).toBeLessThan(base - 30);
  await page.getByRole("button", { name: "Layers & masks" }).click();
  await expect(page.getByRole("list", { name: "Layer stack" }).getByRole("listitem")).toHaveCount(2);

  // Full-resolution export carries the layers.
  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog", { name: "Export image" });
  await dialog.getByLabel("Format").selectOption("image/png");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export" }).click();
  const file = (await (await download).path())!;
  const px = (x: number, y: number) => {
    const b = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `crop=1:1:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "gray", "-"]);
    return b[0]!;
  };
  expect(px(300, 400)).toBeGreaterThan(base + 30);
  expect(px(600, 680)).toBeLessThan(base - 30);
  expect(Math.abs(px(900, 500) - base)).toBeLessThan(5);
  expect(errors).toEqual([]);
});
