import { describe, expect, it, vi } from "vitest";
import { FormaClient, RealtimeClient } from "./index";

class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onclose: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(readonly url: string) { FakeSocket.all.push(this); }
  send(d: string) { this.sent.push(d); }
  close() { this.readyState = 3; this.onclose?.({}); }
  open() { this.readyState = 1; this.onopen?.({}); }
  emit(m: object) { this.onmessage?.({ data: JSON.stringify(m) }); }
}

describe("RealtimeClient", () => {
  it("connects with a ticket, dispatches events and re-subscribes after reconnect", async () => {
    vi.useFakeTimers();
    let tickets = 0;
    const api = new FormaClient({ baseUrl: "https://api.test", client: "web", fetch: (async () => Response.json({ ticket: `t${++tickets}`, url: "wss://api.test/realtime" })) as unknown as typeof fetch });
    const rt = new RealtimeClient(api, { WebSocket: FakeSocket as never });
    const got: string[] = [];
    rt.on("comment.created", (e) => got.push(`comment:${e.projectId}`));
    rt.on("*", (e) => got.push(`any:${e.type}`));
    rt.subscribe("w1");
    rt.start();
    await vi.waitFor(() => expect(FakeSocket.all.length).toBe(1));
    const s1 = FakeSocket.all[0]!;
    expect(s1.url).toBe("wss://api.test/realtime?ticket=t1");
    s1.open();
    expect(JSON.parse(s1.sent[0]!)).toEqual({ type: "subscribe", workspaceId: "w1" });
    s1.emit({ type: "event", event: { type: "comment.created", workspaceId: "w1", projectId: "p1", commentId: "c", authorName: "A" } });
    expect(got).toEqual(["comment:p1", "any:comment.created"]);

    s1.close(); // network drop → reconnect after 1 s with a fresh ticket
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(FakeSocket.all.length).toBe(2));
    const s2 = FakeSocket.all[1]!;
    expect(s2.url).toContain("ticket=t2");
    s2.open();
    expect(JSON.parse(s2.sent[0]!)).toEqual({ type: "subscribe", workspaceId: "w1" });
    rt.stop();
    expect(rt.status).toBe("closed");
    vi.useRealTimers();
  });
});
