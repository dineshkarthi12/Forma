import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

async function rgbAt(page: Page, fx: number, fy: number) {
  return page.evaluate(([fx, fy]) => {
    const c = document.querySelector('canvas[aria-label="Edited image"]') as HTMLCanvasElement | null;
    if (!c || c.width < 10) return null;
    return Array.from(c.getContext("2d")!.getImageData(Math.round(fx! * c.width), Math.round(fy! * c.height), 1, 1).data.subarray(0, 3));
  }, [fx, fy]);
}
const isBlue = (p: number[] | null) => !!p && p[2]! > 180 && p[0]! < 80;
const isGrey = (p: number[] | null) => !!p && Math.abs(p[0]! - p[2]!) < 12 && p[0]! > 90;

test("image layers: place another project photo, move it, persist and export", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Composite", "Photo");
  await page.locator('input[type="file"]').setInputFiles([join(FIXTURES, "grey.jpg"), join(FIXTURES, "blue.png")]);
  await expect(page.getByRole("button", { name: /blue\.png, image/ })).toHaveAccessibleName(/ready/, { timeout: 60_000 });
  const tile = page.getByRole("button", { name: /grey\.jpg, image/ });
  await expect(tile).toHaveAccessibleName(/ready/, { timeout: 60_000 });
  await tile.click();
  await expect.poll(async () => isGrey(await rgbAt(page, 0.5, 0.5))).toBe(true);

  await page.getByRole("button", { name: "Layers & masks" }).click();
  await page.getByLabel("New layer type").selectOption("image");
  await page.getByLabel("Picture to place").selectOption({ label: "blue.png" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect.poll(async () => isBlue(await rgbAt(page, 0.5, 0.5))).toBe(true);
  expect(isGrey(await rgbAt(page, 0.05, 0.5))).toBe(true);

  // Drag the picture to the left quarter.
  const canvas = (await page.locator('canvas[aria-label="Edited image"]').boundingBox())!;
  const h = (await page.getByRole("button", { name: "Move picture" }).boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * 0.25, canvas.y + canvas.height * 0.5, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => isBlue(await rgbAt(page, 0.25, 0.5))).toBe(true);
  await expect.poll(async () => isGrey(await rgbAt(page, 0.62, 0.5))).toBe(true);

  await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect.poll(async () => isBlue(await rgbAt(page, 0.25, 0.5)), { timeout: 30_000 }).toBe(true);

  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog", { name: "Export image" });
  await dialog.getByLabel("Format").selectOption("image/png");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export" }).click();
  const file = (await (await download).path())!;
  const px = (x: number, y: number) => Array.from(execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `crop=1:1:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]));
  expect(isBlue(px(300, 400))).toBe(true); // 1200×800 export: picture centred at x = 25 %
  expect(isGrey(px(900, 400))).toBe(true);
  expect(errors).toEqual([]);
});
