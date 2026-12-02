import type { RealtimeEvent, RealtimeServerMessage } from "@forma/shared";
import type { FormaClient } from "./client";

type Handler = (e: RealtimeEvent) => void;
export type RealtimeStatus = "connecting" | "open" | "closed";

interface MinimalSocket {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}
type SocketCtor = new (url: string) => MinimalSocket;

/**
 * Realtime events over WebSocket for web, desktop and mobile.
 * Fetches a single-use ticket with the normal session, connects, re-subscribes
 * after reconnects, and backs off exponentially (1 s → 30 s) while offline.
 * Clients should still refresh on reconnect: events missed while offline are not replayed.
 */
export class RealtimeClient {
  private ws: MinimalSocket | null = null;
  private handlers = new Map<string, Set<Handler>>();
  private workspaces = new Set<string>();
  private attempt = 0;
  private stopped = true;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private statusListeners = new Set<(s: RealtimeStatus) => void>();
  status: RealtimeStatus = "closed";

  constructor(private api: FormaClient, private opts: { WebSocket?: SocketCtor; maxDelayMs?: number } = {}) {}

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    void this.connect();
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close();
    this.ws = null;
    this.setStatus("closed");
  }

  subscribe(workspaceId: string) {
    this.workspaces.add(workspaceId);
    this.sendJson({ type: "subscribe", workspaceId });
  }

  unsubscribe(workspaceId: string) {
    this.workspaces.delete(workspaceId);
    this.sendJson({ type: "unsubscribe", workspaceId });
  }

  /** Listen to one event type, or "*" for all. Returns an unsubscribe function. */
  on<T extends RealtimeEvent["type"] | "*">(type: T, fn: (e: T extends "*" ? RealtimeEvent : Extract<RealtimeEvent, { type: T }>) => void): () => void {
    const set = this.handlers.get(type) ?? new Set();
    set.add(fn as Handler);
    this.handlers.set(type, set);
    return () => set.delete(fn as Handler);
  }

  onStatus(fn: (s: RealtimeStatus) => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private setStatus(s: RealtimeStatus) {
    this.status = s;
    for (const l of this.statusListeners) l(s);
  }

  private sendJson(m: object) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
  }

  private async connect() {
    if (this.stopped) return;
    this.setStatus("connecting");
    try {
      const { ticket, url } = await this.api.request<{ ticket: string; url: string }>("POST", "/realtime/ticket");
      if (this.stopped) return;
      const Ctor = this.opts.WebSocket ?? (globalThis as unknown as { WebSocket: SocketCtor }).WebSocket;
      const ws = new Ctor(`${url}?ticket=${encodeURIComponent(ticket)}`);
      this.ws = ws;
      ws.onopen = () => {
        this.attempt = 0;
        this.setStatus("open");
        for (const w of this.workspaces) this.sendJson({ type: "subscribe", workspaceId: w });
      };
      ws.onmessage = (ev) => {
        let msg: RealtimeServerMessage;
        try {
          msg = JSON.parse(String(ev.data)) as RealtimeServerMessage;
        } catch {
          return;
        }
        if (msg.type !== "event") return;
        for (const key of [msg.event.type, "*"]) for (const h of this.handlers.get(key) ?? []) h(msg.event);
      };
      ws.onclose = () => this.retry();
      ws.onerror = () => undefined; // onclose follows
    } catch {
      this.retry();
    }
  }

  private retry() {
    this.ws = null;
    if (this.stopped) return;
    this.setStatus("closed");
    const delay = Math.min(this.opts.maxDelayMs ?? 30_000, 1000 * 2 ** this.attempt++);
    this.timer = setTimeout(() => void this.connect(), delay);
  }
}
