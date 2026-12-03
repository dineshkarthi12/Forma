import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

test("colour workspace: wheels, scopes, shot match, persisted grade", async ({ page }) => {
  const warm = join(FIXTURES, "warm.jpg");
  if (!existsSync(warm)) execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=0xC98A4B:s=800x600", "-frames:v", "1", warm]);
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Grade Test", "Photo");
  await page.locator('input[type="file"]').setInputFiles([join(FIXTURES, "ridge.jpg"), warm]);
  for (const name of ["ridge.jpg", "warm.jpg"]) await expect(page.getByRole("button", { name: new RegExp(`${name.replace(".", "\\.")}, image, ready`) })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /ridge\.jpg, image/ }).click();
  await page.getByRole("tab", { name: "Colour" }).click();
  await expect(page).toHaveURL(/\/color\?asset=/);

  await expect(page.getByRole("img", { name: "Waveform of the graded image" })).toBeVisible({ timeout: 30_000 });
  // The whole photo stays visible above the scopes panel (regression: it used to be clipped).
  await expect.poll(async () => {
    const img = (await page.locator('canvas[aria-label="Edited image"]').boundingBox())!;
    const scopes = (await page.getByLabel("Scopes").boundingBox())!;
    return img.y + img.height <= scopes.y + 1 && img.height > 100;
  }).toBe(true);
  const gain = page.getByRole("slider", { name: "Gain", exact: true });
  await gain.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await expect(gain).toHaveAttribute("aria-valuetext", /^R \+0\.1/);
  await page.getByRole("tab", { name: "Vectorscope" }).click();
  await expect(page.getByRole("img", { name: "Vectorscope of the graded image" })).toBeVisible();

  await page.getByRole("button", { name: "Shot match" }).click();
  await page.getByLabel("Reference image").selectOption({ label: "warm.jpg" });
  await page.getByRole("button", { name: "Match to reference" }).click();
  await expect(page.getByText("Matched to reference")).toBeVisible({ timeout: 30_000 });
  const matched = await gain.getAttribute("aria-valuetext");
  expect(matched).not.toMatch(/^R \+0\.1/); // shot match replaced the manual gain

  await expect(page.getByText("Unsaved changes")).toBeHidden({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByRole("slider", { name: "Gain", exact: true })).toHaveAttribute("aria-valuetext", matched!, { timeout: 30_000 });
  expect(errors).toEqual([]);
});
