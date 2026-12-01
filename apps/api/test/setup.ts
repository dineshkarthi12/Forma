import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { getPrisma } from "@forma/database";
import { beforeAll } from "vitest";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://forma:forma@localhost:5432/forma_test?schema=public";
process.env.FILE_SIGNING_SECRET = "test-signing-secret-0123456789abcdef";
process.env.STORAGE_DRIVER = "filesystem";
process.env.STORAGE_ROOT = mkdtempSync(join(tmpdir(), "forma-api-test-"));
process.env.FILES_PUBLIC_URL = "http://localhost/files";
process.env.QUEUES_ENABLED = "false";
process.env.RATE_LIMIT_PER_MIN = "100000";
process.env.AUTH_RATE_LIMIT_PER_MIN = "1000";
delete process.env.OPENAI_API_KEY;
delete process.env.STABILITY_API_KEY;

if (!/forma_test/.test(process.env.DATABASE_URL)) throw new Error("API tests must run against the forma_test database");

// Apply pending migrations (non-destructive), then empty the test database's tables.
execFileSync("npx", ["prisma", "migrate", "deploy"], {
  cwd: resolve(__dirname, "../../../packages/database"),
  env: process.env,
  stdio: "ignore",
});
beforeAll(async () => {
  const prisma = getPrisma();
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
});
