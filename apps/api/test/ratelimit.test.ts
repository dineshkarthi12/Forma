import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootApp } from "./helpers";

let app: INestApplication;
beforeAll(async () => {
  process.env.AUTH_RATE_LIMIT_PER_MIN = "10"; // production default
  app = await bootApp();
});
afterAll(async () => app.close());

describe("rate limiting", () => {
  it("throttles repeated sign-in attempts", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await request(app.getHttpServer()).post("/auth/signin").send({ email: "brute@forma.test", password: "guess-guess-1" });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });
});
