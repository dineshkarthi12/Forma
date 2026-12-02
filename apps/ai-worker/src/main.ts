import { registryFromEnv } from "@forma/ai-adapters";
import { contextFromEnv, redisPublisher } from "@forma/media-worker";
import Redis from "ioredis";
import { Queue, Worker } from "bullmq";
import { processAi } from "./process";

const url = new URL(process.env.REDIS_URL ?? "redis://127.0.0.1:6379");
const connection = { host: url.hostname, port: Number(url.port || 6379), password: url.password || undefined };
const ctx = contextFromEnv();
const registry = registryFromEnv(process.env);
const mediaQueue = new Queue("forma-media", { connection });
const publisher = new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379");
ctx.publish = redisPublisher(publisher);
ctx.enqueueMedia = async (assetId) => void (await mediaQueue.add("process", { assetId }, { jobId: `media-${assetId}` }));

const worker = new Worker("forma-ai", (job) => processAi(ctx, registry, job.data.aiJobId as string), { connection, concurrency: Number(process.env.WORKER_CONCURRENCY ?? 2) });
worker.on("failed", (job, err) => console.error(`[ai] ${job?.id} failed: ${err.message}`));
console.log("FORMA AI worker running. Providers:", registry.list().map((p) => `${p.id}=${p.available ? "available" : "unavailable"}`).join(", "));

const shutdown = async () => {
  await Promise.all([worker.close(), mediaQueue.close()]);
  await ctx.prisma.$disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
