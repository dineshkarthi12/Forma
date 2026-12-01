import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { deflateSync } from "node:zlib";
import { createApp } from "../src/bootstrap";

export async function bootApp(): Promise<INestApplication> {
  const app = await createApp();
  await app.init();
  return app;
}

let n = 0;
/** Signs up a fresh user as a mobile client and returns its bearer token. */
export async function signUp(app: INestApplication, name = "Test User") {
  const email = `user${Date.now()}${n++}@forma.test`;
  const res = await request(app.getHttpServer())
    .post("/auth/signup")
    .set("X-Forma-Client", "mobile")
    .send({ name, email, password: "correct horse 42" })
    .expect(201);
  const token = res.body.token as string;
  const me = await request(app.getHttpServer()).get("/auth/me").set("Authorization", `Bearer ${token}`).expect(200);
  return { token, email, user: me.body.user, workspaceId: me.body.workspaces[0].id as string };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}`, "X-Forma-Client": "mobile" });

/** A real (valid) PNG of the requested dimensions with noisy pixels (≈ incompressible). */
export function makePng(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, k) => {
    let c = k;
    for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let seed = 12345;
  for (let i = 0; i < raw.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    raw[i] = i % (width * 3 + 1) === 0 ? 0 : seed >> 16;
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 0 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Uploads a buffer through the resumable multipart flow. */
export async function upload(app: INestApplication, token: string, wid: string, fileName: string, mimeType: string, data: Buffer, partSizeBytes = 256 * 1024, extra: object = {}) {
  const s = await request(app.getHttpServer()).post(`/workspaces/${wid}/uploads`).set(auth(token)).send({ fileName, mimeType, sizeBytes: data.length, partSizeBytes, ...extra });
  if (s.status !== 201) return { create: s };
  const { id, partCount } = s.body;
  for (let p = 1; p <= partCount; p++) {
    await request(app.getHttpServer())
      .put(`/uploads/${id}/parts/${p}`)
      .set(auth(token))
      .set("Content-Type", "application/octet-stream")
      .send(data.subarray((p - 1) * partSizeBytes, p * partSizeBytes))
      .expect(200);
  }
  const done = await request(app.getHttpServer()).post(`/uploads/${id}/complete`).set(auth(token));
  return { create: s, complete: done, sessionId: id as string };
}
