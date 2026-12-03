import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = "postgresql://forma:forma@localhost:5432/forma_worker_test?schema=public";
const root = mkdtempSync(join(tmpdir(), "forma-worker-test-"));
process.env.STORAGE_ROOT = root;
process.env.FILE_SIGNING_SECRET = "worker-test-secret-0123456789abcdefgh";

const { getPrisma } = await import("@forma/database");
const { FileSystemStorage } = await import("@forma/storage");
const { createTimeline, addClip, createClip } = await import("@forma/video-engine");
const { probe } = await import("@forma/video-engine/node");
const { processMedia, processRender, processPhotoExport } = await import("../src/processors");
const sharp = (await import("sharp")).default;

const prisma = getPrisma();
const storage = new FileSystemStorage({ root, publicBaseUrl: "http://x/files", signingSecret: process.env.FILE_SIGNING_SECRET! });
const published: Array<{ type: string; status?: string; progress?: number }> = [];
const ctx = { prisma, storage, ffmpeg: "ffmpeg", ffprobe: "ffprobe", publish: async (e: { type: string }) => void published.push(e) };
let workspaceId = "";
let userId = "";

async function addAsset(name: string, kind: "IMAGE" | "VIDEO" | "AUDIO", mime: string, data: Buffer) {
  const key = `${workspaceId}/originals/${Math.random().toString(36).slice(2)}/${name}`;
  await storage.put(key, data, mime);
  return prisma.mediaAsset.create({ data: { workspaceId, name, kind, mimeType: mime, sizeBytes: BigInt(data.length), originalKey: key, uploadedById: userId } });
}

beforeAll(async () => {
  execFileSync("npx", ["prisma", "migrate", "deploy"], { cwd: resolve(__dirname, "../../../packages/database"), env: process.env, stdio: "ignore" });
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
  const u = await prisma.user.create({ data: { email: "w@forma.test", name: "Worker", passwordHash: "x" } });
  const w = await prisma.workspace.create({ data: { name: "W", slug: "w", members: { create: { userId: u.id, role: "OWNER" } }, storageUsage: { create: {} } } });
  userId = u.id;
  workspaceId = w.id;
});
afterAll(async () => {
  await prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
});

describe("media processing", () => {
  it("extracts EXIF, honours orientation and writes thumbnail + preview", async () => {
    const jpeg = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 30, g: 120, b: 110 } } })
      .jpeg()
      .withMetadata({ orientation: 6 }) // withExif() ignores Orientation
      .withExifMerge({ IFD0: { Make: "FORMA", Model: "Test Cam" } })
      .toBuffer();
    const a = await addAsset("ridge.jpg", "IMAGE", "image/jpeg", jpeg);
    await processMedia(ctx, a.id);
    const done = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: a.id }, include: { metadata: true } });
    expect(done.status).toBe("READY");
    const meta = done.metadata!.data as Record<string, unknown>;
    expect(meta).toMatchObject({ width: 2000, height: 3000, camera: "FORMA Test Cam" }); // rotated by EXIF orientation 6
    const thumb = await sharp(await streamToBuffer((await storage.get(done.thumbKey!)).body)).metadata();
    expect([thumb.width, thumb.height]).toEqual([320, 480]);
    const usage = await prisma.storageUsage.findUniqueOrThrow({ where: { workspaceId } });
    expect(Number(usage.usedBytes)).toBeGreaterThan(0);
  });

  it("probes video, generates a playable 720p proxy, thumbnail and waveform", async () => {
    const path = join(root, "clip.mov");
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=25:d=3", "-f", "lavfi", "-i", "sine=frequency=330:duration=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path]);
    const { readFile } = await import("node:fs/promises");
    const a = await addAsset("clip.mov", "VIDEO", "video/quicktime", await readFile(path));
    await processMedia(ctx, a.id);
    const done = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: a.id }, include: { metadata: true } });
    expect(done.status).toBe("READY");
    expect(done.metadata!.data).toMatchObject({ width: 1920, height: 1080, frameRate: 25, videoCodec: "h264", audioChannels: 1, hasVideo: true, hasAudio: true });
    const proxyFile = join(root, "proxy-check.mp4");
    const { writeFile } = await import("node:fs/promises");
    await writeFile(proxyFile, await streamToBuffer((await storage.get(done.proxyKey!)).body));
    const p = await probe(proxyFile);
    expect(p.video).toMatchObject({ codec: "h264", height: 720, width: 1280 });
    const wf = JSON.parse((await streamToBuffer((await storage.get((done.metadata!.data as { waveformKey: string }).waveformKey)).body)).toString());
    expect(wf.peaks.length).toBeGreaterThan(500);
    expect(Math.max(...wf.peaks)).toBeGreaterThan(0.05);
  });

  it("marks undecodable files as FAILED with a reason", async () => {
    const a = await addAsset("broken.jpg", "IMAGE", "image/jpeg", Buffer.from([0xff, 0xd8, 0xff, 0x00, 1, 2, 3]));
    await expect(processMedia(ctx, a.id)).rejects.toThrow();
    const done = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: a.id } });
    expect(done.status).toBe("FAILED");
    expect(done.error).toBeTruthy();
  });
});

