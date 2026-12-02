import { Inject, Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import { REALTIME_CHANNEL, type RealtimeClientMessage, type RealtimeEvent, type RealtimeServerMessage } from "@forma/shared";
import { randomBytes } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import Redis from "ioredis";
import { WebSocketServer, type WebSocket } from "ws";
import { PrismaService } from "../common/prisma.service";
import { CONFIG, type AppConfig } from "../config";

interface Client {
  ws: WebSocket;
  userId: string;
  workspaces: Set<string>;
  alive: boolean;
}

const TICKET_TTL_SEC = 60;
const MAX_SUBSCRIPTIONS = 20;

/**
 * WebSocket fan-out of realtime events.
 *  - Clients exchange their normal session for a single-use 60 s ticket
 *    (POST /realtime/ticket) and connect to /realtime?ticket=…
 *  - Events from any API instance or worker arrive over Redis pub/sub and are
 *    delivered only to sockets whose user is a member of the workspace.
 */
@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private log = new Logger("Realtime");
  private wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  private clients = new Set<Client>();
  private pub: Redis;
  private sub: Redis;
  private heartbeat: NodeJS.Timeout;

  constructor(@Inject(CONFIG) private config: AppConfig, @Inject(PrismaService) private prisma: PrismaService) {
    this.pub = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2 });
    this.sub = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2 });
    this.pub.on("error", (e) => this.log.warn(`redis: ${e.message}`));
    this.sub.on("error", (e) => this.log.warn(`redis: ${e.message}`));
    void this.sub.subscribe(REALTIME_CHANNEL);
    this.sub.on("message", (_ch, raw) => {
      try {
        this.deliver(JSON.parse(raw) as RealtimeEvent);
      } catch {
        /* ignore malformed */
      }
    });
    // Drop dead connections (no pong within 30 s).
    this.heartbeat = setInterval(() => {
      for (const c of this.clients) {
        if (!c.alive) c.ws.terminate();
        else {
          c.alive = false;
          c.ws.ping();
        }
      }
    }, 30_000);
  }

  /** Publishes an event to every API instance (and thus every connected client). */
  async publish(event: RealtimeEvent): Promise<void> {
    await this.pub.publish(REALTIME_CHANNEL, JSON.stringify(event)).catch(() => undefined);
  }

  async issueTicket(userId: string): Promise<{ ticket: string; url: string; expiresInSec: number }> {
    const ticket = randomBytes(24).toString("base64url");
    await this.pub.set(`forma:rt-ticket:${ticket}`, userId, "EX", TICKET_TTL_SEC);
    return { ticket, url: this.config.REALTIME_PUBLIC_URL, expiresInSec: TICKET_TTL_SEC };
  }

  /** Hooks the HTTP server's upgrade event for /realtime. */
  attach(server: Server) {
    server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname !== "/realtime") return;
      // Browsers send Origin: reject pages from origins we don't serve (cross-site WebSocket hijacking).
      const origin = req.headers.origin;
      const allowed = this.config.CORS_ORIGINS.split(",").map((o) => o.trim());
      if (origin && !allowed.includes(origin)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
      void this.redeem(url.searchParams.get("ticket")).then((userId) => {
        if (!userId) {
          socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
          socket.destroy();
          return;
        }
        this.wss.handleUpgrade(req, socket, head, (ws) => this.onConnection(ws, userId));
      });
    });
  }

  private async redeem(ticket: string | null): Promise<string | null> {
    if (!ticket || ticket.length > 64) return null;
    // GETDEL makes tickets single-use, atomically.
    return (await this.pub.getdel(`forma:rt-ticket:${ticket}`).catch(() => null)) ?? null;
  }

  private send(ws: WebSocket, msg: RealtimeServerMessage) {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  }

  private onConnection(ws: WebSocket, userId: string) {
    const client: Client = { ws, userId, workspaces: new Set(), alive: true };
    this.clients.add(client);
    ws.on("pong", () => (client.alive = true));
    ws.on("close", () => this.clients.delete(client));
    ws.on("message", async (raw) => {
      let msg: RealtimeClientMessage;
      try {
        msg = JSON.parse(String(raw)) as RealtimeClientMessage;
      } catch {
        return this.send(ws, { type: "error", message: "Invalid message" });
      }
      if (msg.type === "ping") return this.send(ws, { type: "pong" });
      if (msg.type === "unsubscribe" && typeof msg.workspaceId === "string") {
        client.workspaces.delete(msg.workspaceId);
        return;
      }
      if (msg.type === "subscribe" && typeof msg.workspaceId === "string" && msg.workspaceId.length <= 64) {
        if (client.workspaces.size >= MAX_SUBSCRIPTIONS) return this.send(ws, { type: "error", message: "Too many subscriptions" });
        // Authorisation: only members receive a workspace's events.
        const member = await this.prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: msg.workspaceId, userId } } });
        if (!member) return this.send(ws, { type: "error", message: "Workspace not found" });
        client.workspaces.add(msg.workspaceId);
        return this.send(ws, { type: "subscribed", workspaceId: msg.workspaceId });
      }
      this.send(ws, { type: "error", message: "Unknown message" });
    });
    this.send(ws, { type: "ready", userId });
  }

  private deliver(event: RealtimeEvent) {
    for (const c of this.clients) {
      const target = event.type === "notification" ? c.userId === event.userId : c.workspaces.has(event.workspaceId);
      if (target) this.send(c.ws, { type: "event", event });
    }
  }

  /** Membership removal takes effect immediately for open sockets. */
  revokeWorkspace(userId: string, workspaceId: string) {
    for (const c of this.clients) if (c.userId === userId) c.workspaces.delete(workspaceId);
  }

  async onModuleDestroy() {
    clearInterval(this.heartbeat);
    for (const c of this.clients) c.ws.terminate();
    this.wss.close();
    this.pub.disconnect();
    this.sub.disconnect();
  }
}
