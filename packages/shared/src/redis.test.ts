import { describe, expect, it } from "vitest";
import { redisConnectionFromUrl } from "./redis";

describe("redisConnectionFromUrl", () => {
  it("parses a plain internal URL", () => {
    expect(redisConnectionFromUrl("redis://red-abc123:6379")).toEqual({ host: "red-abc123", port: 6379 });
  });
  it("keeps credentials, database and TLS", () => {
    expect(redisConnectionFromUrl("rediss://default:p%40ss@eu1.example.io:6380/2")).toEqual({
      host: "eu1.example.io", port: 6380, username: "default", password: "p@ss", db: 2, tls: {},
    });
  });
  it("defaults the port", () => {
    expect(redisConnectionFromUrl("redis://localhost").port).toBe(6379);
  });
});
