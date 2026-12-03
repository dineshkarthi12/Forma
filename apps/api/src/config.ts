import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  /** Comma-separated list of allowed browser origins. */
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  COOKIE_SECURE: z.enum(["true", "false"]).default("false"),
  STORAGE_DRIVER: z.enum(["filesystem", "s3"]).default("filesystem"),
  FILE_SIGNING_SECRET: z.string().min(32).optional(),
  FILES_PUBLIC_URL: z.string().url().default("http://localhost:4000/files"),
  SIGNED_URL_TTL_SEC: z.coerce.number().int().min(30).max(86400).default(3600),
  /** Disable BullMQ (tests that do not need queues). */
  QUEUES_ENABLED: z.enum(["true", "false"]).default("true"),
  /** Public WebSocket URL clients connect to with a ticket. */
  REALTIME_PUBLIC_URL: z.string().default("ws://localhost:4000/realtime"),
  /**
   * Reverse-proxy hops in front of the API whose X-Forwarded-For entries are
   * trusted for the client IP (rate limits). 1 = the host's load balancer;
   * 2 = a website proxy (Vercel /api rewrite) in front of that.
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
});

export type AppConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid API configuration — ${msg}`);
  }
  if (parsed.data.STORAGE_DRIVER === "filesystem" && !parsed.data.FILE_SIGNING_SECRET)
    throw new Error("FILE_SIGNING_SECRET (≥32 chars) is required with filesystem storage");
  return parsed.data;
}

export const CONFIG = Symbol("CONFIG");
