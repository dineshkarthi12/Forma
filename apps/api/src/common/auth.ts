import {
  CanActivate, ExecutionContext, Injectable, SetMetadata, createParamDecorator, Inject,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { createHash, randomBytes } from "node:crypto";
import type { Request } from "express";
import { ApiError } from "./errors";
import { PrismaService } from "./prisma.service";

export const SESSION_COOKIE = "forma_session";
export const CLIENT_HEADER = "x-forma-client";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  sessionId: string;
}

export type AuthedRequest = Request & { user?: AuthUser };

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

const PUBLIC = "forma:public";
/** Marks a route as not requiring a session. */
export const Public = () => SetMetadata(PUBLIC, true);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const u = ctx.switchToHttp().getRequest<AuthedRequest>().user;
  if (!u) throw new ApiError("UNAUTHENTICATED", "Sign in required");
  return u;
});

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(Reflector) private reflector: Reflector, @Inject(PrismaService) private prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const header = req.headers.authorization;
    const bearer = header?.startsWith("Bearer ") ? header.slice(7).trim() : undefined;
    const cookie = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
    const token = bearer || cookie;
    if (token) {
      // Cookie-authenticated state changes must carry the client header. Browsers
      // cannot add custom headers cross-site without a CORS preflight, so this
      // blocks CSRF even beyond SameSite=Lax.
      if (!bearer && cookie && !SAFE_METHODS.has(req.method) && !req.headers[CLIENT_HEADER])
        throw new ApiError("FORBIDDEN", "Missing X-Forma-Client header");
      const session = await this.prisma.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
      if (session && !session.revokedAt && session.expiresAt > new Date()) {
        req.user = { id: session.user.id, email: session.user.email, name: session.user.name, sessionId: session.id };
        if (Date.now() - session.lastUsedAt.getTime() > 5 * 60_000)
          void this.prisma.session.update({ where: { id: session.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
      }
    }
    if (!req.user && !isPublic) throw new ApiError("UNAUTHENTICATED", "Sign in required");
    return true;
  }
}
