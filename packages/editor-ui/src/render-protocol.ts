import type { PhotoEdit } from "@forma/image-engine";

export type RenderTarget = "preview" | "full";

export type ToWorker =
  | { type: "load"; width: number; height: number; buffer: ArrayBuffer; previewMaxEdge: number }
  /** Registers pixels for image layers (by asset id); kept for the worker's lifetime. */
  | { type: "image"; id: string; width: number; height: number; buffer: ArrayBuffer }
  | { type: "render"; id: number; edit: PhotoEdit; target: RenderTarget; skipDetail?: boolean; lutText?: string | null; /** Output scale relative to the target (fast live previews). */ scale?: number };

export type FromWorker =
  | { type: "loaded"; width: number; height: number; previewWidth: number; previewHeight: number }
  | { type: "rendered"; id: number; target: RenderTarget; width: number; height: number; buffer: ArrayBuffer; ms: number }
  | { type: "error"; id?: number; message: string };
