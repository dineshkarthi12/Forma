import { Worker, Queue } from "bullmq";
import Redis from "ioredis";
import { contextFromEnv, processMedia, processPhotoExport, processRender, redisPublisher } from "./processors";

const url = new URL(process.env.REDIS_URL ?? "redis://127.0.0.1:6379");
const connection = { host: url.hostname, port: Number(url.port || 6379), password: url.password || undefined };
const concurrency = Number(process.env.WORKER_CONCURRENCY ?? 2);
const ctx = contextFromEnv();
const mediaQueue = new Queue("forma-media", { connection });
const publisher = new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379");
ctx.publish = redisPublisher(publisher);
ctx.enqueueMedia = async (assetId) => void (await mediaQueue.add("process", { assetId }, { jobId: `media-${assetId}` }));

const media = new Worker("forma-media", (job) => processMedia(ctx, job.data.assetId as string), { connection, concurrency });
// Renders are CPU-heavy: one at a time per worker process; scale out with more processes.
const render = new Worker(
  "forma-render",
  async (job) => {
    const id = job.data.exportJobId as string;
    const row = await ctx.prisma.exportJob.findUnique({ where: { id }, select: { preset: true } });
    return row?.preset.startsWith("photo-") ? processPhotoExport(ctx, id) : processRender(ctx, id);
  },
  { connection, concurrency: 1 },
);

for (const w of [media, render]) {
  w.on("completed", (job) => console.log(`[${w.name}] ${job.id} done`));
  w.on("failed", (job, err) => console.error(`[${w.name}] ${job?.id} failed: ${err.message}`));
}
console.log(`FORMA media worker running (media concurrency ${concurrency})`);

const shutdown = async () => {
  await Promise.all([media.close(), render.close(), mediaQueue.close()]);
  publisher.disconnect();
  await ctx.prisma.$disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
