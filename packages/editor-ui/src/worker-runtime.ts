import { parseCube, type Lut } from "@forma/color-engine";
import { downscale, renderPhoto, type RgbaImage } from "@forma/image-engine";
import type { FromWorker, ToWorker } from "./render-protocol";

/**
 * Worker-side render loop. Host apps create a worker file containing:
 *   import { installRenderWorker } from "@forma/editor-ui/worker-runtime";
 *   installRenderWorker(self as unknown as WorkerScope);
 */
export interface WorkerScope {
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
  postMessage(msg: FromWorker, transfer?: Transferable[]): void;
}

export function createRenderHandler(post: (m: FromWorker, t?: Transferable[]) => void) {
  let full: RgbaImage | null = null;
  let preview: RgbaImage | null = null;
  let lutKey: string | null = null;
  let lut: Lut | null = null;
  const images: Record<string, RgbaImage> = {};
  return (msg: ToWorker) => {
    try {
      if (msg.type === "image") {
        images[msg.id] = { width: msg.width, height: msg.height, data: new Uint8ClampedArray(msg.buffer) };
        return;
      }
      if (msg.type === "load") {
        full = { width: msg.width, height: msg.height, data: new Uint8ClampedArray(msg.buffer) };
        preview = downscale(full, msg.previewMaxEdge);
        post({ type: "loaded", width: full.width, height: full.height, previewWidth: preview.width, previewHeight: preview.height });
        return;
      }
      if (!full || !preview) throw new Error("No image loaded");
      if ((msg.lutText ?? null) !== lutKey) {
        lutKey = msg.lutText ?? null;
        lut = lutKey ? parseCube(lutKey) : null;
      }
      const t0 = performance.now();
      const src = msg.target === "full" ? full : preview;
      const scale = Math.min(1, Math.max(0.1, msg.scale ?? 1));
      const out = renderPhoto(src, msg.edit, { lut, skipDetail: msg.skipDetail, scale, detailScale: (src.width / full.width) * scale, layerImages: images });
      post({ type: "rendered", id: msg.id, target: msg.target, width: out.width, height: out.height, buffer: out.data.buffer as ArrayBuffer, ms: performance.now() - t0 }, [out.data.buffer as ArrayBuffer]);
    } catch (e) {
      post({ type: "error", id: msg.type === "render" ? msg.id : undefined, message: (e as Error).message });
    }
  };
}

export function installRenderWorker(scope: WorkerScope): void {
  const handle = createRenderHandler((m, t) => scope.postMessage(m, t));
  // Complex-script shaping (HarfBuzz/WebAssembly) loads once; messages wait for it, in order.
  const shaping = import("@forma/image-engine/shaping").then((m) => m.enableTextShaping()).catch(() => false);
  scope.onmessage = (e) => void shaping.then(() => handle(e.data));
}
