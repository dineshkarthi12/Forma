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
  // FORMA_DESKTOP_EXECUTABLE runs the suite against a packaged build (e.g. release/linux-unpacked/forma).
  const packaged = process.env.FORMA_DESKTOP_EXECUTABLE;
  app = await electron.launch(packaged
    ? { executablePath: packaged, args: ["--no-sandbox"], env: { ...process.env, FORMA_USER_DATA: userData } }
    : { args: [resolve(__dirname, "../../out/main/index.js"), "--no-sandbox"], env: { ...process.env, FORMA_USER_DATA: userData } });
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
  // Installer builds must use their bundled FFmpeg (CI sets this when testing packaged apps).
  if (process.env.FORMA_EXPECT_BUNDLED_FFMPEG === "1") {
    const info = (await page.evaluate(() => window.forma.info())) as { ffmpegSource: string; ffmpeg: string };
    expect(info.ffmpegSource).toBe("bundled");
    expect(info.ffmpeg).toMatch(/resources[\\/]ffmpeg[\\/]ffmpeg(\.exe)?$/i); // macOS: Contents/Resources
  }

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

test("develops a camera RAW (DNG) locally with LibRaw WebAssembly and exports the known scene", async () => {
  const page = await app.firstWindow();
  // 240×160 RGGB DNG: red | 18% grey | blue (linear), see scripts/fixtures/make_dng.py.
  const dng = resolve(__dirname, "../../../media-worker/test/fixtures/scene.dng");
  const out = join(root, "scene-dev.png");
  await page.getByRole("tab", { name: "Media" }).click();
  await mockDialogs([dng], out);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  const tile = page.getByRole("button", { name: "Open scene.dng" });
  await expect(tile).toContainText("RAW");
  await tile.click();
  await expect(page.getByRole("slider", { name: "Exposure" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Export image" });
  await dlg.getByLabel("Format").selectOption("image/png");
  await dlg.getByRole("button", { name: "Export" }).click();
  await expect.poll(() => existsSync(out)).toBe(true);

  // Decode with FFmpeg and sample the middle of each third.
  const px = execFileSync("ffmpeg", ["-v", "error", "-i", out, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  expect(px.length).toBe(240 * 160 * 3);
  const at = (x: number) => Array.from(px.subarray((80 * 240 + x) * 3, (80 * 240 + x) * 3 + 3));
  const enc = (v: number) => Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255);
  const expectNear = (got: number[], lin: number[]) => lin.forEach((l, i) => expect(Math.abs(got[i]! - enc(l)), `${got} vs ${lin.map(enc)}`).toBeLessThanOrEqual(4));
  expectNear(at(40), [0.6, 0.1, 0.08]);
  expectNear(at(120), [0.18, 0.18, 0.18]);
  expectNear(at(200), [0.08, 0.15, 0.7]);
});

test("shapes Tamil text offline (HarfBuzz WebAssembly) exactly like the engine", async () => {
  const page = await app.firstWindow();
  const png = join(root, "plate.png");
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=0x2E5E6A:s=900x600", "-frames:v", "1", png]);
  const out = join(root, "plate-tamil.png");
  await page.getByRole("tab", { name: "Media" }).click();
  await mockDialogs([png], out);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("button", { name: "Open plate.png" }).click();
  await page.getByRole("button", { name: "Text & shapes" }).click();
  await expect(page.getByRole("application", { name: "Text and shapes" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Add text" }).click();
  const TEXT = "கொண்டாட்டம்";
  await page.getByLabel("Text content").fill(TEXT);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Export image" });
  await dlg.getByLabel("Format").selectOption("image/png");
  await dlg.getByRole("button", { name: "Export" }).click();
  await expect.poll(() => existsSync(out)).toBe(true);

  const sharp = (await import("sharp")).default;
  const eng = await import("@forma/image-engine");
  const { enableTextShaping } = await import("@forma/image-engine/shaping");
  const decode = async (p: string) => {
    const { data, info } = await sharp(p).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { width: info.width, height: info.height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength) };
  };
  const exported = await decode(out);
  const edit = eng.patchPhotoEdit(eng.defaultPhotoEdit(), { overlays: [eng.createTextOverlay(TEXT)] });
  expect(await enableTextShaping()).toBe(true);
  const expected = eng.renderPhoto(await decode(png), edit);
  let d = 0;
  for (let i = 0; i < expected.data.length; i += 4) d += Math.abs(expected.data[i]! - exported.data[i]!);
  expect(d / (expected.data.length / 4)).toBeLessThan(0.5);
});
