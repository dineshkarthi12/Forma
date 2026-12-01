"use client";
import { ApiClientError, FormaClient } from "@forma/api-client";

/** Browser client: same-origin /api proxy, HttpOnly session cookie. */
export const api = new FormaClient({
  baseUrl: "/api",
  client: "web",
  onUnauthenticated: () => {
    if (typeof window !== "undefined" && window.location.pathname.startsWith("/app")) {
      window.location.href = `/signin?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    }
  },
});

export function errorMessage(e: unknown): string {
  if (e instanceof ApiClientError) return e.message;
  return (e as Error)?.message ?? "Something went wrong";
}

export const createRenderWorker = () => new Worker(new URL("../workers/render.worker.ts", import.meta.url), { type: "module" });
