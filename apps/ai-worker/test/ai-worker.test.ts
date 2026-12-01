import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = "postgresql://forma:forma@localhost:5432/forma_worker_test?schema=public";
const root = mkdtempSync(join(tmpdir(), "forma-ai-test-"));

const { getPrisma } = await import("@forma/database");
const { FileSystemStorage } = await import("@forma/storage");
const { AiRegistry, AiProviderError } = await import("@forma/ai-adapters");
const { processAi } = await import("../src/process");
const sharp = (await import("sharp")).default;

const prisma = getPrisma();
const storage = new FileSystemStorage({ root, publicBaseUrl: "http://x/files", signingSecret: "s".repeat(40) });
const queued: string[] = [];
const ctx = { prisma, storage, ffmpeg: "ffmpeg", ffprobe: "ffprobe", enqueueMedia: async (id: string) => void queued.push(id) };
let wid = "", uid = "", assetId = "";

beforeAll(async () => {
  execFileSync("npx", ["prisma", "migrate", "deploy"], { cwd: resolve(__dirname, "../../../packages/database"), env: process.env, stdio: "ignore" });
  const u = await prisma.user.create({ data: { email: `ai${Date.now()}@forma.test`, name: "AI", passwordHash: "x" } });
  const w = await prisma.workspace.create({ data: { name: "AI", slug: `ai-${Date.now()}`, members: { create: { userId: u.id, role: "OWNER" } }, storageUsage: { create: {} } } });
  uid = u.id;
  wid = w.id;
  const png = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#20BFA5" } }).png().toBuffer();
  await storage.put(`${wid}/originals/a/in.png`, png, "image/png");
  assetId = (await prisma.mediaAsset.create({ data: { workspaceId: wid, name: "in.png", kind: "IMAGE", mimeType: "image/png", sizeBytes: BigInt(png.length), originalKey: `${wid}/originals/a/in.png`, uploadedById: uid, status: "READY" } })).id;
});
afterAll(async () => {
  await prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
});

const job = (data: Record<string, unknown>) => prisma.aIJob.create({ data: { workspaceId: wid, userId: uid, inputAssetId: assetId, params: {}, ...data } as never });

describe("AI worker", () => {
  it("runs the classical demo upscale and stores a clearly labelled new asset", async () => {
    const j = await job({ operation: "upscale", provider: "classical", demo: true, params: { factor: 2 } });
    await processAi(ctx, new AiRegistry(), j.id);
    const done = await prisma.aIJob.findUniqueOrThrow({ where: { id: j.id } });
    expect(done.status).toBe("SUCCEEDED");
    const result = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: done.resultAssetId! } });
    expect(result.name).toBe("in · upscaled (demo).png");
    const chunks: Buffer[] = [];
    for await (const c of (await storage.get(result.originalKey)).body) chunks.push(c as Buffer);
    const meta = await sharp(Buffer.concat(chunks)).metadata();
    expect([meta.width, meta.height]).toEqual([400, 200]);
    expect(queued).toContain(result.id);
    // the original is untouched
    expect((await prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } })).originalKey).toBe(`${wid}/originals/a/in.png`);
  });

  it("refuses to run when the stored demo label does not match the provider", async () => {
    const j = await job({ operation: "upscale", provider: "classical", demo: false });
    await processAi(ctx, new AiRegistry(), j.id);
    const done = await prisma.aIJob.findUniqueOrThrow({ where: { id: j.id } });
    expect(done.status).toBe("FAILED");
    expect(done.error).toMatch(/labelling/);
  });

  it("marks non-retryable provider errors FAILED and requeues retryable ones", async () => {
    const flaky = { id: "flaky", name: "Flaky", demo: false, operations: ["remove-background"] as const, status: () => ({ available: true }),
      run: async () => { throw new AiProviderError("upstream 503", "flaky", true, 503); } };
    const reg = new AiRegistry().register(flaky as never);
    const j = await job({ operation: "remove-background", provider: "flaky", demo: false });
    await expect(processAi(ctx, reg, j.id)).rejects.toThrow(/503/);
    expect((await prisma.aIJob.findUniqueOrThrow({ where: { id: j.id } })).status).toBe("QUEUED");
    const unconfigured = await job({ operation: "remove-background", provider: "stability", demo: false });
    await processAi(ctx, new AiRegistry(), unconfigured.id);
    expect((await prisma.aIJob.findUniqueOrThrow({ where: { id: unconfigured.id } })).status).toBe("FAILED");
  });
});
