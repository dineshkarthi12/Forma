import { describe, expect, it } from "vitest";
import { AiProviderError, AiRegistry, OpenAiProvider, StabilityProvider, registryFromEnv, type AiProvider } from "./index";

function mockFetch(handler: (url: string, init: RequestInit) => Response) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return handler(url, init);
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("registry", () => {
  it("reports providers as unavailable without keys and refuses to run", () => {
    const r = registryFromEnv({});
    expect(r.list().every((p) => !p.available && p.reason)).toBe(true);
    expect(() => r.resolve("remove-background")).toThrow(/No AI provider/);
  });
  it("never falls back to a demo provider silently", () => {
    const demo: AiProvider = {
      id: "classical", name: "Classical", demo: true, operations: ["upscale"],
      status: () => ({ available: true }), run: async () => ({ kind: "text", text: "", format: "plain" }),
    };
    const r = new AiRegistry().register(new StabilityProvider(undefined)).register(demo);
    expect(() => r.resolve("upscale")).toThrow(/demo/);
    expect(r.resolve("upscale", undefined, true).id).toBe("classical");
    expect(new AiRegistry().register(new StabilityProvider("k")).register(demo).resolve("upscale").id).toBe("stability");
  });
  it("validates explicit provider choices", () => {
    const r = registryFromEnv({ OPENAI_API_KEY: "k" });
    expect(() => r.resolve("upscale", "openai")).toThrow(/does not support/);
    expect(() => r.resolve("upscale", "stability")).toThrow(/STABILITY_API_KEY/);
    expect(r.resolve("text-to-image", "openai").id).toBe("openai");
  });
});

describe("OpenAI adapter (request shape, mocked transport)", () => {
  it("generates images from b64 JSON", async () => {
    const png = Buffer.from([137, 80, 78, 71]);
    const { f, calls } = mockFetch(() => Response.json({ data: [{ b64_json: png.toString("base64") }] }));
    const out = await new OpenAiProvider("sk-test").run({ operation: "text-to-image", prompt: "a ridge at dawn", params: {} }, { fetch: f });
    expect(out).toEqual({ kind: "image", data: Uint8Array.from(png), mimeType: "image/png" });
    expect(calls[0]!.url).toBe("https://api.openai.com/v1/images/generations");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer sk-test");
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ model: "gpt-image-1", prompt: "a ridge at dawn" });
  });
  it("requests SRT captions from Whisper", async () => {
    const { f, calls } = mockFetch(() => new Response("1\n00:00:00,000 --> 00:00:01,000\nHello\n"));
    const out = await new OpenAiProvider("sk").run(
      { operation: "caption-video", audio: { data: new Uint8Array([1]), mimeType: "audio/mpeg", fileName: "a.mp3" }, params: {} },
      { fetch: f },
    );
    expect(out).toMatchObject({ kind: "text", format: "srt" });
    const form = calls[0]!.init.body as FormData;
    expect(form.get("model")).toBe("whisper-1");
    expect(form.get("response_format")).toBe("srt");
  });
  it("surfaces HTTP errors with retryability", async () => {
    const { f } = mockFetch(() => new Response("rate limited", { status: 429 }));
    const err = await new OpenAiProvider("sk").run({ operation: "text-to-image", prompt: "x", params: {} }, { fetch: f }).catch((e: unknown) => e as AiProviderError);
    expect(err).toBeInstanceOf(AiProviderError);
    expect((err as AiProviderError).retryable).toBe(true);
  });
});

describe("Stability adapter (request shape, mocked transport)", () => {
  it("posts multipart with Accept image/* and returns bytes", async () => {
    const { f, calls } = mockFetch(() => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } }));
    const out = await new StabilityProvider("key").run(
      { operation: "remove-background", image: { data: new Uint8Array([9]), mimeType: "image/jpeg" }, params: {} },
      { fetch: f },
    );
    expect(out).toEqual({ kind: "image", data: new Uint8Array([1, 2, 3]), mimeType: "image/png" });
    expect(calls[0]!.url).toBe("https://api.stability.ai/v2beta/stable-image/edit/remove-background");
    expect((calls[0]!.init.headers as Record<string, string>).Accept).toBe("image/*");
  });
  it("validates inputs before spending credits", async () => {
    const p = new StabilityProvider("key");
    await expect(p.run({ operation: "remove-object", image: { data: new Uint8Array([1]), mimeType: "image/png" }, params: {} })).rejects.toThrow(/mask/);
    await expect(p.run({ operation: "text-to-image", params: {} })).rejects.toThrow(/prompt/);
  });
});
