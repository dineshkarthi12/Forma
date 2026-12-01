import type { AiOperation } from "@forma/shared";
import { b64ToBytes, blobOf, checkResponse } from "../http";
import { AiProviderError, type AiContext, type AiInput, type AiOutput, type AiProvider, type ProviderStatus } from "../types";

/**
 * OpenAI adapter: Images API (generations / edits) and Audio transcriptions
 * (Whisper) for captions. Implemented against the public REST API docs;
 * requires OPENAI_API_KEY on the server.
 */
export class OpenAiProvider implements AiProvider {
  readonly id = "openai";
  readonly name = "OpenAI";
  readonly demo = false;
  readonly operations: readonly AiOperation[] = ["text-to-image", "image-to-image", "generative-fill", "caption-video"];

  constructor(private apiKey: string | undefined, private opts: { baseUrl?: string; imageModel?: string } = {}) {}

  status(): ProviderStatus {
    return this.apiKey ? { available: true } : { available: false, reason: "OPENAI_API_KEY is not configured on the server" };
  }

  private get base() {
    return this.opts.baseUrl ?? "https://api.openai.com/v1";
  }

  private async imageFrom(res: Response): Promise<AiOutput> {
    const json = (await res.json()) as { data?: Array<{ b64_json?: string }> };
    const b64 = json.data?.[0]?.b64_json;
    if (!b64) throw new AiProviderError("OpenAI returned no image", this.id, true);
    return { kind: "image", data: b64ToBytes(b64), mimeType: "image/png" };
  }

  async run(input: AiInput, ctx: AiContext = {}): Promise<AiOutput> {
    if (!this.apiKey) throw new AiProviderError("OpenAI is not configured", this.id, false);
    const f = ctx.fetch ?? fetch;
    const auth = { Authorization: `Bearer ${this.apiKey}` };
    const model = this.opts.imageModel ?? "gpt-image-1";
    ctx.onProgress?.(0.1);
    let out: AiOutput;
    switch (input.operation) {
      case "text-to-image": {
        if (!input.prompt) throw new AiProviderError("A prompt is required", this.id, false);
        const res = await checkResponse(
          this.id,
          await f(`${this.base}/images/generations`, {
            method: "POST",
            headers: { ...auth, "Content-Type": "application/json" },
            body: JSON.stringify({ model, prompt: input.prompt, size: String(input.params.size ?? "1024x1024"), n: 1 }),
            signal: ctx.signal,
          }),
        );
        out = await this.imageFrom(res);
        break;
      }
      case "image-to-image":
      case "generative-fill": {
        if (!input.image || !input.prompt) throw new AiProviderError("An image and a prompt are required", this.id, false);
        const form = new FormData();
        form.set("model", model);
        form.set("prompt", input.prompt);
        form.set("image", blobOf(input.image.data, input.image.mimeType), "image.png");
        if (input.mask) form.set("mask", blobOf(input.mask.data, input.mask.mimeType), "mask.png");
        const res = await checkResponse(this.id, await f(`${this.base}/images/edits`, { method: "POST", headers: auth, body: form, signal: ctx.signal }));
        out = await this.imageFrom(res);
        break;
      }
      case "caption-video": {
        if (!input.audio) throw new AiProviderError("Extracted audio is required for captions", this.id, false);
        const form = new FormData();
        form.set("model", "whisper-1");
        form.set("response_format", "srt");
        form.set("file", blobOf(input.audio.data, input.audio.mimeType), input.audio.fileName);
        if (typeof input.params.language === "string") form.set("language", input.params.language);
        const res = await checkResponse(
          this.id,
          await f(`${this.base}/audio/transcriptions`, { method: "POST", headers: auth, body: form, signal: ctx.signal }),
        );
        out = { kind: "text", text: await res.text(), format: "srt" };
        break;
      }
      default:
        throw new AiProviderError(`OpenAI adapter does not support ${input.operation}`, this.id, false);
    }
    ctx.onProgress?.(1);
    return out;
  }
}
