import { Controller, Get, Inject } from "@nestjs/common";
import { Public } from "../../common/auth";
import { PrismaService } from "../../common/prisma.service";

@Controller("health")
export class HealthController {
  constructor(@Inject(PrismaService) private prisma: PrismaService) {}

  @Public()
  @Get()
  async health() {
    const started = Date.now();
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: "ok", db: "ok", dbLatencyMs: Date.now() - started, version: process.env.npm_package_version ?? "0.1.0" };
  }
}
