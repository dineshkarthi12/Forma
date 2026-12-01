import type { AiOperation } from "@forma/shared";
import { blobOf, checkResponse } from "../http";
import { AiProviderError, type AiContext, type AiInput, type AiOutput, type AiProvider, type ProviderStatus } from "../types";

const ENDPOINTS: Partial<Record<AiOperation, string>> = {
  "text-to-image": "/v2beta/stable-image/generate/core",
  "remove-background": "/v2beta/stable-image/edit/remove-background",
  "remove-object": "/v2beta/stable-image/edit/erase",
  "generative-fill": "/v2beta/stable-image/edit/inpaint",
  "generative-expand": "/v2beta/stable-image/edit/outpaint",
  upscale: "/v2beta/stable-image/upscale/fast",
};

/**
 * Stability AI "Stable Image" REST adapter (multipart form, binary image
 * response with `Accept: image/*`). Requires STABILITY_API_KEY.
 */
export class StabilityProvider implements AiProvider {
  readonly id = "stability";
  readonly name = "Stability AI";
  readonly demo = false;
  readonly operations = Object.keys(ENDPOINTS) as AiOperation[];

  constructor(private apiKey: string | undefined, private baseUrl = "https://api.stability.ai") {}

  status(): ProviderStatus {
    return this.apiKey ? { available: true } : { available: false, reason: "STABILITY_API_KEY is not configured on the server" };
  }

  async run(input: AiInput, ctx: AiContext = {}): Promise<AiOutput> {
    if (!this.apiKey) throw new AiProviderError("Stability AI is not configured", this.id, false);
    const path = ENDPOINTS[input.operation];
    if (!path) throw new AiProviderError(`Stability adapter does not support ${input.operation}`, this.id, false);
    const form = new FormData();
    form.set("output_format", "png");
    if (input.operation === "text-to-image") {
      if (!input.prompt) throw new AiProviderError("A prompt is required", this.id, false);
      form.set("prompt", input.prompt);
      if (typeof input.params.aspectRatio === "string") form.set("aspect_ratio", input.params.aspectRatio);
    } else {
      if (!input.image) throw new AiProviderError("An input image is required", this.id, false);
      if (input.operation === "generative-fill" && !input.prompt) throw new AiProviderError("A prompt is required", this.id, false);
      if (input.operation === "remove-object" && !input.mask) throw new AiProviderError("Paint a mask over the object to remove", this.id, false);
      form.set("image", blobOf(input.image.data, input.image.mimeType), "image");
      if (input.mask) form.set("mask", blobOf(input.mask.data, input.mask.mimeType), "mask");
      if (input.prompt) form.set("prompt", input.prompt);
      if (input.operation === "generative-expand") {
        for (const side of ["left", "right", "up", "down"] as const) {
          const v = Number(input.params[side] ?? 0);
          if (v > 0) form.set(side, String(Math.min(2000, Math.round(v))));
        }
      }
    }
    ctx.onProgress?.(0.1);
    const f = ctx.fetch ?? fetch;
    const res = await checkResponse(
      this.id,
      await f(`${this.baseUrl}${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, Accept: "image/*" },
        body: form,
        signal: ctx.signal,
      }),
    );
    const data = new Uint8Array(await res.arrayBuffer());
    if (data.length === 0) throw new AiProviderError("Stability AI returned an empty image", this.id, true);
    ctx.onProgress?.(1);
    return { kind: "image", data, mimeType: res.headers.get("content-type") ?? "image/png" };
  }
}
