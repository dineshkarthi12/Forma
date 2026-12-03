import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { FIXTURES } from "./global-setup";
import { createProject, signUp } from "./helpers";

test("upload video → proxy → timeline edit → cloud render succeeds", async ({ page }) => {
  await signUp(page);
  await createProject(page, "The Ridge — Cut", "Video");
  await page.locator('input[type="file"]').setInputFiles(join(FIXTURES, "clip.mp4"));
  const tile = page.getByRole("button", { name: /clip\.mp4, video/ });
  await expect(tile).toHaveAccessibleName(/ready/, { timeout: 60_000 }); // proxy + thumbnail + waveform generated

  await page.getByRole("link", { name: "Open timeline" }).click();
  await page.getByRole("button", { name: "Add clip.mp4 to timeline" }).click();
  const clips = page.getByRole("button", { name: /^clip\.mp4, 4\.0 seconds/ });
  await expect(clips).toHaveCount(2); // linked video + audio
  // split at 2 s
  for (let i = 0; i < 50; i++) await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Split at playhead (⌘K)" }).click();
  await expect(page.getByRole("button", { name: /^clip\.mp4, 2\.0 seconds/ })).toHaveCount(4);
  // Stabilise the first video clip: the cloud render then runs a vidstab analysis pass first.
  await page.getByRole("button", { name: /^clip\.mp4, 2\.0 seconds/ }).first().click();
  await page.getByRole("switch", { name: "Stabilise on export" }).click();
  await expect(page.getByRole("slider", { name: "Smoothness" })).toBeVisible();
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "Export" }).click();
  await page.getByLabel("Preset").selectOption({ label: "H.264 · 720p" });
  await page.getByRole("button", { name: "Start render" }).click();
  await expect(page.getByText("Export queued")).toBeVisible();

  await page.getByRole("link", { name: "Close" }).click();
  await page.getByRole("tab", { name: "Exports" }).click();
  await expect(page.getByText("Succeeded")).toBeVisible({ timeout: 90_000 });
  const href = await page.getByRole("link", { name: "Download" }).getAttribute("href");
  const res = await page.request.get(href!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("video/mp4");
  expect((await res.body()).length).toBeGreaterThan(10_000);
});

test("unauthenticated visitors are sent to sign in", async ({ page }) => {
  await page.goto("/app/projects");
  await expect(page).toHaveURL(/\/signin\?next=%2Fapp%2Fprojects/);
  await page.getByLabel("Email").fill("nobody@forma.test");
  await page.getByLabel("Password").fill("wrong password 1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Email or password is incorrect")).toHaveAttribute("role", "alert");
});
