import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

/** Count of near-white pixels in the bottom-centre band of the preview canvas. */
async function previewCaptionPixels(page: Page) {
  return page.evaluate(() => {
    const c = document.querySelector('canvas[aria-label="Timeline preview"]') as HTMLCanvasElement;
    const d = c.getContext("2d")!.getImageData(Math.round(c.width * 0.25), Math.round(c.height * 0.7), Math.round(c.width * 0.5), Math.round(c.height * 0.3)).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i]! > 220 && d[i + 1]! > 220 && d[i + 2]! > 220) n++;
    return n;
  });
}

test("captions: add, import SRT, edit, export, persist and burn into a cloud render", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Subtitled", "Video");
  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "solid.mp4"));
  await expect(page.getByRole("button", { name: /solid\.mp4, video/ })).toHaveAccessibleName(/ready/, { timeout: 60_000 });
  await page.getByRole("link", { name: "Open timeline" }).click();
  await page.getByRole("button", { name: "Add solid.mp4 to timeline" }).click();
  await page.waitForTimeout(1000);
  expect(await previewCaptionPixels(page)).toBe(0);

  // Add a caption at the playhead and type it.
  await page.getByRole("button", { name: "Captions", exact: true }).click();
  const panel = page.getByRole("region", { name: "Captions" });
  await panel.getByRole("button", { name: "Caption at playhead" }).click();
  await page.keyboard.type("Vanakkam FORMA");
  await expect(panel.getByLabel("Caption 1 text")).toHaveValue("Vanakkam FORMA");
  await expect.poll(() => previewCaptionPixels(page)).toBeGreaterThan(300);
  await expect(page.getByRole("button", { name: "Caption 1: Vanakkam FORMA" })).toBeVisible(); // CC lane

  // Import an SRT (replaces the cues), then edit the second cue.
  const srt = join(FIXTURES, "subs.srt");
  writeFileSync(srt, "1\n00:00:00,500 --> 00:00:02,000\nFirst line\n\n2\n00:00:03,000 --> 00:00:04,500\nSecond line\n");
  await panel.getByLabel("Subtitle file").setInputFiles(srt);
  await expect(panel.getByRole("list", { name: "Caption cues" }).getByRole("listitem")).toHaveCount(2);
  await panel.getByLabel("Caption 2 text").fill("Second line, edited");
  await expect(page.getByRole("button", { name: "Caption 2: Second line, edited" })).toBeVisible();

  // Export .srt
  const dl = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Download .srt" }).click();
  const srtOut = readFileSync((await (await dl).path())!, "utf8");
  expect(srtOut).toBe("1\n00:00:00,520 --> 00:00:02,000\nFirst line\n\n2\n00:00:03,000 --> 00:00:04,520\nSecond line, edited\n");

  // Persisted.
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByRole("button", { name: "Caption 2: Second line, edited" })).toBeVisible({ timeout: 30_000 });

  // Cloud render burns them in.
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByLabel("Preset").selectOption({ label: "H.264 · 720p" });
  await page.getByRole("button", { name: "Start render" }).click();
  await page.getByRole("link", { name: "Close" }).click();
  await page.getByRole("tab", { name: "Exports" }).click();
  await expect(page.getByText("Succeeded")).toBeVisible({ timeout: 90_000 });
  const href = await page.getByRole("link", { name: "Download" }).getAttribute("href");
  const mp4 = join(FIXTURES, "subtitled-render.mp4");
  writeFileSync(mp4, await (await page.request.get(href!)).body());
  const white = (t: number) => {
    const buf = execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", mp4, "-frames:v", "1", "-vf", "format=rgb24,crop=iw/2:ih*0.3:iw/4:ih*0.7", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 16 * 1024 * 1024 });
    let n = 0;
    for (let i = 0; i < buf.length; i += 3) if (buf[i]! > 220 && buf[i + 1]! > 220 && buf[i + 2]! > 220) n++;
    return n;
  };
  expect(white(1.0)).toBeGreaterThan(300); // "First line"
  expect(white(2.5)).toBe(0); // gap between cues
  expect(white(3.5)).toBeGreaterThan(300); // edited second line
  expect(errors).toEqual([]);
});
