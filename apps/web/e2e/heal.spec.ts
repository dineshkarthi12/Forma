import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

async function luma(page: Page, fx: number, fy: number) {
  return page.evaluate(([fx, fy]) => {
    const c = document.querySelector('canvas[aria-label="Edited image"]') as HTMLCanvasElement | null;
    if (!c || c.width < 10) return -1;
    const d = c.getContext("2d")!.getImageData(Math.round(fx! * c.width) - 2, Math.round(fy! * c.height) - 2, 5, 5).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
    return s / 25;
  }, [fx, fy]);
}

test("heal: click a blemish away, delete/undo by keyboard, persist and export", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Retouch", "Photo");
  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "blemish.png"));
  const tile = page.getByRole("button", { name: /blemish\.png, image/ });
  await expect(tile).toHaveAccessibleName(/ready/, { timeout: 30_000 });
  await tile.click();
  await expect.poll(() => luma(page, 0.3, 0.3)).toBeGreaterThan(100);
  const base = await luma(page, 0.3, 0.3);
  expect(await luma(page, 0.5, 0.5)).toBeLessThan(50); // the blemish

  await page.getByRole("button", { name: "Heal & clone" }).click();
  await expect(page.getByRole("application", { name: "Heal and clone spots" })).toBeVisible();
  const canvas = (await page.locator('canvas[aria-label="Edited image"]').boundingBox())!;
  await page.mouse.click(canvas.x + canvas.width * 0.5, canvas.y + canvas.height * 0.5);
  await expect(page.getByRole("button", { name: "Healed area 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sample area 1" })).toBeVisible();
  await expect.poll(async () => Math.abs((await luma(page, 0.5, 0.5)) - base)).toBeLessThan(6);

  // Keyboard: Delete removes the spot; Undo brings it back.
  await page.getByRole("button", { name: "Healed area 1" }).focus();
  await page.keyboard.press("Delete");
  await expect(page.getByRole("button", { name: "Healed area 1" })).toHaveCount(0);
  await expect.poll(() => luma(page, 0.5, 0.5)).toBeLessThan(50);
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect.poll(async () => Math.abs((await luma(page, 0.5, 0.5)) - base)).toBeLessThan(6);

  await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect.poll(() => luma(page, 0.3, 0.3)).toBeGreaterThan(100);
  await expect.poll(async () => Math.abs((await luma(page, 0.5, 0.5)) - base)).toBeLessThan(6);

  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog", { name: "Export image" });
  await dialog.getByLabel("Format").selectOption("image/png");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export" }).click();
  const file = (await (await download).path())!;
  const px = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", "crop=1:1:600:400", "-f", "rawvideo", "-pix_fmt", "gray", "-"])[0]!;
  expect(Math.abs(px - base)).toBeLessThan(6);
  expect(errors).toEqual([]);
});
