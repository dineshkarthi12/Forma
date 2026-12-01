import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { afterAll, describe, expect, it } from "vitest";
import { FileSystemStorage, StorageError, verifySignedKey, assertValidKey } from "./index";

const root = mkdtempSync(join(tmpdir(), "forma-storage-"));
const secret = "x".repeat(40);
const fs = new FileSystemStorage({ root, publicBaseUrl: "http://api.test/files", signingSecret: secret });
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("keys", () => {
  it("rejects traversal and odd characters", () => {
    for (const bad of ["../etc/passwd", "a/../../b", "/abs", "a//b", "a b", ""]) expect(() => assertValidKey(bad)).toThrow(StorageError);
    expect(() => assertValidKey("ws_1/originals/abc.jpg")).not.toThrow();
  });
});

describe("filesystem storage", () => {
  it("puts, heads, ranges and deletes", async () => {
    await fs.put("w/a.txt", Buffer.from("hello world"), "text/plain");
    expect(await fs.head("w/a.txt")).toEqual({ key: "w/a.txt", size: 11, contentType: "text/plain" });
    const r = await fs.get("w/a.txt", { start: 6 });
    expect(await text(r.body)).toBe("world");
    expect(r.range).toEqual({ start: 6, end: 10, total: 11 });
    await fs.put("w/s.txt", Readable.from(["str", "eam"]));
    expect(await text((await fs.get("w/s.txt")).body)).toBe("stream");
    await fs.delete("w/a.txt");
    expect(await fs.head("w/a.txt")).toBeNull();
    await expect(fs.get("w/a.txt")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("assembles multipart uploads in order, tolerating retries", async () => {
    const token = await fs.beginMultipart();
    const p2 = await fs.putPart("w/big.bin", token, 2, Buffer.from("BBB"));
    const p1 = await fs.putPart("w/big.bin", token, 1, Buffer.from("xx"));
    const p1b = await fs.putPart("w/big.bin", token, 1, Buffer.from("AAA")); // retried part replaces
    const info = await fs.completeMultipart("w/big.bin", token, [p2, p1b]);
    expect(info.size).toBe(6);
    expect(await text((await fs.get("w/big.bin")).body)).toBe("AAABBB");
    expect(p1.etag).not.toBe(p1b.etag);
  });
  it("refuses to complete with missing parts", async () => {
    const token = await fs.beginMultipart();
    const p1 = await fs.putPart("w/x", token, 1, Buffer.from("a"));
    await expect(fs.completeMultipart("w/x", token, [p1, { partNumber: 3, etag: "", size: 1 }])).rejects.toThrow(/Missing part 2/);
  });
  it("issues signed URLs that verify and expire", async () => {
    const url = new URL(await fs.signedGetUrl("w/s.txt", 60, { downloadName: "s.txt" }));
    expect(url.pathname).toBe("/files/w/s.txt");
    const exp = Number(url.searchParams.get("exp"));
    const sig = url.searchParams.get("sig")!;
    expect(verifySignedKey(secret, "w/s.txt", exp, sig, "s.txt")).toBe(true);
    expect(verifySignedKey(secret, "w/other.txt", exp, sig, "s.txt")).toBe(false);
    expect(verifySignedKey(secret, "w/s.txt", exp, sig, "s.txt", (exp + 1) * 1000)).toBe(false);
    expect(verifySignedKey("y".repeat(40), "w/s.txt", exp, sig, "s.txt")).toBe(false);
  });
});
