import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { hash, verify } from "@node-rs/argon2";
import { signInInput, signUpInput, type SessionDto } from "@forma/shared";
import type { Request, Response } from "express";
import { CLIENT_HEADER, CurrentUser, Public, SESSION_COOKIE, hashToken, newToken, type AuthUser } from "../../common/auth";
import { ApiError, notFound } from "../../common/errors";
import { PrismaService } from "../../common/prisma.service";
import { userDto, workspaceDto } from "../../common/serialize";
import { parse } from "../../common/zod";
import { CONFIG, type AppConfig } from "../../config";
import { WorkspacesService } from "../workspaces/workspaces.service";

/** Sign-in / sign-up attempts per IP per minute (resolved per request so tests can tune it). */
const authLimit = () => Number(process.env.AUTH_RATE_LIMIT_PER_MIN ?? 10);

// Argon2id parameters (OWASP 2024 minimum: m=19 MiB, t=2, p=1).
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
// Hash of a random password; verifying against it keeps timing uniform for unknown emails.
let dummyHash: Promise<string> | undefined;

@Controller("auth")
export class AuthController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(WorkspacesService) private workspaces: WorkspacesService,
    @Inject(CONFIG) private config: AppConfig,
  ) {}

  private clientOf(req: Request): "web" | "mobile" | "desktop" {
    const c = String(req.headers[CLIENT_HEADER] ?? "web");
    return c === "mobile" || c === "desktop" ? c : "web";
  }

  private async startSession(userId: string, client: "web" | "mobile" | "desktop", req: Request, res: Response): Promise<SessionDto> {
    const token = newToken();
    const expiresAt = new Date(Date.now() + this.config.SESSION_TTL_DAYS * 86400_000);
    await this.prisma.session.create({
      data: { userId, tokenHash: hashToken(token), client, userAgent: req.headers["user-agent"]?.slice(0, 300), ip: req.ip, expiresAt },
    });
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (client === "web") {
      res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: this.config.COOKIE_SECURE === "true",
        expires: expiresAt,
        path: "/",
      });
      return { user: userDto(user), expiresAt: expiresAt.toISOString() };
    }
    return { user: userDto(user), token, expiresAt: expiresAt.toISOString() };
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @Post("signup")
  async signUp(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const input = parse(signUpInput, body);
    const exists = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (exists) throw new ApiError("CONFLICT", "An account with this email already exists");
    const passwordHash = await hash(input.password, ARGON);
    const user = await this.prisma.user.create({ data: { email: input.email, name: input.name, passwordHash } });
    await this.workspaces.create(user.id, { name: `${input.name.split(" ")[0]}'s Studio` });
    return this.startSession(user.id, this.clientOf(req), req, res);
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @Post("signin")
  async signIn(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const input = parse(signInInput, { ...(body as object), client: this.clientOf(req) });
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    dummyHash ??= hash(newToken(), ARGON);
    const ok = await verify(user?.passwordHash ?? (await dummyHash), input.password);
    if (!user || !ok) throw new ApiError("UNAUTHENTICATED", "Email or password is incorrect");
    return this.startSession(user.id, input.client, req, res);
  }

  @HttpCode(204)
  @Post("signout")
  async signOut(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.prisma.session.update({ where: { id: user.sessionId }, data: { revokedAt: new Date() } });
    res.clearCookie(SESSION_COOKIE, { path: "/" });
  }

  @Get("me")
  async me(@CurrentUser() user: AuthUser) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    const memberships = await this.prisma.workspaceMember.findMany({
      where: { userId: user.id },
      include: { workspace: { include: { storageUsage: true } } },
      orderBy: { joinedAt: "asc" },
    });
    return {
      user: userDto(u),
      workspaces: memberships.map((m) => workspaceDto(m.workspace, m.role, m.workspace.storageUsage?.usedBytes ?? 0)),
    };
  }

  @Get("sessions")
  async sessions(@CurrentUser() user: AuthUser) {
    const rows = await this.prisma.session.findMany({
      where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: "desc" },
    });
    return rows.map((s) => ({
      id: s.id,
      client: s.client,
      userAgent: s.userAgent,
      lastUsedAt: s.lastUsedAt.toISOString(),
      current: s.id === user.sessionId,
    }));
  }

  @HttpCode(204)
  @Delete("sessions/:id")
  async revoke(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const r = await this.prisma.session.updateMany({ where: { id, userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (r.count === 0) throw notFound("Session");
  }
}
