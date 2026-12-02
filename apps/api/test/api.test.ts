import type { INestApplication } from "@nestjs/common";
import { getPrisma } from "@forma/database";
import { createClip, createTimeline, addClip } from "@forma/video-engine";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QueueService } from "../src/jobs/queue.service";
import { auth, bootApp, makePng, signUp, upload } from "./helpers";

let app: INestApplication;
let http: ReturnType<INestApplication["getHttpServer"]>;
const prisma = getPrisma();

beforeAll(async () => {
  app = await bootApp();
  http = app.getHttpServer();
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("health", () => {
  it("reports database connectivity", async () => {
    const r = await request(http).get("/health").expect(200);
    expect(r.body).toMatchObject({ status: "ok", db: "ok" });
  });
});

describe("authentication", () => {
  it("web sign-up sets an HttpOnly cookie and never returns the token", async () => {
    const r = await request(http).post("/auth/signup").send({ name: "Web User", email: "web@forma.test", password: "longpassword1" }).expect(201);
    expect(r.body.token).toBeUndefined();
    const cookie = String(r.headers["set-cookie"]);
    expect(cookie).toMatch(/forma_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const me = await request(http).get("/auth/me").set("Cookie", cookie.split(";")[0]!).expect(200);
    expect(me.body.user.email).toBe("web@forma.test");
    expect(me.body.workspaces[0].role).toBe("OWNER");
  });

  it("rejects duplicate emails, weak passwords and wrong credentials", async () => {
    await request(http).post("/auth/signup").send({ name: "x", email: "WEB@forma.test", password: "longpassword1" }).expect(409);
    const weak = await request(http).post("/auth/signup").send({ name: "x", email: "weak@forma.test", password: "short" }).expect(400);
    expect(weak.body.error.code).toBe("VALIDATION_FAILED");
    expect(weak.body.error.details[0].path).toBe("password");
    const bad = await request(http).post("/auth/signin").send({ email: "web@forma.test", password: "wrongpassword1" }).expect(401);
    expect(bad.body.error.message).toBe("Email or password is incorrect");
    await request(http).post("/auth/signin").send({ email: "nobody@forma.test", password: "wrongpassword1" }).expect(401);
  });

  it("mobile sign-in returns a bearer token; sign-out revokes it", async () => {
    const r = await request(http).post("/auth/signin").set("X-Forma-Client", "mobile").send({ email: "web@forma.test", password: "longpassword1" }).expect(200);
    expect(r.body.token).toHaveLength(43);
    await request(http).get("/auth/me").set("Authorization", `Bearer ${r.body.token}`).expect(200);
    const sessions = await request(http).get("/auth/sessions").set(auth(r.body.token)).expect(200);
    expect(sessions.body.some((s: { current: boolean; client: string }) => s.current && s.client === "mobile")).toBe(true);
    await request(http).post("/auth/signout").set(auth(r.body.token)).expect(204);
    await request(http).get("/auth/me").set("Authorization", `Bearer ${r.body.token}`).expect(401);
  });

  it("stores only token hashes", async () => {
    const r = await request(http).post("/auth/signin").set("X-Forma-Client", "desktop").send({ email: "web@forma.test", password: "longpassword1" }).expect(200);
    const found = await prisma.session.findFirst({ where: { tokenHash: r.body.token } });
    expect(found).toBeNull();
  });

  it("blocks cookie-authenticated writes without the client header (CSRF)", async () => {
    const r = await request(http).post("/auth/signin").send({ email: "web@forma.test", password: "longpassword1" }).expect(200);
    const cookie = String(r.headers["set-cookie"]).split(";")[0]!;
    const me = await request(http).get("/auth/me").set("Cookie", cookie).expect(200);
    const wid = me.body.workspaces[0].id;
    const blocked = await request(http).post(`/workspaces/${wid}/projects`).set("Cookie", cookie).send({ name: "X", kind: "PHOTO" }).expect(403);
    expect(blocked.body.error.message).toMatch(/X-Forma-Client/);
    await request(http).post(`/workspaces/${wid}/projects`).set("Cookie", cookie).set("X-Forma-Client", "web").send({ name: "X", kind: "PHOTO" }).expect(201);
  });

  it("requires authentication for private routes", async () => {
    const r = await request(http).get("/workspaces").expect(401);
    expect(r.body.error.code).toBe("UNAUTHENTICATED");
  });
});

describe("projects and versions", () => {
  it("creates, lists, updates and versions a project with optimistic concurrency", async () => {
    const { token, workspaceId } = await signUp(app, "Ana Producer");
    const p = await request(http).post(`/workspaces/${workspaceId}/projects`).set(auth(token)).send({ name: "The Ridge", kind: "VIDEO" }).expect(201);
    expect(p.body).toMatchObject({ name: "The Ridge", kind: "VIDEO", status: "IN_PROGRESS", headVersion: 1 });
    const pid = p.body.id;

    const list = await request(http).get(`/workspaces/${workspaceId}/projects?q=ridge`).set(auth(token)).expect(200);
    expect(list.body.items.map((x: { id: string }) => x.id)).toEqual([pid]);

    const head = await request(http).get(`/projects/${pid}/versions/head`).set(auth(token)).expect(200);
    expect(head.body.document.timeline.tracks).toHaveLength(4);

    const doc = head.body.document;
    const v2 = await request(http).post(`/projects/${pid}/versions`).set(auth(token)).send({ baseVersion: 1, document: doc, client: "web", message: "edit" }).expect(201);
    expect(v2.body.number).toBe(2);

    const stale = await request(http).post(`/projects/${pid}/versions`).set(auth(token)).send({ baseVersion: 1, document: doc, client: "mobile" }).expect(409);
    expect(stale.body.error.code).toBe("VERSION_CONFLICT");
    expect(stale.body.error.details.head.number).toBe(2);

    const invalid = await request(http).post(`/projects/${pid}/versions`).set(auth(token)).send({ baseVersion: 2, document: { schema: 99 }, client: "web" }).expect(400);
    expect(invalid.body.error.message).toMatch(/schema/);

    const upd = await request(http).patch(`/projects/${pid}`).set(auth(token)).send({ status: "IN_REVIEW", description: "Feature film" }).expect(200);
    expect(upd.body.status).toBe("IN_REVIEW");

    const versions = await request(http).get(`/projects/${pid}/versions`).set(auth(token)).expect(200);
    expect(versions.body.items.map((v: { number: number }) => v.number)).toEqual([2, 1]);

    await request(http).delete(`/projects/${pid}`).set(auth(token)).expect(204);
    await request(http).get(`/projects/${pid}`).set(auth(token)).expect(404);
  });

  it("parallel saves from the same base produce exactly one winner", async () => {
    const { token, workspaceId } = await signUp(app);
    const p = await request(http).post(`/workspaces/${workspaceId}/projects`).set(auth(token)).send({ name: "Race", kind: "PHOTO" }).expect(201);
    const doc = (await request(http).get(`/projects/${p.body.id}/versions/head`).set(auth(token))).body.document;
    const results = await Promise.all(
      Array.from({ length: 5 }, () => request(http).post(`/projects/${p.body.id}/versions`).set(auth(token)).send({ baseVersion: 1, document: doc, client: "web" })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
  });
});

describe("team permissions (server-side RBAC)", () => {
  it("enforces membership and roles on every route", async () => {
    const owner = await signUp(app, "Owner");
    const other = await signUp(app, "Outsider");
    const p = await request(http).post(`/workspaces/${owner.workspaceId}/projects`).set(auth(owner.token)).send({ name: "Secret", kind: "PHOTO" }).expect(201);

    // non-members cannot even learn the project exists
    await request(http).get(`/projects/${p.body.id}`).set(auth(other.token)).expect(404);
    await request(http).get(`/workspaces/${owner.workspaceId}/media`).set(auth(other.token)).expect(404);

    // invite as viewer → accept
    const inv = await request(http).post(`/workspaces/${owner.workspaceId}/invites`).set(auth(owner.token)).send({ email: other.email, role: "VIEWER" }).expect(201);
    await request(http).get(`/invites/${inv.body.token}`).expect(200);
    await request(http).post(`/invites/${inv.body.token}/accept`).set(auth(other.token)).expect(201);
    await request(http).post(`/invites/${inv.body.token}/accept`).set(auth(other.token)).expect(404); // single use

    await request(http).get(`/projects/${p.body.id}`).set(auth(other.token)).expect(200);
    const denied = await request(http).patch(`/projects/${p.body.id}`).set(auth(other.token)).send({ name: "Hacked" }).expect(403);
    expect(denied.body.error.code).toBe("FORBIDDEN");
    await request(http).post(`/workspaces/${owner.workspaceId}/uploads`).set(auth(other.token)).send({ fileName: "a.png", mimeType: "image/png", sizeBytes: 10 }).expect(403);
    await request(http).post(`/projects/${p.body.id}/comments`).set(auth(other.token)).send({ body: "hi" }).expect(403);

    // a viewer cannot promote themself; the owner can promote them to reviewer
    await request(http).patch(`/workspaces/${owner.workspaceId}/members/${other.user.id}`).set(auth(other.token)).send({ role: "ADMIN" }).expect(403);
    await request(http).patch(`/workspaces/${owner.workspaceId}/members/${other.user.id}`).set(auth(owner.token)).send({ role: "REVIEWER" }).expect(200);
    const c = await request(http).post(`/projects/${p.body.id}/comments`).set(auth(other.token)).send({ body: "Lift the shadows a touch", timecodeSec: 12.5 }).expect(201);
    expect(c.body).toMatchObject({ authorName: "Outsider", timecodeSec: 12.5 });

    // the owner is notified
    const notes = await request(http).get("/notifications").set(auth(owner.token)).expect(200);
    expect(notes.body.items[0].title).toBe("Outsider commented on Secret");
    expect(notes.body.unread).toBeGreaterThan(0);
    await request(http).post("/notifications/read-all").set(auth(owner.token)).expect(204);
    expect((await request(http).get("/notifications").set(auth(owner.token))).body.unread).toBe(0);

    // reviewer approves; the last owner cannot be removed
    await request(http).post(`/projects/${p.body.id}/approvals`).set(auth(other.token)).send({ status: "APPROVED" }).expect(201);
    const approvals = await request(http).get(`/projects/${p.body.id}/approvals`).set(auth(owner.token)).expect(200);
    expect(approvals.body[0]).toMatchObject({ name: "Outsider", status: "APPROVED", version: 1 });
    await request(http).delete(`/workspaces/${owner.workspaceId}/members/${owner.user.id}`).set(auth(owner.token)).expect(409);

    const activity = await request(http).get(`/workspaces/${owner.workspaceId}/activity`).set(auth(owner.token)).expect(200);
    expect(activity.body.items.map((a: { action: string }) => a.action)).toEqual(expect.arrayContaining(["member.joined", "comment.created", "project.created"]));
  });

  it("invitations must be accepted by the invited email", async () => {
    const owner = await signUp(app);
    const intruder = await signUp(app);
    const inv = await request(http).post(`/workspaces/${owner.workspaceId}/invites`).set(auth(owner.token)).send({ email: "someone.else@forma.test", role: "EDITOR" }).expect(201);
    await request(http).post(`/invites/${inv.body.token}/accept`).set(auth(intruder.token)).expect(403);
    await request(http).post(`/workspaces/${owner.workspaceId}/invites`).set(auth(owner.token)).send({ email: "x@forma.test", role: "OWNER" }).expect(400);
  });
});

describe("uploads, media and signed files", () => {
  it("uploads in resumable parts, sniffs the real type and serves signed ranges", async () => {
    const { token, workspaceId } = await signUp(app);
    const png = makePng(320, 300); // ≈ 288 KB → 2 parts at 256 KB
    const s = await request(http).post(`/workspaces/${workspaceId}/uploads`).set(auth(token)).send({ fileName: "Ridge Dawn.PNG", mimeType: "image/png", sizeBytes: png.length, partSizeBytes: 262144 }).expect(201);
    expect(s.body.partCount).toBe(2);
    const id = s.body.id;
    const put = (n: number, buf: Buffer) => request(http).put(`/uploads/${id}/parts/${n}`).set(auth(token)).set("Content-Type", "application/octet-stream").send(buf);

    // out of order, with a wrong-sized part rejected and a retried part accepted
    await put(2, png.subarray(262144)).expect(200);
    const wrong = await put(1, png.subarray(0, 1000)).expect(400);
    expect(wrong.body.error.message).toMatch(/must be 262144 bytes/);
    const early = await request(http).post(`/uploads/${id}/complete`).set(auth(token)).expect(400);
    expect(early.body.error.details.missing).toEqual([1]);
    await put(1, png.subarray(0, 262144)).expect(200);
    await put(1, png.subarray(0, 262144)).expect(200); // idempotent retry
    expect((await request(http).get(`/uploads/${id}`).set(auth(token))).body.receivedParts).toEqual([1, 2]);

    const queues = app.get(QueueService);
    const before = queues.recorded.length;
    const done = await request(http).post(`/uploads/${id}/complete`).set(auth(token)).expect(201);
    expect(done.body).toMatchObject({ kind: "IMAGE", mimeType: "image/png", status: "PROCESSING", sizeBytes: png.length, name: "Ridge Dawn.PNG" });
    expect(queues.recorded.slice(before)).toEqual([{ queue: "forma-media", name: "process", data: { assetId: done.body.id } }]);

    const ws = await request(http).get(`/workspaces/${workspaceId}`).set(auth(token)).expect(200);
    expect(ws.body.storageUsedBytes).toBe(png.length);

    // signed download, byte-exact, with range support; tampering is rejected
    const dl = await request(http).get(`/media/${done.body.id}/download`).set(auth(token)).expect(200);
    const url = new URL(dl.body.url);
    const full = await request(http).get(url.pathname + url.search).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(Buffer.compare(full.body as Buffer, png)).toBe(0);
    expect(full.headers["content-disposition"]).toMatch(/Ridge Dawn.PNG/);
    const ranged = await request(http).get(url.pathname + url.search).set("Range", "bytes=0-7").expect(206);
    expect(ranged.headers["content-range"]).toBe(`bytes 0-7/${png.length}`);
    await request(http).get(url.pathname + url.search.replace(/sig=[^&]+/, "sig=AAAA")).expect(403);
    await request(http).get(url.pathname.replace(/[^/]+$/, "other.png") + url.search).expect(403);

    // metadata edits: rating, flag, tags; search by tag
    await request(http).patch(`/media/${done.body.id}`).set(auth(token)).send({ rating: 4, flag: "PICK", favorite: true, tags: ["Landscape", "dawn"] }).expect(200);
    const found = await request(http).get(`/workspaces/${workspaceId}/media?q=landscape`).set(auth(token)).expect(200);
    expect(found.body.items[0]).toMatchObject({ rating: 4, flag: "PICK", favorite: true, tags: expect.arrayContaining(["landscape", "dawn"]) });

    await request(http).delete(`/media/${done.body.id}`).set(auth(token)).expect(204);
    expect((await request(http).get(`/workspaces/${workspaceId}`).set(auth(token))).body.storageUsedBytes).toBe(0);
  });

  it("rejects files whose contents do not match a supported type", async () => {
    const { token, workspaceId } = await signUp(app);
    const fake = Buffer.from("<?php echo 'not an image'; ?>".repeat(10));
    const r = await upload(app, token, workspaceId, "photo.png", "image/png", fake, 256 * 1024);
    expect(r.complete!.status).toBe(415);
    const exe = await request(http).post(`/workspaces/${workspaceId}/uploads`).set(auth(token)).send({ fileName: "a.exe", mimeType: "application/x-msdownload", sizeBytes: 100 }).expect(415);
    expect(exe.body.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
    await request(http).post(`/workspaces/${workspaceId}/uploads`).set(auth(token)).send({ fileName: "huge.mov", mimeType: "video/quicktime", sizeBytes: 6 * 1024 ** 3 }).expect(402);
  });

  it("accepts .cube LUTs by validating their contents", async () => {
    const { token, workspaceId } = await signUp(app);
    const cube = Buffer.from(`TITLE "Warm"\nLUT_1D_SIZE 2\n0 0 0\n1 0.9 0.8\n`);
    const r = await upload(app, token, workspaceId, "warm.cube", "application/octet-stream", cube);
    expect(r.complete!.status).toBe(201);
    expect(r.complete!.body).toMatchObject({ kind: "LUT", status: "READY" });
  });
});

describe("exports and AI jobs", () => {
  it("queues renders only for non-empty timelines and supports cancel", async () => {
    const { token, workspaceId } = await signUp(app);
    const p = await request(http).post(`/workspaces/${workspaceId}/projects`).set(auth(token)).send({ name: "Cut", kind: "VIDEO" }).expect(201);
    const empty = await request(http).post(`/projects/${p.body.id}/exports`).set(auth(token)).send({ preset: "h264-1080p" }).expect(400);
    expect(empty.body.error.message).toMatch(/empty/);

    let tl = createTimeline();
    tl = addClip(tl, tl.tracks[0]!.id, createClip({ kind: "color", name: "Slate", start: 0, duration: 50, color: "#073F3B" }));
    const doc = { schema: 1, photos: {}, activePhotoId: null, timeline: tl };
    await request(http).post(`/projects/${p.body.id}/versions`).set(auth(token)).send({ baseVersion: 1, document: doc, client: "web" }).expect(201);
    const job = await request(http).post(`/projects/${p.body.id}/exports`).set(auth(token)).send({ preset: "h264-720p", fileName: "Cut v2" }).expect(201);
    expect(job.body).toMatchObject({ status: "QUEUED", preset: "h264-720p", outputUrl: null });
    const row = await prisma.exportJob.findUniqueOrThrow({ where: { id: job.body.id } });
    expect(row).toMatchObject({ fileName: "Cut v2.mp4", version: 2 });
    const cancelled = await request(http).post(`/exports/${job.body.id}/cancel`).set(auth(token)).expect(201);
    expect(cancelled.body.status).toBe("CANCELLED");
    await request(http).post(`/exports/${job.body.id}/cancel`).set(auth(token)).expect(409);
  });

  it("queues full-resolution photo exports only for photos", async () => {
    const { token, workspaceId } = await signUp(app);
    const p = await request(http).post(`/workspaces/${workspaceId}/projects`).set(auth(token)).send({ name: "Stills", kind: "PHOTO" }).expect(201);
    const png = await upload(app, token, workspaceId, "shot.png", "image/png", makePng(64, 48), 256 * 1024, { projectId: p.body.id });
    const lut = await upload(app, token, workspaceId, "look.cube", "application/octet-stream", Buffer.from("LUT_1D_SIZE 2\n0 0 0\n1 1 1\n"));
    const job = await request(http).post(`/projects/${p.body.id}/photo-exports`).set(auth(token)).send({ assetId: png.complete!.body.id, format: "png" }).expect(201);
    expect(job.body).toMatchObject({ preset: "photo-png", status: "QUEUED" });
    const row = await prisma.exportJob.findUniqueOrThrow({ where: { id: job.body.id } });
    expect(row).toMatchObject({ assetId: png.complete!.body.id, fileName: "shot-edit.png", params: { quality: 92, maxEdge: 0 } });
    await request(http).post(`/projects/${p.body.id}/photo-exports`).set(auth(token)).send({ assetId: lut.complete!.body.id }).expect(400);
    await request(http).post(`/projects/${p.body.id}/photo-exports`).set(auth(token)).send({ assetId: "nope" }).expect(404);
    const tif = await request(http).post(`/projects/${p.body.id}/photo-exports`).set(auth(token)).send({ assetId: png.complete!.body.id, format: "tiff" }).expect(201);
    expect((await prisma.exportJob.findUniqueOrThrow({ where: { id: tif.body.id } })).params).toMatchObject({ bitDepth: 16 });
    const bad = await request(http).post(`/projects/${p.body.id}/photo-exports`).set(auth(token)).send({ assetId: png.complete!.body.id, format: "jpeg", bitDepth: 16 }).expect(400);
    expect(bad.body.error.message).toMatch(/16-bit export is available for PNG and TIFF/);
  });

  it("reports unconfigured providers honestly and labels demo jobs", async () => {
    const { token, workspaceId } = await signUp(app);
    const providers = await request(http).get("/ai/providers").set(auth(token)).expect(200);
    const byId = Object.fromEntries(providers.body.map((p: { id: string }) => [p.id, p]));
    expect(byId.openai).toMatchObject({ available: false, demo: false });
    expect(byId.stability).toMatchObject({ available: false, demo: false });
    expect(byId.classical).toMatchObject({ available: true, demo: true });

    const png = makePng(64, 64);
    const up = await upload(app, token, workspaceId, "in.png", "image/png", png);
    const assetId = up.complete!.body.id;
    const notReady = await request(http).post(`/workspaces/${workspaceId}/ai/jobs`).set(auth(token)).send({ operation: "upscale", inputAssetId: assetId, allowDemo: true }).expect(409);
    expect(notReady.body.error.message).toMatch(/processing/);
    await prisma.mediaAsset.update({ where: { id: assetId }, data: { status: "READY" } });

    const unavailable = await request(http).post(`/workspaces/${workspaceId}/ai/jobs`).set(auth(token)).send({ operation: "remove-background", inputAssetId: assetId }).expect(503);
    expect(unavailable.body.error.code).toBe("PROVIDER_UNAVAILABLE");

    const demo = await request(http).post(`/workspaces/${workspaceId}/ai/jobs`).set(auth(token)).send({ operation: "upscale", inputAssetId: assetId, allowDemo: true, params: { factor: 2 } }).expect(201);
    expect(demo.body).toMatchObject({ provider: "classical", demo: true, status: "QUEUED" });
    const usage = await request(http).get(`/workspaces/${workspaceId}/ai/usage`).set(auth(token)).expect(200);
    expect(usage.body).toMatchObject({ used: 0, limit: 25 }); // demo jobs do not consume AI credits
  });
});

describe("review links", () => {
  it("exposes a read-only project view until revoked", async () => {
    const { token, workspaceId } = await signUp(app);
    const p = await request(http).post(`/workspaces/${workspaceId}/projects`).set(auth(token)).send({ name: "Client Review", kind: "PHOTO" }).expect(201);
    const link = await request(http).post(`/projects/${p.body.id}/review-links`).set(auth(token)).send({ expiresInDays: 3 }).expect(201);
    const pub = await request(http).get(`/review/${link.body.token}`).expect(200);
    expect(pub.body.project.name).toBe("Client Review");
    await request(http).delete(`/review-links/${link.body.id}`).set(auth(token)).expect(204);
    await request(http).get(`/review/${link.body.token}`).expect(404);
  });
});

describe("billing", () => {
  it("lists plans and refuses checkout until payments are configured", async () => {
    const plans = await request(http).get("/billing/plans").expect(200);
    expect(plans.body.map((p: { id: string }) => p.id)).toEqual(["FREE", "PRO", "STUDIO"]);
    const { token, workspaceId } = await signUp(app);
    const r = await request(http).post(`/workspaces/${workspaceId}/checkout`).set(auth(token)).expect(503);
    expect(r.body.error.code).toBe("PROVIDER_UNAVAILABLE");
  });
});
