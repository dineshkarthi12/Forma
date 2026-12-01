import type { MediaAssetDto } from "@forma/shared";
import { ApiClientError, type FormaClient } from "./client";

export interface UploadSource {
  name: string;
  size: number;
  type: string;
  /** Returns bytes [start, end). Browser: Blob.slice; Node: fs read; Expo: FileSystem read. */
  readPart(start: number, end: number): Promise<BodyInit>;
}

export function blobSource(file: File | (Blob & { name: string })): UploadSource {
  return { name: file.name, size: file.size, type: file.type || "application/octet-stream", readPart: async (s, e) => file.slice(s, e) };
}

export interface UploadProgress {
  sentBytes: number;
  totalBytes: number;
  fraction: number;
  phase: "preparing" | "uploading" | "verifying" | "done";
}

export interface UploadOptions {
  workspaceId: string;
  projectId?: string;
  folderId?: string;
  partSizeBytes?: number;
  concurrency?: number;
  maxRetries?: number;
  /** Resume an interrupted upload session. */
  resumeSessionId?: string;
  onProgress?: (p: UploadProgress) => void;
  onSession?: (sessionId: string) => void;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Chunked, resumable upload: creates (or resumes) a session, sends missing
 * parts with bounded concurrency and per-part exponential backoff, then asks
 * the server to assemble and verify the file.
 */
export async function uploadFile(api: FormaClient, src: UploadSource, opts: UploadOptions): Promise<MediaAssetDto> {
  const sleep = opts.sleep ?? defaultSleep;
  const maxRetries = opts.maxRetries ?? 5;
  opts.onProgress?.({ sentBytes: 0, totalBytes: src.size, fraction: 0, phase: "preparing" });
  const session = opts.resumeSessionId
    ? await api.uploadStatus(opts.resumeSessionId)
    : await api.createUpload(opts.workspaceId, {
        fileName: src.name,
        sizeBytes: src.size,
        mimeType: src.type,
        projectId: opts.projectId,
        folderId: opts.folderId,
        partSizeBytes: opts.partSizeBytes ?? 8 * 1024 * 1024,
      });
  opts.onSession?.(session.id);
  const { partSizeBytes: ps, partCount } = session;
  const done = new Set(session.receivedParts);
  const partSize = (n: number) => (n < partCount ? ps : src.size - ps * (partCount - 1));
  let sent = [...done].reduce((s, n) => s + partSize(n), 0);
  const report = () => opts.onProgress?.({ sentBytes: sent, totalBytes: src.size, fraction: src.size ? sent / src.size : 1, phase: "uploading" });
  report();

  const queue = Array.from({ length: partCount }, (_, i) => i + 1).filter((n) => !done.has(n));
  const worker = async () => {
    for (let n = queue.shift(); n !== undefined; n = queue.shift()) {
      for (let attempt = 0; ; attempt++) {
        if (opts.signal?.aborted) throw new DOMException("Upload cancelled", "AbortError");
        try {
          const start = (n - 1) * ps;
          await api.uploadPart(session.id, n, await src.readPart(start, start + partSize(n)), opts.signal);
          sent += partSize(n);
          report();
          break;
        } catch (e) {
          const retryable = e instanceof ApiClientError ? e.retryable : (e as Error).name !== "AbortError";
          if (!retryable || attempt >= maxRetries) throw e;
          await sleep(Math.min(30_000, 500 * 2 ** attempt));
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency ?? 3, queue.length || 1)) }, worker));
  opts.onProgress?.({ sentBytes: src.size, totalBytes: src.size, fraction: 1, phase: "verifying" });
  const asset = await api.completeUpload(session.id);
  opts.onProgress?.({ sentBytes: src.size, totalBytes: src.size, fraction: 1, phase: "done" });
  return asset;
}
