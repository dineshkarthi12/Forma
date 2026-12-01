import type { AiOperation } from "@forma/shared";

export interface AiInput {
  operation: AiOperation;
  prompt?: string;
  /** Primary input media (image bytes, or extracted audio for captions). */
  image?: { data: Uint8Array; mimeType: string; width?: number; height?: number };
  /** Mask: white = region to change (PNG). */
  mask?: { data: Uint8Array; mimeType: string };
  audio?: { data: Uint8Array; mimeType: string; fileName: string };
  params: Record<string, unknown>;
}

export type AiOutput =
  | { kind: "image"; data: Uint8Array; mimeType: string }
  | { kind: "video"; data: Uint8Array; mimeType: string }
  | { kind: "text"; text: string; format: "plain" | "srt" | "vtt" };

export interface AiContext {
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
  fetch?: typeof fetch;
}

export interface ProviderStatus {
  available: boolean;
  reason?: string;
}

export interface AiProvider {
  readonly id: string;
  readonly name: string;
  /**
   * True only for providers that do NOT use a generative model (classical
   * image processing). Results from such providers are always labelled
   * "Demo · not AI" in every client.
   */
  readonly demo: boolean;
  readonly operations: readonly AiOperation[];
  status(): ProviderStatus;
  run(input: AiInput, ctx?: AiContext): Promise<AiOutput>;
}

export class AiProviderError extends Error {
  constructor(message: string, readonly provider: string, readonly retryable: boolean, readonly status?: number) {
    super(message);
    this.name = "AiProviderError";
  }
}
