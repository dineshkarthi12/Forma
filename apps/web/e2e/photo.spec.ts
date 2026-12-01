import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

test("sign up → upload → edit → autosave → reload persists → export JPEG", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Ridge Stills", "Photo");

  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "ridge.jpg"));
  await expect(page.getByText("Uploaded")).toBeVisible();
  const tile = page.getByRole("button", { name: /ridge\.jpg, image/ });
  await expect(tile).toBeVisible();
  await expect(tile).toHaveAccessibleName(/ready/, { timeout: 30_000 }); // media worker produced thumbnail + metadata
  await tile.click();

  await expect(page).toHaveURL(/\/photo\?asset=/);
  const exposure = page.getByRole("slider", { name: "Exposure" });
  await expect(exposure).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("img", { name: "Histogram of the edited image" })).toBeVisible();
  await exposure.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowRight"); // +0.50 EV
  await expect(exposure).toHaveAttribute("aria-valuenow", "0.5");
  const contrast = page.getByRole("slider", { name: "Contrast" });
  await contrast.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 }); // debounced autosave completed

  // undo/redo through the toolbar
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(contrast).toHaveAttribute("aria-valuenow", "0");
  await page.getByRole("button", { name: /^Redo/ }).click();
  await expect(contrast).toHaveAttribute("aria-valuenow", "10");
  // Reload immediately, inside the autosave debounce: the pagehide keepalive save must not lose the edit.
  await page.reload();
  await expect(page.getByRole("slider", { name: "Exposure" })).toHaveAttribute("aria-valuenow", "0.5", { timeout: 30_000 });
  await expect(page.getByRole("slider", { name: "Contrast" })).toHaveAttribute("aria-valuenow", "10");

  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog", { name: "Export image" });
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("ridge-edit.jpg");
  const bytes = readFileSync((await file.path())!);
  expect(bytes.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff])); // valid JPEG
  // full resolution: SOF0 frame header carries 1000 x 1600
  const sof = bytes.indexOf(Buffer.from([0xff, 0xc0]));
  expect([bytes.readUInt16BE(sof + 5), bytes.readUInt16BE(sof + 7)]).toEqual([1000, 1600]);
  expect(errors).toEqual([]);
});
