import type { PhotoEdit } from "@forma/image-engine";
import type { FromWorker, RenderTarget, ToWorker } from "../render-protocol";
import { createRenderHandler } from "../worker-runtime";

export interface Rendered {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  ms: number;
}

export type WorkerFactory = () => Worker;

/**
 * Main-thread side. Keeps at most one preview render in flight and only the
 * newest pending request queued, so slider drags never pile up work.
 * Without a worker factory (tests/SSR) it renders synchronously in-thread.
 */
export class RenderClient {
  private worker: Worker | null;
  private local: ((m: ToWorker) => void) | null = null;
  private seq = 0;
  private inflight = false;
  private pending: { edit: PhotoEdit; skipDetail: boolean; lutText: string | null; scale: number; resolve: (r: Rendered | null) => void } | null = null;
  private waiters = new Map<number, (r: Rendered | null, err?: string) => void>();
  private loadWaiter: ((info: { width: number; height: number; previewWidth: number; previewHeight: number }) => void) | null = null;
  private loadReject: ((e: Error) => void) | null = null;

  constructor(factory?: WorkerFactory) {
    this.worker = factory ? factory() : null;
    const onMsg = (m: FromWorker) => this.onMessage(m);
    if (this.worker) this.worker.onmessage = (e: MessageEvent<FromWorker>) => onMsg(e.data);
    else this.local = createRenderHandler((m) => queueMicrotask(() => onMsg(m)));
  }

  private send(m: ToWorker, transfer: Transferable[] = []) {
    if (this.worker) this.worker.postMessage(m, transfer);
    else this.local!(m);
  }

  private onMessage(m: FromWorker) {
    if (m.type === "loaded") this.loadWaiter?.(m);
    else if (m.type === "rendered") {
      const w = this.waiters.get(m.id);
      this.waiters.delete(m.id);
      w?.({ width: m.width, height: m.height, data: new Uint8ClampedArray(m.buffer), ms: m.ms });
    } else if (m.type === "error") {
      if (m.id === undefined) this.loadReject?.(new Error(m.message));
      const w = m.id !== undefined ? this.waiters.get(m.id) : undefined;
      if (m.id !== undefined) this.waiters.delete(m.id);
      w?.(null, m.message);
    }
  }

  load(img: { width: number; height: number; data: Uint8ClampedArray }, previewMaxEdge = 1600) {
    return new Promise<{ width: number; height: number; previewWidth: number; previewHeight: number }>((resolve, reject) => {
      this.loadWaiter = resolve;
      this.loadReject = reject;
      const copy = img.data.slice().buffer;
      this.send({ type: "load", width: img.width, height: img.height, buffer: copy, previewMaxEdge }, [copy]);
    });
  }

  private renderNow(edit: PhotoEdit, target: RenderTarget, skipDetail: boolean, lutText: string | null, scale = 1) {
    const id = ++this.seq;
    return new Promise<Rendered | null>((resolve, reject) => {
      this.waiters.set(id, (r, err) => (err ? reject(new Error(err)) : resolve(r)));
      this.send({ type: "render", id, edit, target, skipDetail, lutText, scale });
    });
  }

  /** Latest-wins preview render. Superseded requests resolve with null. */
  preview(edit: PhotoEdit, opts: { skipDetail?: boolean; lutText?: string | null; scale?: number } = {}): Promise<Rendered | null> {
    return new Promise((resolve) => {
      this.pending?.resolve(null);
      this.pending = { edit, skipDetail: !!opts.skipDetail, lutText: opts.lutText ?? null, scale: opts.scale ?? 1, resolve };
      void this.pump();
    });
  }

  private async pump() {
    if (this.inflight || !this.pending) return;
    const job = this.pending;
    this.pending = null;
    this.inflight = true;
    try {
      job.resolve(await this.renderNow(job.edit, "preview", job.skipDetail, job.lutText, job.scale));
    } catch {
      job.resolve(null);
    } finally {
      this.inflight = false;
      void this.pump();
    }
  }

  /** Full-resolution render for export. */
  full(edit: PhotoEdit, lutText: string | null = null): Promise<Rendered | null> {
    return this.renderNow(edit, "full", false, lutText);
  }

  /** Sends pixels for an image layer to the worker (copied, so the caller keeps its buffer). */
  setLayerImage(id: string, img: { width: number; height: number; data: Uint8ClampedArray }) {
    const copy = img.data.slice().buffer as ArrayBuffer;
    this.send({ type: "image", id, width: img.width, height: img.height, buffer: copy }, [copy]);
  }

  dispose() {
    this.worker?.terminate();
  }
}
