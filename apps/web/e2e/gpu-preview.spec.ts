import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

test("slider drags preview on the GPU; release hands back to the CPU render", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "GPU", "Photo");
  // Mid-grey tones: exposure visibly changes them (saturated test bars would clip).
  const grey = join(FIXTURES, "grey.jpg");
  if (!existsSync(grey)) execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=0x6E6A64:s=1200x800", "-frames:v", "1", grey]);
  await page.locator('input[type="file"]').setInputFiles(grey);
  await page.getByRole("button", { name: /grey\.jpg, image, ready/ }).click({ timeout: 30_000 });
  const slider = page.getByRole("slider", { name: "Exposure" });
  await expect(slider).toBeVisible({ timeout: 30_000 });
  const mean = () => page.evaluate(() => {
    const c = document.querySelector('canvas[aria-label="Edited image"]') as HTMLCanvasElement;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 16) s += d[i]! + d[i + 1]! + d[i + 2]!;
    return s / (d.length / 16) / 3;
  });
  await page.waitForTimeout(500);
  const before = await mean();
  const track = slider.locator("..");
  const box = (await track.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.62, box.y + box.height / 2, { steps: 5 });
  await expect(page.getByText(/^GPU \d+ ms$/)).toBeVisible();
  expect(await mean()).toBeGreaterThan(before + 8); // brighter, drawn live by WebGL
  await page.mouse.up();
  await expect(page.getByText(/^GPU \d+ ms$/)).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText(/^\d+ ms$/)).toBeVisible();
  expect(await mean()).toBeGreaterThan(before + 8); // CPU result agrees
  expect(Number(await slider.getAttribute("aria-valuenow"))).toBeGreaterThan(0.5);
  expect(errors).toEqual([]);
});
