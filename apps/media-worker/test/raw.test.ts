import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = "postgresql://forma:forma@localhost:5432/forma_worker_test?schema=public";
const root = mkdtempSync(join(tmpdir(), "forma-raw-test-"));
const FIXTURE = join(__dirname, "fixtures/scene.dng"); // scripts/fixtures/make_dng.py, 240×160

const { getPrisma } = await import("@forma/database");
const { FileSystemStorage } = await import("@forma/storage");
const { defaultPhotoEdit, patchPhotoEdit } = await import("@forma/image-engine");
const { developRaw, encodeSrgb8, parsePpm, processMedia, processPhotoExport, rawDevelopAvailable } = await import("../src/processors");
const sharp = (await import("sharp")).default;

const prisma = getPrisma();
const storage = new FileSystemStorage({ root, publicBaseUrl: "http://x/files", signingSecret: "s".repeat(40) });
const ctx = { prisma, storage, ffmpeg: "ffmpeg", ffprobe: "ffprobe" };
let wid = "", uid = "";
const near = (got: number[], want: number[], tol: number) => got.forEach((g, i) => expect(Math.abs(g - want[i]!), `${got} vs ${want}`).toBeLessThanOrEqual(tol));

beforeAll(async () => {
  execFileSync("npx", ["prisma", "migrate", "deploy"], { cwd: resolve(__dirname, "../../../packages/database"), env: process.env, stdio: "ignore" });
  const u = await prisma.user.create({ data: { email: `raw${Date.now()}@forma.test`, name: "Raw", passwordHash: "x" } });
  const w = await prisma.workspace.create({ data: { name: "Raw", slug: `raw-${Date.now()}`, members: { create: { userId: u.id, role: "OWNER" } }, storageUsage: { create: {} } } });
  uid = u.id;
  wid = w.id;
});
afterAll(async () => {
  await prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
});

describe("PPM parsing", () => {
  it("reads 16-bit big-endian samples", () => {
    const body = Buffer.alloc(2 * 3 * 2);
    [65535, 0, 32768, 1, 2, 3].forEach((v, i) => body.writeUInt16BE(v, i * 2));
    const img = parsePpm(Buffer.concat([Buffer.from("P6\n# c\n2 1\n65535\n"), body]));
    expect([img.width, img.height, Array.from(img.data)]).toEqual([2, 1, [65535, 0, 32768, 1, 2, 3]]);
  });
});

