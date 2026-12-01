import { PrismaClient } from "@prisma/client";

export * from "@prisma/client";

let client: PrismaClient | undefined;

/** Process-wide Prisma client (one connection pool per process). */
export function getPrisma(): PrismaClient {
  client ??= new PrismaClient({ log: process.env.PRISMA_LOG === "1" ? ["query", "warn", "error"] : ["warn", "error"] });
  return client;
}
