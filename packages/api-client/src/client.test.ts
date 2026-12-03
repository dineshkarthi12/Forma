import { describe, expect, it, vi } from "vitest";
import { ApiClientError, FormaClient, uploadFile, type UploadSource } from "./index";

function fakeFetch(handler: (method: string, url: string, init: RequestInit) => Response | Promise<Response>) {
  return vi.fn(async (url: string, init: RequestInit) => handler(init.method ?? "GET", url, init)) as unknown as typeof fetch;
}

describe("FormaClient", () => {
  it("sends the client header, bearer token and JSON body", async () => {
    const f = fakeFetch((m, url, init) => {
      expect(m).toBe("POST");
      expect(url).toBe("https://api.test/workspaces/w1/projects");
      const h = init.headers as Record<string, string>;
      expect(h["X-Forma-Client"]).toBe("mobile");
      expect(h.Authorization).toBe("Bearer tok");
      expect(JSON.parse(String(init.body))).toEqual({ name: "Ridge", kind: "VIDEO" });
      return Response.json({ id: "p1" }, { status: 201 });
    });
    const api = new FormaClient({ baseUrl: "https://api.test", client: "mobile", getToken: () => "tok", fetch: f });
    expect(await api.createProject("w1", { name: "Ridge", kind: "VIDEO" })).toEqual({ id: "p1" });
  });

  it("uses relative URLs and cookies for the web proxy", async () => {
    const f = fakeFetch((_m, url, init) => {
      expect(url).toBe("/api/workspaces/w/media?kind=IMAGE");
      expect(init.credentials).toBe("include");
      return Response.json({ items: [], nextCursor: null });
    });
    await new FormaClient({ baseUrl: "/api", client: "web", fetch: f }).media("w", { kind: "IMAGE", q: "" });
  });

  it("maps API errors and flags retryability", async () => {
    const onUnauth = vi.fn();
    const api = new FormaClient({
      baseUrl: "https://x", client: "desktop", onUnauthenticated: onUnauth,
      fetch: fakeFetch(() => Response.json({ error: { code: "UNAUTHENTICATED", message: "Sign in required" } }, { status: 401 })),
    });
    const e = (await api.me().catch((x) => x)) as ApiClientError;
    expect(e).toBeInstanceOf(ApiClientError);
    expect([e.code, e.status, e.retryable]).toEqual(["UNAUTHENTICATED", 401, false]);
    expect(onUnauth).toHaveBeenCalled();
    const net = new FormaClient({ baseUrl: "https://x", client: "web", fetch: (() => Promise.reject(new TypeError("fail"))) as unknown as typeof fetch });
    const ne = (await net.me().catch((x) => x)) as ApiClientError;
    expect([ne.code, ne.retryable]).toEqual(["NETWORK", true]);
  });

  it("reports a proxy 404 without an API error body as an unreachable server", async () => {
    const proxy = new FormaClient({ baseUrl: "/api", client: "web", fetch: fakeFetch(() => new Response("<html>Not Found</html>", { status: 404 })) });
    const e = (await proxy.signIn("a@b.co", "x").catch((x) => x)) as ApiClientError;
    expect([e.code, e.status, e.retryable]).toEqual(["NETWORK", 404, true]);
    expect(e.message).toMatch(/Can't reach the FORMA server \(404\)/);
    const down = new FormaClient({ baseUrl: "/api", client: "web", fetch: fakeFetch(() => new Response("Internal Server Error", { status: 500 })) });
    expect(((await down.me().catch((x) => x)) as ApiClientError).code).toBe("NETWORK");
    // A real API 404 keeps its own code and message.
    const real = new FormaClient({ baseUrl: "/api", client: "web", fetch: fakeFetch(() => Response.json({ error: { code: "NOT_FOUND", message: "Project not found" } }, { status: 404 })) });
    const r = (await real.project("p").catch((x) => x)) as ApiClientError;
    expect([r.code, r.message]).toEqual(["NOT_FOUND", "Project not found"]);
  });
});

describe("uploadFile", () => {
  const bytes = new Uint8Array(25).map((_, i) => i);
  const src: UploadSource = { name: "a.png", size: 25, type: "image/png", readPart: async (s, e) => new Blob([bytes.slice(s, e)]) };

  function server(opts: { failPartOnce?: number; received?: number[]; permanent?: boolean } = {}) {
    const parts = new Map<number, number>();
    let failed = false;
    const fetch = fakeFetch(async (m, url, init) => {
      if (m === "POST" && url.endsWith("/uploads")) return Response.json({ id: "u1", partSizeBytes: 10, partCount: 3, receivedParts: [], status: "OPEN", expiresAt: "" }, { status: 201 });
      if (m === "GET" && url.endsWith("/uploads/u1")) return Response.json({ id: "u1", partSizeBytes: 10, partCount: 3, receivedParts: opts.received ?? [], status: "OPEN", expiresAt: "" });
      const part = /parts\/(\d+)$/.exec(url);
      if (m === "PUT" && part) {
        const n = Number(part[1]);
        if (opts.failPartOnce === n && !failed) {
          failed = true;
          return opts.permanent ? Response.json({ error: { code: "VALIDATION_FAILED", message: "bad" } }, { status: 400 }) : new Response("boom", { status: 502 });
        }
        parts.set(n, (await (init.body as Blob).arrayBuffer()).byteLength);
        return Response.json({ partNumber: n, etag: "e" });
      }
      if (m === "POST" && url.endsWith("/complete")) return Response.json({ id: "asset1", status: "PROCESSING" }, { status: 201 });
      throw new Error(`unexpected ${m} ${url}`);
    });
    return { fetch, parts };
  }

  it("uploads every part with correct sizes and reports progress", async () => {
    const s = server();
    const api = new FormaClient({ baseUrl: "https://x", client: "web", fetch: s.fetch });
    const fractions: number[] = [];
    const asset = await uploadFile(api, src, { workspaceId: "w", onProgress: (p) => fractions.push(p.fraction) });
    expect(asset.id).toBe("asset1");
    expect([...s.parts.entries()].sort()).toEqual([[1, 10], [2, 10], [3, 5]]);
    expect(fractions.at(-1)).toBe(1);
  });

  it("retries transient part failures with backoff", async () => {
    const s = server({ failPartOnce: 2 });
    const sleep = vi.fn(async () => {});
    await uploadFile(new FormaClient({ baseUrl: "https://x", client: "web", fetch: s.fetch }), src, { workspaceId: "w", sleep });
    expect(sleep).toHaveBeenCalledWith(500);
    expect(s.parts.size).toBe(3);
  });

  it("does not retry permanent errors", async () => {
    const s = server({ failPartOnce: 1, permanent: true });
    await expect(uploadFile(new FormaClient({ baseUrl: "https://x", client: "web", fetch: s.fetch }), src, { workspaceId: "w", concurrency: 1 })).rejects.toMatchObject({ status: 400 });
  });

  it("resumes, sending only missing parts", async () => {
    const s = server({ received: [1, 3] });
    await uploadFile(new FormaClient({ baseUrl: "https://x", client: "web", fetch: s.fetch }), src, { workspaceId: "w", resumeSessionId: "u1" });
    expect([...s.parts.keys()]).toEqual([2]);
  });
});
