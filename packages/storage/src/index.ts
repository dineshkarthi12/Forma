export * from "./types";
export * from "./signing";
export * from "./filesystem";
export * from "./s3";

import { FileSystemStorage } from "./filesystem";
import { S3Storage } from "./s3";
import type { StorageAdapter } from "./types";

/** Builds the adapter from environment variables (see .env.example). */
export function storageFromEnv(env: NodeJS.ProcessEnv = process.env): StorageAdapter {
  if (env.STORAGE_DRIVER === "s3") {
    if (!env.S3_BUCKET) throw new Error("S3_BUCKET is required when STORAGE_DRIVER=s3");
    return new S3Storage({
      bucket: env.S3_BUCKET,
      region: env.S3_REGION ?? "us-east-1",
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    });
  }
  if (!env.FILE_SIGNING_SECRET || env.FILE_SIGNING_SECRET.length < 32)
    throw new Error("FILE_SIGNING_SECRET (≥32 chars) is required for filesystem storage");
  return new FileSystemStorage({
    root: env.STORAGE_ROOT ?? ".storage",
    publicBaseUrl: env.FILES_PUBLIC_URL ?? "http://localhost:4000/files",
    signingSecret: env.FILE_SIGNING_SECRET,
  });
}
