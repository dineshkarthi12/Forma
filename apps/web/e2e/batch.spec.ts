import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

test("batch: sync edits across photos, export them together and download a ZIP", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Batch Shoot", "Photo");
  await page.locator('input[type="file"]').setInputFiles([join(FIXTURES, "grey.jpg"), join(FIXTURES, "blue.png")]);
  const grey = page.getByRole("button", { name: /grey\.jpg, image/ });
  const blue = page.getByRole("button", { name: /blue\.png, image/ });
  await expect(grey).toHaveAccessibleName(/ready/, { timeout: 60_000 });
  await expect(blue).toHaveAccessibleName(/ready/, { timeout: 60_000 });

  // Edit one photo.
  await grey.click();
  const exposure = page.getByRole("slider", { name: "Exposure" });
  await expect(exposure).toBeVisible({ timeout: 30_000 });
  await exposure.focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press("Shift+ArrowRight"); // +1.00 EV
  await expect(exposure).toHaveAttribute("aria-valuenow", "1");
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("link", { name: "Close" }).click();

  // Select both and sync the light settings from grey.jpg.
  await page.getByRole("button", { name: "Select photos" }).click();
  await page.getByRole("button", { name: "Select all photos" }).click();
  await expect(grey).toHaveAttribute("aria-pressed", "true");
  await expect(blue).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Sync edits…" }).click();
  const sync = page.getByRole("dialog", { name: "Sync edits" });
  await sync.getByLabel("Copy from").selectOption({ label: "grey.jpg" });
  await sync.getByRole("button", { name: "Sync" }).click();
  await expect(page.getByText("Synced edits to 1 photo")).toBeVisible();

  // Export both at 1080 px.
  await page.getByRole("button", { name: "Export…" }).click();
  const exp = page.getByRole("dialog", { name: "Export 2 photos" });
  await exp.getByLabel("Size").selectOption({ label: "Long edge 1080 px" });
  await exp.getByRole("button", { name: "Export" }).click();
  await expect(page.getByRole("tab", { name: "Exports" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Succeeded")).toHaveCount(2, { timeout: 90_000 });
  await expect(page.getByText("grey-edit.jpg", { exact: true })).toBeVisible();

  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download all photos (ZIP)" }).click();
  const download = await dl;
  expect(download.suggestedFilename()).toBe("Batch Shoot-photos.zip");
  const listing = JSON.parse(execFileSync("python3", ["-I", "-c", "import sys,zipfile,json,io; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps(sorted(i.filename for i in z.infolist())))", (await download.path())!], { encoding: "utf8" }));
  expect(listing).toEqual(["blue-edit.jpg", "grey-edit.jpg"]);

  // The synced photo carries the edit: open blue.png and read its exposure.
  await page.getByRole("tab", { name: "Media" }).click();
  await page.getByRole("button", { name: "Select photos" }).click().catch(() => undefined);
  await page.getByRole("button", { name: "Done" }).click().catch(() => undefined);
  await blue.click();
  await expect(page.getByRole("slider", { name: "Exposure" })).toHaveAttribute("aria-valuenow", "1", { timeout: 30_000 });
  expect(errors).toEqual([]);
});
