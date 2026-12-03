import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { loadConfig } from "./config";
import { RealtimeService } from "./realtime/realtime.service";

/** Builds the configured Nest application (used by main.ts and the e2e tests). */
export async function createApp(): Promise<NestExpressApplication> {
  const config = loadConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    logger: config.NODE_ENV === "test" ? ["error"] : ["log", "warn", "error"],
  });
  app.set("trust proxy", config.TRUST_PROXY);
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.enableCors({
    origin: config.CORS_ORIGINS.split(",").map((o) => o.trim()),
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization", "X-Forma-Client", "X-Request-Id"],
    exposedHeaders: ["Content-Range", "Content-Length"],
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });
  app.use(cookieParser());
  // Upload parts are raw bytes (≤ 64 MB part size + headroom); everything else is JSON.
  app.use(/^\/uploads\/[^/]+\/parts\/\d+$/, express.raw({ type: "application/octet-stream", limit: "70mb" }));
  app.use(express.json({ limit: "6mb" }));
  app.enableShutdownHooks();
  app.get(RealtimeService).attach(app.getHttpServer());
  return app;
}
