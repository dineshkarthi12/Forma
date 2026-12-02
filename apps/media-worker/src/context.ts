import { getPrisma, type PrismaClient } from "@forma/database";
import { REALTIME_CHANNEL, type RealtimeEvent } from "@forma/shared";
import { storageFromEnv, type StorageAdapter } from "@forma/storage";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";

export interface WorkerContext {
  prisma: PrismaClient;
  storage: StorageAdapter;
  ffmpeg: string;
  ffprobe: string;
  /** Enqueue follow-up media processing (e.g. for AI results). */
  enqueueMedia?: (assetId: string) => Promise<void>;
  /** Push a realtime event to connected clients (via Redis pub/sub). */
  publish?: (event: RealtimeEvent) => Promise<void>;
}

/** Realtime publisher over a Redis connection (any object with `publish`). */
export function redisPublisher(redis: { publish(channel: string, message: string): Promise<unknown> }) {
  return async (event: RealtimeEvent) => {
    await redis.publish(REALTIME_CHANNEL, JSON.stringify(event)).catch(() => undefined);
  };
}

export function contextFromEnv(): WorkerContext {
  return {
    prisma: getPrisma(),
    storage: storageFromEnv(process.env),
    ffmpeg: process.env.FFMPEG_PATH || "ffmpeg",
    ffprobe: process.env.FFPROBE_PATH || "ffprobe",
  };
}

/** Downloads an object to a local temp file (processing tools need seekable files). */
export async function downloadToTemp(storage: StorageAdapter, key: string, dir: string, name = "source"): Promise<string> {
  const path = join(dir, name.replace(/[^\w.-]/g, "_"));
  const obj = await storage.get(key);
  await pipeline(obj.body, createWriteStream(path));
  return path;
}

export async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "forma-worker-"));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function addUsage(prisma: PrismaClient, workspaceId: string, delta: number) {
  if (!delta) return;
  await prisma.storageUsage.upsert({
    where: { workspaceId },
    create: { workspaceId, usedBytes: BigInt(Math.max(0, delta)) },
    update: { usedBytes: { increment: BigInt(delta) } },
  });
}
