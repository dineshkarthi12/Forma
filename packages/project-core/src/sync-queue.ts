/**
 * Offline-aware outbound queue used by mobile and desktop. Operations are
 * persisted (via an injected KV store) and replayed in order when online,
 * with exponential backoff. Permanent failures (4xx other than 408/429) are
 * parked for the user instead of retried forever.
 */
export interface QueueStore {
  load(): Promise<QueuedOp[]>;
  save(ops: QueuedOp[]): Promise<void>;
}

export interface QueuedOp {
  id: string;
  kind: string;
  payload: unknown;
  attempts: number;
  nextAttemptAt: number;
  state: "pending" | "failed";
  lastError?: string;
  createdAt: number;
}

export type Sender = (op: QueuedOp) => Promise<void>;

export class PermanentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentError";
  }
}

export interface SyncQueueOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
  maxAttempts?: number;
  now?: () => number;
}

export class SyncQueue {
  private ops: QueuedOp[] = [];
  private loaded = false;
  private running = false;
  private listeners = new Set<(ops: readonly QueuedOp[]) => void>();
  private readonly o: Required<SyncQueueOptions>;

  constructor(private store: QueueStore, private send: Sender, opts: SyncQueueOptions = {}) {
    this.o = { baseDelayMs: 1000, maxDelayMs: 5 * 60_000, maxAttempts: 12, now: () => Date.now(), ...opts };
  }

  async init(): Promise<void> {
    if (this.loaded) return;
    this.ops = await this.store.load();
    this.loaded = true;
    this.emit();
  }

  get pending(): readonly QueuedOp[] {
    return this.ops;
  }

  async enqueue(kind: string, payload: unknown, id = `${kind}-${this.o.now()}-${Math.random().toString(36).slice(2, 8)}`): Promise<void> {
    await this.init();
    this.ops.push({ id, kind, payload, attempts: 0, nextAttemptAt: 0, state: "pending", createdAt: this.o.now() });
    await this.persist();
  }

  /** Processes due operations in FIFO order; stops at the first transient failure to keep ordering. */
  async flush(): Promise<{ sent: number; remaining: number }> {
    await this.init();
    if (this.running) return { sent: 0, remaining: this.ops.length };
    this.running = true;
    let sent = 0;
    try {
      while (this.ops.length) {
        const op = this.ops.find((o) => o.state === "pending");
        if (!op || op.nextAttemptAt > this.o.now()) break;
        try {
          await this.send(op);
          this.ops = this.ops.filter((o) => o.id !== op.id);
          sent++;
          await this.persist();
        } catch (e) {
          op.attempts++;
          op.lastError = (e as Error).message;
          if (e instanceof PermanentError || op.attempts >= this.o.maxAttempts) op.state = "failed";
          else op.nextAttemptAt = this.o.now() + Math.min(this.o.maxDelayMs, this.o.baseDelayMs * 2 ** (op.attempts - 1));
          await this.persist();
          if (op.state === "pending") break;
        }
      }
    } finally {
      this.running = false;
    }
    return { sent, remaining: this.ops.length };
  }

  async retryFailed(): Promise<void> {
    for (const op of this.ops) if (op.state === "failed") Object.assign(op, { state: "pending", attempts: 0, nextAttemptAt: 0 });
    await this.persist();
  }

  async discard(id: string): Promise<void> {
    this.ops = this.ops.filter((o) => o.id !== id);
    await this.persist();
  }

  subscribe(fn: (ops: readonly QueuedOp[]) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private async persist() {
    await this.store.save(this.ops);
    this.emit();
  }
  private emit() {
    for (const l of this.listeners) l(this.ops);
  }
}

export const memoryStore = (): QueueStore => {
  let data: QueuedOp[] = [];
  return { load: async () => structuredClone(data), save: async (o) => void (data = structuredClone(o)) };
};
