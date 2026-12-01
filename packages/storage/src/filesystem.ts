import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { signKey } from "./signing";
import { StorageError, assertValidKey, type GetResult, type ObjectInfo, type PartInfo, type StorageAdapter } from "./types";

export interface FileSystemStorageOptions {
  root: string;
  /** Public base URL of the API route that serves signed files, e.g. http://localhost:4000/files */
  publicBaseUrl: string;
  signingSecret: string;
}

/** Filesystem storage for development and single-node deployments. */
export class FileSystemStorage implements StorageAdapter {
  readonly kind = "filesystem" as const;
  private root: string;

  constructor(private opts: FileSystemStorageOptions) {
    this.root = resolve(opts.root);
  }

  private path(key: string): string {
    assertValidKey(key);
    const p = resolve(this.root, "objects", key);
    if (!p.startsWith(this.root + sep)) throw new StorageError("Key escapes storage root", "INVALID_KEY");
    return p;
  }

  private partsDir(token: string): string {
    if (!/^[a-z0-9-]{8,64}$/i.test(token)) throw new StorageError("Invalid multipart token", "INVALID_PART");
    return join(this.root, "multipart", token);
  }

  async put(key: string, body: Buffer | Readable, contentType?: string): Promise<ObjectInfo> {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    const tmp = `${p}.tmp-${process.pid}-${Date.now()}`;
    if (Buffer.isBuffer(body)) await writeFile(tmp, body);
    else await pipeline(body, createWriteStream(tmp));
    await rename(tmp, p); // atomic publish
    if (contentType) await writeFile(`${p}.meta`, JSON.stringify({ contentType }));
    return { key, size: (await stat(p)).size, contentType };
  }

  async head(key: string): Promise<ObjectInfo | null> {
    const p = this.path(key);
    try {
      const s = await stat(p);
      let contentType: string | undefined;
      try {
        contentType = JSON.parse(await (await import("node:fs/promises")).readFile(`${p}.meta`, "utf8")).contentType;
      } catch {
        /* no metadata */
      }
      return { key, size: s.size, contentType };
    } catch {
      return null;
    }
  }

  async get(key: string, range?: { start: number; end?: number }): Promise<GetResult> {
    const info = await this.head(key);
    if (!info) throw new StorageError(`Object not found: ${key}`, "NOT_FOUND");
    const p = this.path(key);
    if (range) {
      const end = Math.min(range.end ?? info.size - 1, info.size - 1);
      if (range.start < 0 || range.start > end) throw new StorageError("Invalid range", "IO");
      return { ...info, body: createReadStream(p, { start: range.start, end }), range: { start: range.start, end, total: info.size } };
    }
    return { ...info, body: createReadStream(p) };
  }

  async delete(key: string): Promise<void> {
    const p = this.path(key);
    await rm(p, { force: true });
    await rm(`${p}.meta`, { force: true });
  }

  async beginMultipart(): Promise<string> {
    const token = crypto.randomUUID();
    await mkdir(this.partsDir(token), { recursive: true });
    return token;
  }

  async putPart(_key: string, token: string, partNumber: number, body: Buffer): Promise<PartInfo> {
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) throw new StorageError("Invalid part number", "INVALID_PART");
    const dir = this.partsDir(token);
    const etag = createHash("md5").update(body).digest("hex");
    await writeFile(join(dir, String(partNumber).padStart(5, "0")), body);
    return { partNumber, etag, size: body.length };
  }

  async completeMultipart(key: string, token: string, parts: PartInfo[]): Promise<ObjectInfo> {
    const dir = this.partsDir(token);
    const present = new Set(await readdir(dir));
    const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);
    ordered.forEach((p, i) => {
      if (p.partNumber !== i + 1) throw new StorageError(`Missing part ${i + 1}`, "INVALID_PART");
      if (!present.has(String(p.partNumber).padStart(5, "0"))) throw new StorageError(`Part ${p.partNumber} not uploaded`, "INVALID_PART");
    });
    const target = this.path(key);
    await mkdir(dirname(target), { recursive: true });
    const tmp = `${target}.assemble-${token}`;
    const out = createWriteStream(tmp);
    for (const p of ordered) await pipeline(createReadStream(join(dir, String(p.partNumber).padStart(5, "0"))), out, { end: false });
    await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())));
    await rename(tmp, target);
    await rm(dir, { recursive: true, force: true });
    return { key, size: (await stat(target)).size };
  }

  async abortMultipart(_key: string, token: string): Promise<void> {
    await rm(this.partsDir(token), { recursive: true, force: true });
  }

  async signedGetUrl(key: string, expiresInSec: number, opts: { downloadName?: string } = {}): Promise<string> {
    assertValidKey(key);
    const exp = Math.floor(Date.now() / 1000) + expiresInSec;
    const sig = signKey(this.opts.signingSecret, key, exp, opts.downloadName ?? "");
    const u = new URL(`${this.opts.publicBaseUrl.replace(/\/$/, "")}/${key}`);
    u.searchParams.set("exp", String(exp));
    u.searchParams.set("sig", sig);
    if (opts.downloadName) u.searchParams.set("dl", opts.downloadName);
    return u.toString();
  }
}

export { Readable };
