import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { createProject, signUp, trackConsole } from "./helpers";

const DNG = join(__dirname, "../../media-worker/test/fixtures/scene.dng");

test("RAW: LibRaw development, edit, full-resolution server export", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Raw Shoot", "Photo");
  await page.locator('input[type="file"]').setInputFiles(DNG);
  const tile = page.getByRole("button", { name: /scene\.dng, raw, ready/ });
  await expect(tile).toBeVisible({ timeout: 30_000 });
  await tile.click();
  await expect(page.getByText(/RAW developed with LibRaw/)).toBeVisible({ timeout: 30_000 });
  const exposure = page.getByRole("slider", { name: "Exposure" });
  await exposure.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export image" });
  await expect(dialog).toContainText("developed from the original RAW");
  await dialog.getByLabel("Format").selectOption({ label: "PNG (8-bit, lossless)" });
  await dialog.getByRole("button", { name: "Export" }).click();
  await expect(page).toHaveURL(/tab=exports/);
  await expect(page.getByText("Succeeded")).toBeVisible({ timeout: 60_000 });
  const href = await page.getByRole("link", { name: "Download" }).getAttribute("href");
  const res = await page.request.get(href!);
  expect(res.headers()["content-type"]).toBe("image/png");
  const png = await res.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([240, 160]); // IHDR: full RAW resolution
  expect(errors).toEqual([]);
});
