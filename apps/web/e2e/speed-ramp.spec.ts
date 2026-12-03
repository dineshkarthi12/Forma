import { expect, test } from "@playwright/test";
import { execFileSync, } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp, trackConsole } from "./helpers";

test("speed ramp: build a slow-down in the graph editor and render it in the cloud", async ({ page }) => {
  const errors = trackConsole(page);
  await signUp(page);
  await createProject(page, "Ramp", "Video");
  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "clip.mp4"));
  await expect(page.getByRole("button", { name: /clip\.mp4, video/ })).toHaveAccessibleName(/ready/, { timeout: 60_000 });
  await page.getByRole("link", { name: "Open timeline" }).click();
  await page.getByRole("button", { name: "Add clip.mp4 to timeline" }).click();
  await page.getByRole("button", { name: /^clip\.mp4, 4\.0 seconds/ }).first().click();
  await page.getByRole("button", { name: "Graph editor" }).click();
  const graph = page.getByRole("region", { name: "Graph editor" });
  await graph.getByRole("tab", { name: "Speed" }).click();
  await graph.getByRole("button", { name: "Keyframe at playhead" }).click(); // 1× at frame 0
  const plot = (await graph.getByRole("group", { name: /Speed curve/ }).boundingBox())!;
  await page.mouse.dblclick(plot.x + 48 + (plot.width - 62) * 0.8, plot.y + plot.height / 2);
  const keys = graph.getByRole("slider", { name: /Speed keyframe at frame/ });
  await expect(keys).toHaveCount(2);
  await keys.nth(1).focus();
  await page.keyboard.press("Shift+ArrowDown"); // −0.5 → 0.5×
  await expect(keys.nth(1)).toHaveAttribute("aria-valuenow", "0.5");
  await expect(graph.getByRole("tab", { name: "Speed •" })).toBeVisible();
  await expect(page.getByText(/Speed ramp active/)).toBeVisible();
  await expect(page.getByLabel("Speed", { exact: true })).toBeDisabled();
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "Export" }).click();
  await page.getByLabel("Preset").selectOption({ label: "H.264 · 720p" });
  await page.getByRole("button", { name: "Start render" }).click();
  await page.getByRole("link", { name: "Close" }).click();
  await page.getByRole("tab", { name: "Exports" }).click();
  await expect(page.getByText("Succeeded")).toBeVisible({ timeout: 90_000 });
  const href = await page.getByRole("link", { name: "Download" }).getAttribute("href");
  const mp4 = join(FIXTURES, "ramp-render.mp4");
  writeFileSync(mp4, await (await page.request.get(href!)).body());
  const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", mp4]).toString());
  expect(Number(info.format.duration)).toBeCloseTo(4, 0); // the clip keeps its length on the timeline
  expect(errors).toEqual([]);
});
