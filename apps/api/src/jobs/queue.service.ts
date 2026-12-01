import { Inject, Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import { Queue } from "bullmq";
import { CONFIG, type AppConfig } from "../config";

export const QUEUE_NAMES = { media: "forma-media", render: "forma-render", ai: "forma-ai" } as const;

export type MediaJob = { assetId: string };
export type RenderJob = { exportJobId: string };
export type AiJob = { aiJobId: string };

/**
 * Producer side of the BullMQ queues consumed by apps/media-worker and
 * apps/ai-worker. When queues are disabled (unit tests) jobs are recorded
 * in memory instead, so tests can assert what would have been enqueued.
 */
@Injectable()
export class QueueService implements OnModuleDestroy {
  private log = new Logger("Queues");
  private queues = new Map<string, Queue>();
  readonly recorded: Array<{ queue: string; name: string; data: unknown }> = [];

  constructor(@Inject(CONFIG) private config: AppConfig) {}

  private queue(name: string): Queue | null {
    if (this.config.QUEUES_ENABLED !== "true") return null;
    let q = this.queues.get(name);
    if (!q) {
      const url = new URL(this.config.REDIS_URL);
      q = new Queue(name, {
        connection: { host: url.hostname, port: Number(url.port || 6379), password: url.password || undefined },
        defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 5000 }, removeOnComplete: 1000, removeOnFail: 5000 },
      });
      this.queues.set(name, q);
    }
    return q;
  }

  private async add(queue: string, name: string, data: object, jobId: string) {
    this.recorded.push({ queue, name, data });
    const q = this.queue(queue);
    if (!q) return;
    await q.add(name, data, { jobId });
  }

  enqueueMedia(data: MediaJob) {
    return this.add(QUEUE_NAMES.media, "process", data, `media-${data.assetId}`);
  }
  enqueueRender(data: RenderJob) {
    return this.add(QUEUE_NAMES.render, "render", data, `render-${data.exportJobId}`);
  }
  enqueueAi(data: AiJob) {
    // unique per attempt so a retry is not de-duplicated against the failed job
    return this.add(QUEUE_NAMES.ai, "run", data, `ai-${data.aiJobId}-${Date.now()}`);
  }

  async cancelRender(exportJobId: string) {
    const q = this.queue(QUEUE_NAMES.render);
    const job = await q?.getJob(`render-${exportJobId}`);
    if (job && (await job.isWaiting())) await job.remove();
    else this.log.log(`render ${exportJobId} is running; the worker observes the CANCELLED status`);
  }

  async onModuleDestroy() {
    await Promise.all([...this.queues.values()].map((q) => q.close()));
  }
}