describe("cloud render", () => {
  async function projectWithTimeline(tl: unknown) {
    const p = await prisma.project.create({ data: { workspaceId, name: "Cut", kind: "VIDEO", createdById: userId, headVersion: 1 } });
    await prisma.projectVersion.create({ data: { projectId: p.id, number: 1, baseVersion: 0, document: { schema: 1, photos: {}, activePhotoId: null, timeline: tl } as object, client: "web", authorId: userId } });
    return p;
  }

  it("renders the saved timeline, validates and stores the output", async () => {
    const video = await prisma.mediaAsset.findFirstOrThrow({ where: { name: "clip.mov" } });
    const image = await prisma.mediaAsset.findFirstOrThrow({ where: { name: "ridge.jpg" } });
    let tl = createTimeline({ fps: 25, width: 1280, height: 720 });
    tl = addClip(tl, tl.tracks[0]!.id, createClip({ kind: "video", name: "clip", assetId: video.id, start: 0, duration: 50, sourceIn: 0.5, sourceDuration: 3 }));
    tl = addClip(tl, tl.tracks[0]!.id, createClip({ kind: "image", name: "still", assetId: image.id, start: 50, duration: 25 }));
    const p = await projectWithTimeline(tl);
    const job = await prisma.exportJob.create({ data: { workspaceId, projectId: p.id, userId, preset: "h264-720p", fileName: "Cut.mp4", version: 1 } });
    await processRender(ctx, job.id);
    const done = await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(done.status).toBe("SUCCEEDED");
    expect(done.progress).toBe(1);
    const out = join(root, "render-check.mp4");
    const { writeFile } = await import("node:fs/promises");
    await writeFile(out, await streamToBuffer((await storage.get(done.outputKey!)).body));
    const info = await probe(out);
    expect(info.video).toMatchObject({ codec: "h264", width: 1280, height: 720 });
    expect(info.durationSec).toBeCloseTo(3, 1);
    expect(info.audio?.codec).toBe("aac");
    const exportEvents = published.filter((e) => e.type === "export.updated");
    expect(exportEvents[0]).toMatchObject({ status: "RUNNING", progress: 0 });
    expect(exportEvents.at(-1)).toMatchObject({ status: "SUCCEEDED", progress: 1 });
    expect(published.some((e) => e.type === "media.updated" && e.status === "READY")).toBe(true);
    const note = await prisma.notification.findFirst({ where: { userId, type: "export" } });
    expect(note?.title).toBe("Export ready: Cut.mp4");
  });

  it("fails clearly when media belongs to another workspace or is missing", async () => {
    let tl = createTimeline();
    tl = addClip(tl, tl.tracks[0]!.id, createClip({ kind: "video", name: "ghost", assetId: "not-a-real-asset", start: 0, duration: 25, sourceDuration: 10 }));
    const p = await projectWithTimeline(tl);
    const job = await prisma.exportJob.create({ data: { workspaceId, projectId: p.id, userId, preset: "h264-720p", fileName: "Bad.mp4", version: 1 } });
    await expect(processRender(ctx, job.id)).rejects.toThrow(/missing/);
    expect((await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("FAILED");
  });

  it("skips jobs cancelled before they start", async () => {
    const p = await projectWithTimeline(createTimeline());
    const job = await prisma.exportJob.create({ data: { workspaceId, projectId: p.id, userId, preset: "h264-720p", fileName: "X.mp4", version: 1, status: "CANCELLED" } });
    await processRender(ctx, job.id);
    expect((await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("CANCELLED");
  });
});

describe("photo export", () => {
  it("renders the saved edit at full resolution, honouring orientation", async () => {
    const jpeg = await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: 90, g: 90, b: 90 } } }).jpeg({ quality: 95 }).withMetadata({ orientation: 6 }).toBuffer();
    const a = await addAsset("portrait.jpg", "IMAGE", "image/jpeg", jpeg);
    const p = await prisma.project.create({ data: { workspaceId, name: "Stills", kind: "PHOTO", createdById: userId, headVersion: 1 } });
    const { defaultPhotoEdit, patchPhotoEdit } = await import("@forma/image-engine");
    const edit = patchPhotoEdit(defaultPhotoEdit(), { basic: { exposure: 1 } });
    await prisma.projectVersion.create({ data: { projectId: p.id, number: 1, baseVersion: 0, document: { schema: 1, photos: { [a.id]: { assetId: a.id, edit, modifiedAt: 1 } }, activePhotoId: a.id, timeline: null } as object, client: "mobile", authorId: userId } });
    const job = await prisma.exportJob.create({ data: { workspaceId, projectId: p.id, userId, preset: "photo-jpeg", fileName: "portrait-edit.jpg", version: 1, assetId: a.id, params: { quality: 90 } } });
    await processPhotoExport(ctx, job.id);
    const done = await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(done.status).toBe("SUCCEEDED");
    const out = await streamToBuffer((await storage.get(done.outputKey!)).body);
    const meta = await sharp(out).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 800, 1200]); // EXIF rotation applied
    const { data } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]!).toBeGreaterThan(115); // +1 EV: 90 → ~125 in sRGB
    expect(published.some((e) => e.type === "export.updated" && e.status === "SUCCEEDED")).toBe(true);
  });

  it("applies masked layers in full-resolution server exports (16-bit too)", async () => {
    const png = await sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 100, g: 100, b: 100 } } }).png().toBuffer();
    const a = await addAsset("layers.png", "IMAGE", "image/png", png);
    const p = await prisma.project.create({ data: { workspaceId, name: "Layered", kind: "PHOTO", createdById: userId, headVersion: 1 } });
    const { createLayer, defaultPhotoEdit, patchPhotoEdit } = await import("@forma/image-engine");
    const l = createLayer("adjust", "linear");
    l.adjust.exposure = 1;
    l.mask.linear = { x0: 0.5, y0: 0, x1: 0.5, y1: 0.5 }; // top half only
    const edit = patchPhotoEdit(defaultPhotoEdit(), { layers: [l], geometry: { flipV: true } }); // flipped: effect lands at the bottom
    await prisma.projectVersion.create({ data: { projectId: p.id, number: 1, baseVersion: 0, document: { schema: 1, photos: { [a.id]: { assetId: a.id, edit, modifiedAt: 1 } }, activePhotoId: a.id, timeline: null } as object, client: "web", authorId: userId } });
    for (const [preset, params] of [["photo-png", {}], ["photo-tiff", { bitDepth: 16 }]] as const) {
      const job = await prisma.exportJob.create({ data: { workspaceId, projectId: p.id, userId, preset, fileName: `layers.${preset === "photo-png" ? "png" : "tif"}`, version: 1, assetId: a.id, params } });
      await processPhotoExport(ctx, job.id);
      const done = await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(done.status).toBe("SUCCEEDED");
      const out = await streamToBuffer((await storage.get(done.outputKey!)).body);
      const { data, info } = await sharp(out).raw({ depth: "uchar" }).toBuffer({ resolveWithObject: true });
      const at = (y: number) => data[(y * info.width + 300) * info.channels]!;
      expect(at(395), preset).toBeGreaterThan(125); // source top (now bottom) brightened
      expect(Math.abs(at(5) - 100), preset).toBeLessThanOrEqual(2); // source bottom untouched
    }
  });

  it("applies heal spots in server exports", async () => {
    const png = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 140, g: 140, b: 140 } } })
      .composite([{ input: await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 20, g: 20, b: 20 } } }).png().toBuffer(), left: 192, top: 142 }])
      .png().toBuffer();
    const a = await addAsset("spot.png", "IMAGE", "image/png", png);
    const p = await prisma.project.create({ data: { workspaceId, name: "Retouched", kind: "PHOTO", createdById: userId, headVersion: 1 } });
    const { defaultPhotoEdit, patchPhotoEdit } = await import("@forma/image-engine");
    const edit = patchPhotoEdit(defaultPhotoEdit(), { retouch: [{ id: "r1", mode: "heal", x: 0.5, y: 0.5, sx: 0.25, sy: 0.5, radius: 0.06, feather: 0.3, opacity: 1 }] });
    await prisma.projectVersion.create({ data: { projectId: p.id, number: 1, baseVersion: 0, document: { schema: 1, photos: { [a.id]: { assetId: a.id, edit, modifiedAt: 1 } }, activePhotoId: a.id, timeline: null } as object, client: "web", authorId: userId } });
    const job = await prisma.exportJob.create({ data: { workspaceId, projectId: p.id, userId, preset: "photo-png", fileName: "spot.png", version: 1, assetId: a.id } });
    await processPhotoExport(ctx, job.id);
    const done = await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } });
    const { data, info } = await sharp(await streamToBuffer((await storage.get(done.outputKey!)).body)).raw().toBuffer({ resolveWithObject: true });
    expect(Math.abs(data[(150 * info.width + 200) * info.channels]! - 140)).toBeLessThanOrEqual(3); // blemish healed
  });

  it("renders text and shapes in server exports with the embedded fonts", async () => {
    const png = await sharp({ create: { width: 500, height: 300, channels: 3, background: { r: 40, g: 40, b: 40 } } }).png().toBuffer();
    const a = await addAsset("poster.png", "IMAGE", "image/png", png);
    const p = await prisma.project.create({ data: { workspaceId, name: "Poster", kind: "PHOTO", createdById: userId, headVersion: 1 } });
    const { createShapeOverlay, createTextOverlay, defaultPhotoEdit, patchPhotoEdit } = await import("@forma/image-engine");
    const text = { ...createTextOverlay("HELLO"), color: "#FFFFFF", size: 0.2, y: 0.3, shadow: { ...createTextOverlay().shadow, enabled: false } };
    const rect = { ...createShapeOverlay("rect"), fill: "#FF0000", x: 0.5, y: 0.8, w: 0.4, h: 0.15 };
    const edit = patchPhotoEdit(defaultPhotoEdit(), { overlays: [text, rect] });
    await prisma.projectVersion.create({ data: { projectId: p.id, number: 1, baseVersion: 0, document: { schema: 1, photos: { [a.id]: { assetId: a.id, edit, modifiedAt: 1 } }, activePhotoId: a.id, timeline: null } as object, client: "web", authorId: userId } });
    const job = await prisma.exportJob.create({ data: { workspaceId, projectId: p.id, userId, preset: "photo-png", fileName: "poster.png", version: 1, assetId: a.id } });
    await processPhotoExport(ctx, job.id);
    const done = await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } });
    const { data, info } = await sharp(await streamToBuffer((await storage.get(done.outputKey!)).body)).raw().toBuffer({ resolveWithObject: true });
    let white = 0;
    for (let y = 40; y < 140; y++) for (let x = 0; x < 500; x++) if (data[(y * 500 + x) * info.channels]! > 230) white++;
    expect(white).toBeGreaterThan(1500); // "HELLO" at 60 px
    expect(Array.from(data.subarray((240 * 500 + 250) * info.channels, (240 * 500 + 250) * info.channels + 3))).toEqual([255, 0, 0]);
  });

  it("places image layers from other workspace photos in server exports", async () => {
    const basePng = await sharp({ create: { width: 400, height: 200, channels: 3, background: { r: 100, g: 100, b: 100 } } }).png().toBuffer();
    const logoPng = await sharp({ create: { width: 20, height: 20, channels: 4, background: { r: 0, g: 0, b: 255, alpha: 1 } } }).png().toBuffer();
    const a = await addAsset("base.png", "IMAGE", "image/png", basePng);
    const logo = await addAsset("logo.png", "IMAGE", "image/png", logoPng);
    const p = await prisma.project.create({ data: { workspaceId, name: "Composite", kind: "PHOTO", createdById: userId, headVersion: 1 } });
    const { createImageLayer, defaultPhotoEdit, patchPhotoEdit } = await import("@forma/image-engine");
    const l = createImageLayer(logo.id, "logo.png");
    Object.assign(l.image!, { x: 0.25, y: 0.5, width: 0.2 }); // 40 px square centred at (100, 100)
    const edit = patchPhotoEdit(defaultPhotoEdit(), { layers: [l] });
    await prisma.projectVersion.create({ data: { projectId: p.id, number: 1, baseVersion: 0, document: { schema: 1, photos: { [a.id]: { assetId: a.id, edit, modifiedAt: 1 } }, activePhotoId: a.id, timeline: null } as object, client: "web", authorId: userId } });
    const job = await prisma.exportJob.create({ data: { workspaceId, projectId: p.id, userId, preset: "photo-png", fileName: "composite.png", version: 1, assetId: a.id } });
    await processPhotoExport(ctx, job.id);
    const done = await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } });
    const { data, info } = await sharp(await streamToBuffer((await storage.get(done.outputKey!)).body)).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => Array.from(data.subarray((y * 400 + x) * info.channels, (y * 400 + x) * info.channels + 3));
    expect(at(100, 100)).toEqual([0, 0, 255]);
    expect(at(300, 100)).toEqual([100, 100, 100]);
  });

  it("shapes Tamil text in server exports (HarfBuzz)", async () => {
    const png = await sharp({ create: { width: 600, height: 200, channels: 3, background: { r: 30, g: 30, b: 30 } } }).png().toBuffer();
    const a = await addAsset("tamil.png", "IMAGE", "image/png", png);
    const p = await prisma.project.create({ data: { workspaceId, name: "Tamil", kind: "PHOTO", createdById: userId, headVersion: 1 } });
    const { createTextOverlay, defaultPhotoEdit, patchPhotoEdit, renderPhoto, setTextShaper } = await import("@forma/image-engine");
    const text = { ...createTextOverlay("கொண்டாட்டம்"), font: "inter-bold" as const, size: 0.25, shadow: { ...createTextOverlay().shadow, enabled: false } };
    const edit = patchPhotoEdit(defaultPhotoEdit(), { overlays: [text] });
    await prisma.projectVersion.create({ data: { projectId: p.id, number: 1, baseVersion: 0, document: { schema: 1, photos: { [a.id]: { assetId: a.id, edit, modifiedAt: 1 } }, activePhotoId: a.id, timeline: null } as object, client: "web", authorId: userId } });
    const job = await prisma.exportJob.create({ data: { workspaceId, projectId: p.id, userId, preset: "photo-png", fileName: "tamil.png", version: 1, assetId: a.id } });
    await processPhotoExport(ctx, job.id);
    const done = await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } });
    const { data } = await sharp(await streamToBuffer((await storage.get(done.outputKey!)).body)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    // Same edit rendered here with and without shaping: the export matches the shaped one.
    const base = { width: 600, height: 200, data: new Uint8ClampedArray(600 * 200 * 4).fill(30).map((v, i) => (i % 4 === 3 ? 255 : v)) };
    const shaped = renderPhoto(base, edit);
    const shaper = (globalThis as Record<symbol, unknown>)[Symbol.for("forma.image-engine.textShaper")];
    setTextShaper(null);
    const unshaped = renderPhoto(base, edit);
    setTextShaper(shaper as never);
    const diff = (x: Uint8ClampedArray) => { let d = 0; for (let i = 0; i < x.length; i += 4) d += Math.abs(x[i]! - data[i]!); return d / (x.length / 4); };
    expect(diff(shaped.data)).toBeLessThan(0.5);
    expect(diff(unshaped.data)).toBeGreaterThan(2);
  });

  it("fails cleanly for missing photos", async () => {
    const p = await prisma.project.findFirstOrThrow({ where: { name: "Stills" } });
    const job = await prisma.exportJob.create({ data: { workspaceId, projectId: p.id, userId, preset: "photo-png", fileName: "x.png", version: 1, assetId: "missing" } });
    await expect(processPhotoExport(ctx, job.id)).rejects.toThrow(/no longer exists/);
    expect((await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("FAILED");
  });
});

async function streamToBuffer(s: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of s) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}
