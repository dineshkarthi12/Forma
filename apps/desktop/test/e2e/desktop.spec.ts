import { _electron as electron, expect, test, type ElectronApplication } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = mkdtempSync(join(tmpdir(), "forma-desktop-e2e-"));
const userData = join(root, "profile");
const jpg = join(root, "still.jpg");
const mp4 = join(root, "clip.mp4");
let app: ElectronApplication;

test.beforeAll(async () => {
  const ff = (a: string[]) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...a]);
  ff(["-f", "lavfi", "-i", "testsrc2=s=1200x800", "-frames:v", "1", jpg]);
  ff(["-f", "lavfi", "-i", "testsrc2=s=1280x720:r=25:d=3", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", mp4]);
  // A snapshot left by a "crashed" previous session.
  mkdirSync(join(userData, "recovery"), { recursive: true });
  writeFileSync(join(userData, "recovery", "crashed-1.json"), JSON.stringify({ name: "Lost edit", savedAt: new Date().toISOString(), document: { schema: 1, photos: {}, activePhotoId: null, timeline: null } }));
  app = await electron.launch({ args: [resolve(__dirname, "../../out/main/index.js"), "--no-sandbox"], env: { ...process.env, FORMA_USER_DATA: userData } });
});
test.afterAll(async () => app?.close());

/** Replaces native dialogs in the main process with canned answers. */
async function mockDialogs(open: string[], save: string) {
  await app.evaluate(({ dialog }, { open, save }) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: open })) as never;
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: save })) as never;
  }, { open, save });
}

test("secure renderer, crash recovery, import, photo export, project save and local render", async () => {
  const page = await app.firstWindow();
  await expect(page).toHaveTitle("FORMA");

  // Renderer isolation: no Node globals, only the narrow bridge.
  const surface = await page.evaluate(() => ({ require: typeof (window as never as { require?: unknown }).require, process: typeof (window as never as { process?: unknown }).process, api: Object.keys(window.forma).sort() }));
  expect(surface.require).toBe("undefined");
  expect(surface.process).toBe("undefined");
  expect(surface.api).toContain("importMedia");

  // Crash recovery prompt for the leftover snapshot.
  const rec = page.getByRole("dialog", { name: "Recover unsaved work?" });
  await expect(rec).toContainText("Lost edit");
  await rec.getByRole("button", { name: "Restore" }).click();
  await expect(rec).toBeHidden();
  await expect(page.getByText("Lost edit •")).toBeVisible();

  // Import local media through the (mocked) native dialog.
  await mockDialogs([jpg, mp4], join(root, "still-edit.jpg"));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("button", { name: "Open still.jpg" })).toBeVisible();
  await expect(page.getByText(/video · .* · 3\.0s/)).toBeVisible(); // probed with ffprobe in the main process

  // Photo: edit and export to disk.
  await page.getByRole("button", { name: "Open still.jpg" }).click();
  const exposure = page.getByRole("slider", { name: "Exposure" });
  await expect(exposure).toBeVisible({ timeout: 30_000 });
  await exposure.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("dialog", { name: "Export image" }).getByRole("button", { name: "Export" }).click();
  await expect.poll(() => existsSync(join(root, "still-edit.jpg"))).toBe(true);
  expect(readFileSync(join(root, "still-edit.jpg")).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));

  // Video: add the clip, render locally with FFmpeg.
  await page.getByRole("tab", { name: "Video" }).click();
  await page.getByRole("button", { name: "Add clip.mp4 to timeline" }).click();
  await mockDialogs([], join(root, "render.mp4"));
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("dialog", { name: "Export timeline" }).getByRole("button", { name: "Render" }).click();
  await expect(page.getByText("Render complete")).toBeVisible({ timeout: 60_000 });
  const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", join(root, "render.mp4")]).toString());
  expect(Number(info.format.duration)).toBeCloseTo(3, 0);
  expect(info.streams.map((s: { codec_type: string }) => s.codec_type).sort()).toEqual(["audio", "video"]);

  // Save the project file.
  await mockDialogs([], join(root, "project.forma"));
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => existsSync(join(root, "project.forma"))).toBe(true);
  const saved = JSON.parse(readFileSync(join(root, "project.forma"), "utf8"));
  expect(saved.format).toBe("forma-project");
  expect(saved.document.timeline.tracks[0].clips).toHaveLength(1);
  expect(Object.values(saved.document.photos)[0]).toMatchObject({ edit: { basic: { exposure: 0.1 } } });
});
