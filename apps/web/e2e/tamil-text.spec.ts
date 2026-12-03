import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

test("Tamil text is shaped in the browser exactly as on the server", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Tamil Poster", "Photo");
  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "grey.jpg"));
  const tile = page.getByRole("button", { name: /grey\.jpg, image/ });
  await expect(tile).toHaveAccessibleName(/ready/, { timeout: 30_000 });
  await tile.click();
  await page.getByRole("button", { name: "Text & shapes" }).click();
  await expect(page.getByRole("application", { name: "Text and shapes" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Add text" }).click();
  const TEXT = "கொண்டாட்டம் FORMA";
  await page.getByLabel("Text content").fill(TEXT);
  await expect(page.getByRole("button", { name: `Text: ${TEXT}` })).toBeVisible();
  await expect(page.getByLabel("Font")).toContainText("Noto Sans Tamil"); // Tamil fonts are selectable too

  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog", { name: "Export image" });
  await dialog.getByLabel("Format").selectOption("image/png");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export" }).click();
  const file = (await (await download).path())!;

  // Independent reference: the same edit rendered in Node by the engine, with and without HarfBuzz.
  const sharp = (await import("sharp")).default;
  const eng = await import("@forma/image-engine");
  const { enableTextShaping } = await import("@forma/image-engine/shaping");
  const decode = async (p: string) => {
    const { data, info } = await sharp(p).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { width: info.width, height: info.height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength) };
  };
  const exported = await decode(file);
  const base = await decode(join(FIXTURES, "grey.jpg"));
  const edit = eng.patchPhotoEdit(eng.defaultPhotoEdit(), { overlays: [eng.createTextOverlay(TEXT)] });
  expect(await enableTextShaping()).toBe(true);
  const shaped = eng.renderPhoto(base, edit);
  eng.setTextShaper(null);
  const unshaped = eng.renderPhoto(base, edit);
  const diff = (x: Uint8ClampedArray) => { let d = 0; for (let i = 0; i < x.length; i += 4) d += Math.abs(x[i]! - exported.data[i]!); return d / (x.length / 4); };
  expect([exported.width, exported.height]).toEqual([1200, 800]);
  expect(diff(shaped.data)).toBeLessThan(0.5); // browser output == shaped engine output
  expect(diff(unshaped.data)).toBeGreaterThan(diff(shaped.data) + 0.5); // and clearly not the unshaped one
  expect(errors).toEqual([]);
});
