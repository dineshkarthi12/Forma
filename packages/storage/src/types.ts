import type { Readable } from "node:stream";

export interface ObjectInfo {
  key: string;
  size: number;
  contentType?: string;
}

export interface GetResult extends ObjectInfo {
  body: Readable;
  /** Present for ranged reads. */
  range?: { start: number; end: number; total: number };
}

export interface PartInfo {
  partNumber: number;
  etag: string;
  size: number;
}

/**
 * Storage abstraction. Keys are server-generated (never user-controlled
 * paths). Implementations: filesystem (dev/single-node) and S3-compatible.
 */
export interface StorageAdapter {
  readonly kind: "filesystem" | "s3";
  put(key: string, body: Buffer | Readable, contentType?: string): Promise<ObjectInfo>;
  get(key: string, range?: { start: number; end?: number }): Promise<GetResult>;
  head(key: string): Promise<ObjectInfo | null>;
  delete(key: string): Promise<void>;
  /** Multipart upload. `token` is opaque and persisted by the caller (e.g. in UploadSession). */
  beginMultipart(key: string, contentType?: string): Promise<string>;
  putPart(key: string, token: string, partNumber: number, body: Buffer): Promise<PartInfo>;
  completeMultipart(key: string, token: string, parts: PartInfo[]): Promise<ObjectInfo>;
  abortMultipart(key: string, token: string): Promise<void>;
  /** Short-lived URL a client can GET without other credentials. */
  signedGetUrl(key: string, expiresInSec: number, opts?: { downloadName?: string }): Promise<string>;
}

export class StorageError extends Error {
  constructor(message: string, readonly code: "NOT_FOUND" | "INVALID_KEY" | "INVALID_PART" | "IO") {
    super(message);
    this.name = "StorageError";
  }
}

/** Keys: lowercase segments of [a-z0-9._-] separated by "/", no traversal. */
export function assertValidKey(key: string): void {
  if (!/^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)*$/i.test(key) || key.includes("..") || key.length > 512)
    throw new StorageError(`Invalid storage key: ${key}`, "INVALID_KEY");
}
