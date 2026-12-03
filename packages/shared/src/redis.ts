/**
 * BullMQ/ioredis connection options from a Redis URL. Supports
 * `redis://[user:pass@]host:port[/db]` and TLS via `rediss://` (Upstash,
 * Render external URLs).
 */
export function redisConnectionFromUrl(redisUrl: string): {
  host: string; port: number; username?: string; password?: string; db?: number; tls?: Record<string, never>;
} {
  const url = new URL(redisUrl);
  const db = Number(url.pathname.replace(/^\//, ""));
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(Number.isInteger(db) && db > 0 ? { db } : {}),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };
}
