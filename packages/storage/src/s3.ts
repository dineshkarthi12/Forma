import {
  AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand, DeleteObjectCommand,
  GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client, UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Readable } from "node:stream";
import { StorageError, assertValidKey, type GetResult, type ObjectInfo, type PartInfo, type StorageAdapter } from "./types";

export interface S3StorageOptions {
  bucket: string;
  region: string;
  endpoint?: string; // MinIO / R2 / other S3-compatible
  forcePathStyle?: boolean;
  accessKeyId?: string;
  secretAccessKey?: string;
}

/** S3-compatible object storage (AWS S3, MinIO, Cloudflare R2, …). */
export class S3Storage implements StorageAdapter {
  readonly kind = "s3" as const;
  private client: S3Client;

  constructor(private opts: S3StorageOptions, client?: S3Client) {
    this.client =
      client ??
      new S3Client({
        region: opts.region,
        endpoint: opts.endpoint,
        forcePathStyle: opts.forcePathStyle,
        credentials: opts.accessKeyId && opts.secretAccessKey ? { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey } : undefined,
      });
  }

  async put(key: string, body: Buffer | Readable, contentType?: string): Promise<ObjectInfo> {
    assertValidKey(key);
    await this.client.send(new PutObjectCommand({ Bucket: this.opts.bucket, Key: key, Body: body, ContentType: contentType }));
    const h = await this.head(key);
    return h ?? { key, size: Buffer.isBuffer(body) ? body.length : 0, contentType };
  }

  async head(key: string): Promise<ObjectInfo | null> {
    assertValidKey(key);
    try {
      const r = await this.client.send(new HeadObjectCommand({ Bucket: this.opts.bucket, Key: key }));
      return { key, size: Number(r.ContentLength ?? 0), contentType: r.ContentType };
    } catch (e) {
      if ((e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null;
      throw e;
    }
  }

  async get(key: string, range?: { start: number; end?: number }): Promise<GetResult> {
    assertValidKey(key);
    try {
      const r = await this.client.send(
        new GetObjectCommand({ Bucket: this.opts.bucket, Key: key, Range: range ? `bytes=${range.start}-${range.end ?? ""}` : undefined }),
      );
      const total = r.ContentRange ? Number(r.ContentRange.split("/")[1]) : Number(r.ContentLength ?? 0);
      return {
        key,
        size: total,
        contentType: r.ContentType,
        body: r.Body as Readable,
        range: range ? { start: range.start, end: range.start + Number(r.ContentLength ?? 0) - 1, total } : undefined,
      };
    } catch (e) {
      if ((e as { name?: string }).name === "NoSuchKey") throw new StorageError(`Object not found: ${key}`, "NOT_FOUND");
      throw e;
    }
  }

  async delete(key: string): Promise<void> {
    assertValidKey(key);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.opts.bucket, Key: key }));
  }

  async beginMultipart(key: string, contentType?: string): Promise<string> {
    assertValidKey(key);
    const r = await this.client.send(new CreateMultipartUploadCommand({ Bucket: this.opts.bucket, Key: key, ContentType: contentType }));
    if (!r.UploadId) throw new StorageError("S3 did not return an UploadId", "IO");
    return r.UploadId;
  }

  async putPart(key: string, token: string, partNumber: number, body: Buffer): Promise<PartInfo> {
    const r = await this.client.send(
      new UploadPartCommand({ Bucket: this.opts.bucket, Key: key, UploadId: token, PartNumber: partNumber, Body: body }),
    );
    return { partNumber, etag: r.ETag ?? "", size: body.length };
  }

  async completeMultipart(key: string, token: string, parts: PartInfo[]): Promise<ObjectInfo> {
    await this.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.opts.bucket,
        Key: key,
        UploadId: token,
        MultipartUpload: { Parts: [...parts].sort((a, b) => a.partNumber - b.partNumber).map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
      }),
    );
    return (await this.head(key)) ?? { key, size: parts.reduce((s, p) => s + p.size, 0) };
  }

  async abortMultipart(key: string, token: string): Promise<void> {
    await this.client.send(new AbortMultipartUploadCommand({ Bucket: this.opts.bucket, Key: key, UploadId: token }));
  }

  async signedGetUrl(key: string, expiresInSec: number, opts: { downloadName?: string } = {}): Promise<string> {
    assertValidKey(key);
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.opts.bucket,
        Key: key,
        ResponseContentDisposition: opts.downloadName ? `attachment; filename="${opts.downloadName.replace(/"/g, "")}"` : undefined,
      }),
      { expiresIn: expiresInSec },
    );
  }
}
