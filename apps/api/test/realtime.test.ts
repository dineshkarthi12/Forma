import type { INestApplication } from "@nestjs/common";
import { REALTIME_CHANNEL, type RealtimeServerMessage } from "@forma/shared";
import Redis from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { auth, bootApp, signUp } from "./helpers";

let app: INestApplication;
let port = 0;
const redis = new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379");

beforeAll(async () => {
  app = await bootApp();
  await app.listen(0);
  port = (app.getHttpServer().address() as { port: number }).port;
});
afterAll(async () => {
  redis.disconnect();
  await app.close();
});

/** Opens a socket and collects server messages. */
async function connect(token: string, origin = "http://localhost:3000") {
  const t = await request(app.getHttpServer()).post("/realtime/ticket").set(auth(token)).expect(200);
  expect(t.body.expiresInSec).toBe(60);
  const ws = new WebSocket(`ws://127.0.0.1:${port}/realtime?ticket=${t.body.ticket}`, { headers: { Origin: origin } });
  const messages: RealtimeServerMessage[] = [];
  ws.on("message", (d) => messages.push(JSON.parse(String(d))));
  await new Promise<void>((res, rej) => { ws.once("open", () => res()); ws.once("unexpected-response", (_r, resp) => rej(new Error(String(resp.statusCode)))); });
  const waitFor = async (pred: (m: RealtimeServerMessage) => boolean, ms = 3000) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      const m = messages.find(pred);
      if (m) return m;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`timed out; got ${JSON.stringify(messages)}`);
  };
  return { ws, messages, waitFor, ticket: t.body.ticket as string };
}

const send = (ws: WebSocket, m: object) => ws.send(JSON.stringify(m));

describe("realtime WebSocket", () => {
  it("authenticates with single-use tickets and rejects foreign origins", async () => {
    const u = await signUp(app);
    const c = await connect(u.token);
    await c.waitFor((m) => m.type === "ready");
    c.ws.close();
    const reuse = new WebSocket(`ws://127.0.0.1:${port}/realtime?ticket=${c.ticket}`);
    const status = await new Promise<number>((res) => reuse.once("unexpected-response", (_r, resp) => res(resp.statusCode!)));
    expect(status).toBe(401);
    await expect(connect(u.token, "https://evil.example")).rejects.toThrow("403");
    await request(app.getHttpServer()).post("/realtime/ticket").expect(401);
  });

  it("delivers workspace events only to members, live", async () => {
    const owner = await signUp(app, "Owner");
    const guest = await signUp(app, "Guest");
    const p = await request(app.getHttpServer()).post(`/workspaces/${owner.workspaceId}/projects`).set(auth(owner.token)).send({ name: "Live", kind: "PHOTO" }).expect(201);

    const o = await connect(owner.token);
    send(o.ws, { type: "subscribe", workspaceId: owner.workspaceId });
    await o.waitFor((m) => m.type === "subscribed");

    // A non-member cannot subscribe.
    const g = await connect(guest.token);
    send(g.ws, { type: "subscribe", workspaceId: owner.workspaceId });
    await g.waitFor((m) => m.type === "error" && m.message === "Workspace not found");

    // Invite + accept, then the guest subscribes and comments.
    const inv = await request(app.getHttpServer()).post(`/workspaces/${owner.workspaceId}/invites`).set(auth(owner.token)).send({ email: guest.email, role: "REVIEWER" }).expect(201);
    await request(app.getHttpServer()).post(`/invites/${inv.body.token}/accept`).set(auth(guest.token)).expect(201);
    send(g.ws, { type: "subscribe", workspaceId: owner.workspaceId });
    await g.waitFor((m) => m.type === "subscribed");
    await request(app.getHttpServer()).post(`/projects/${p.body.id}/comments`).set(auth(guest.token)).send({ body: "Looks great" }).expect(201);
    const ev = await o.waitFor((m) => m.type === "event" && m.event.type === "comment.created");
    expect(ev).toMatchObject({ event: { projectId: p.body.id, authorName: "Guest" } });
    await o.waitFor((m) => m.type === "event" && m.event.type === "notification" && m.event.title === "Guest commented on Live");

    // Saves reach collaborators.
    const doc = (await request(app.getHttpServer()).get(`/projects/${p.body.id}/versions/head`).set(auth(owner.token))).body.document;
    await request(app.getHttpServer()).post(`/projects/${p.body.id}/versions`).set(auth(owner.token)).send({ baseVersion: 1, document: doc, client: "desktop" }).expect(201);
    await g.waitFor((m) => m.type === "event" && m.event.type === "project.saved" && m.event.version === 2 && m.event.client === "desktop");

    // Worker-originated events (Redis pub/sub) are delivered by workspace.
    await redis.publish(REALTIME_CHANNEL, JSON.stringify({ type: "export.updated", workspaceId: owner.workspaceId, exportJobId: "e1", projectId: p.body.id, status: "RUNNING", progress: 0.5 }));
    await o.waitFor((m) => m.type === "event" && m.event.type === "export.updated" && m.event.progress === 0.5);
    await redis.publish(REALTIME_CHANNEL, JSON.stringify({ type: "export.updated", workspaceId: "someone-else", exportJobId: "x", projectId: "x", status: "RUNNING", progress: 0.9 }));
    await new Promise((r) => setTimeout(r, 300));
    expect(o.messages.some((m) => m.type === "event" && m.event.type === "export.updated" && m.event.progress === 0.9)).toBe(false);

    // Removing a member stops delivery immediately.
    await request(app.getHttpServer()).delete(`/workspaces/${owner.workspaceId}/members/${guest.user.id}`).set(auth(owner.token)).expect(204);
    const before = g.messages.length;
    await redis.publish(REALTIME_CHANNEL, JSON.stringify({ type: "media.updated", workspaceId: owner.workspaceId, assetId: "a", status: "READY", projectId: null }));
    await o.waitFor((m) => m.type === "event" && m.event.type === "media.updated");
    expect(g.messages.slice(before).some((m) => m.type === "event" && m.event.type === "media.updated")).toBe(false);
    o.ws.close();
    g.ws.close();
  });
});
