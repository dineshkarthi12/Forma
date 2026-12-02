import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

test("16-bit TIFF export renders on the server at full resolution", async ({ page }, info) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Deep", "Photo");
  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "ridge.jpg"));
  await page.getByRole("button", { name: /ridge\.jpg, image, ready/ }).click({ timeout: 30_000 });
  await expect(page.getByRole("slider", { name: "Exposure" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export image" });
  await dialog.getByLabel("Format").selectOption({ label: "TIFF · 16-bit" });
  await expect(dialog).toContainText("on FORMA servers");
  await dialog.getByRole("button", { name: "Export" }).click();
  await expect(page).toHaveURL(/tab=exports/);
  await expect(page.getByText("Succeeded")).toBeVisible({ timeout: 60_000 });
  const res = await page.request.get((await page.getByRole("link", { name: "Download" }).getAttribute("href"))!);
  expect(res.headers()["content-type"]).toBe("image/tiff");
  const file = info.outputPath("out.tif");
  writeFileSync(file, await res.body());
  const probe = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height,pix_fmt", "-of", "csv=p=0", file]).toString().trim();
  expect(probe).toMatch(/^1600,1000,rgb48/);
  expect(errors).toEqual([]);
});