describe.skipIf(!rawDevelopAvailable())("RAW development (LibRaw)", () => {
  it("demosaics the DNG back to the known scene in linear light", async () => {
    const dir = mkdtempSync(join(root, "dev-"));
    const lin = await developRaw(FIXTURE, dir);
    expect([lin.width, lin.height]).toEqual([240, 160]);
    const at = (x: number, y: number) => [0, 1, 2].map((c) => lin.data[(y * lin.width + x) * 3 + c]! / 65535);
    near(at(40, 80), [0.6, 0.1, 0.08], 0.01); // red third
    near(at(120, 80), [0.18, 0.18, 0.18], 0.01); // grey
    near(at(200, 80), [0.08, 0.15, 0.7], 0.01); // blue third
    const srgb = encodeSrgb8(lin);
    const i = (80 * 240 + 120) * 4;
    near([srgb.data[i]!, srgb.data[i + 1]!, srgb.data[i + 2]!], [118, 118, 118], 2); // sRGB(0.18) = 117.6
  });

  it("builds previews from the developed image and exports full resolution from the RAW", async () => {
    const key = `${wid}/originals/r/scene.dng`;
    await storage.put(key, readFileSync(FIXTURE), "image/x-adobe-dng");
    const a = await prisma.mediaAsset.create({ data: { workspaceId: wid, name: "scene.dng", kind: "RAW", mimeType: "image/x-adobe-dng", sizeBytes: 1n, originalKey: key, uploadedById: uid } });
    await processMedia(ctx, a.id);
    const done = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: a.id }, include: { metadata: true } });
    expect(done.status).toBe("READY");
    expect(done.metadata!.data).toMatchObject({ rawPreview: "developed", width: 240, height: 160, camera: "FORMA Test Bayer" });
    const chunks: Buffer[] = [];
    for await (const c of (await storage.get(done.previewKey!)).body) chunks.push(c as Buffer);
    const { data, info } = await sharp(Buffer.concat(chunks)).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number) => [0, 1, 2].map((c) => data[(80 * info.width + x) * info.channels + c]!);
    near(px(40), [203, 89, 79], 6); // sRGB of the red patch (JPEG tolerance)
    near(px(200), [79, 108, 218], 6);

    const p = await prisma.project.create({ data: { workspaceId: wid, name: "Raw", kind: "PHOTO", createdById: uid, headVersion: 1 } });
    const edit = patchPhotoEdit(defaultPhotoEdit(), { basic: { saturation: -100 } });
    await prisma.projectVersion.create({ data: { projectId: p.id, number: 1, baseVersion: 0, document: { schema: 1, photos: { [a.id]: { assetId: a.id, edit, modifiedAt: 1 } }, activePhotoId: a.id, timeline: null } as object, client: "web", authorId: uid } });
    const job = await prisma.exportJob.create({ data: { workspaceId: wid, projectId: p.id, userId: uid, preset: "photo-png", fileName: "scene-edit.png", version: 1, assetId: a.id } });
    await processPhotoExport(ctx, job.id);
    const out = await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(out.status).toBe("SUCCEEDED");
    const outChunks: Buffer[] = [];
    for await (const c of (await storage.get(out.outputKey!)).body) outChunks.push(c as Buffer);
    const decoded = await sharp(Buffer.concat(outChunks)).raw().toBuffer({ resolveWithObject: true });
    expect([decoded.info.width, decoded.info.height]).toEqual([240, 160]);
    const o = (40 + 80 * 240) * decoded.info.channels;
    expect(Math.max(decoded.data[o]!, decoded.data[o + 1]!, decoded.data[o + 2]!) - Math.min(decoded.data[o]!, decoded.data[o + 1]!, decoded.data[o + 2]!)).toBeLessThanOrEqual(1); // saturation −100 applied to the developed RAW
  });

  it("exports a 16-bit TIFF straight from the 16-bit development", async () => {
    const a = await prisma.mediaAsset.findFirstOrThrow({ where: { name: "scene.dng", workspaceId: wid } });
    const p = await prisma.project.findFirstOrThrow({ where: { name: "Raw", workspaceId: wid } });
    await prisma.projectVersion.update({ where: { projectId_number: { projectId: p.id, number: 1 } }, data: { document: { schema: 1, photos: {}, activePhotoId: null, timeline: null } } });
    const job = await prisma.exportJob.create({ data: { workspaceId: wid, projectId: p.id, userId: uid, preset: "photo-tiff", fileName: "scene-edit.tif", version: 1, assetId: a.id, params: { bitDepth: 16 } } });
    await processPhotoExport(ctx, job.id);
    const out = await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(out.status).toBe("SUCCEEDED");
    const chunks: Buffer[] = [];
    for await (const c of (await storage.get(out.outputKey!)).body) chunks.push(c as Buffer);
    const file = join(root, "out16.tif");
    (await import("node:fs")).writeFileSync(file, Buffer.concat(chunks));
    expect((await sharp(file).metadata()).depth).toBe("ushort");
    const raw = execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgb48le", "pipe:1"]);
    const at = (x: number, y: number) => [0, 1, 2].map((c) => raw.readUInt16LE(((y * 240 + x) * 3 + c) * 2));
    near(at(120, 80), [30230, 30230, 30230], 40); // sRGB(0.18) in 16-bit = 30230; 8-bit could only say 117×257 = 30069
  });
});
