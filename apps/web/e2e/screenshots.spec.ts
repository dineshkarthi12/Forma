import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp } from "./helpers";

// Opt-in: SCREENSHOTS=1 pnpm --filter @forma/web e2e screenshots
const OUT = join(__dirname, "../../../docs/screenshots");
test.skip(!process.env.SCREENSHOTS, "screenshots are opt-in");
test.use({ deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } });

test("capture product screenshots", async ({ page }) => {
  await page.goto("/");
  await page.screenshot({ path: join(OUT, "web-home.png") });
  await signUp(page);
  await createProject(page, "Ridge Stills", "Photo");
  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "ridge.jpg"));
  const tile = page.getByRole("button", { name: /ridge\.jpg, image/ });
  await expect(tile).toHaveAccessibleName(/ready/, { timeout: 30_000 });
  await page.screenshot({ path: join(OUT, "web-project.png") });
  await tile.click();
  const exposure = page.getByRole("slider", { name: "Exposure" });
  await expect(exposure).toBeVisible({ timeout: 30_000 });
  for (const [name, presses] of [["Exposure", 3], ["Contrast", 2], ["Shadows", 3], ["Vibrance", 2]] as const) {
    await page.getByRole("slider", { name }).focus();
    for (let i = 0; i < presses; i++) await page.keyboard.press("Shift+ArrowRight");
  }
  await page.getByRole("button", { name: "Tone curve" }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(OUT, "web-photo-editor.png") });
  await page.getByRole("tab", { name: "Colour" }).click();
  const gain = page.getByRole("slider", { name: "Gain", exact: true });
  await gain.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowRight");
  const lift = page.getByRole("slider", { name: "Lift", exact: true });
  await lift.focus();
  for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowLeft");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(OUT, "web-color-workspace.png") });
  await page.goto("/app");
  await createProject(page, "The Ridge — Cut", "Video");
  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "clip.mp4"));
  await expect(page.getByRole("button", { name: /clip\.mp4, video/ })).toHaveAccessibleName(/ready/, { timeout: 60_000 });
  await page.getByRole("link", { name: "Open timeline" }).click();
  await page.getByRole("button", { name: "Add clip.mp4 to timeline" }).click();
  await page.getByRole("button", { name: "Add clip.mp4 to timeline" }).click();
  for (let i = 0; i < 60; i++) await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Split at playhead (⌘K)" }).click();
  await page.getByRole("button", { name: /^clip\.mp4/ }).first().click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(OUT, "web-video-editor.png") });
});
