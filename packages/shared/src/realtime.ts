/** Redis pub/sub channel that carries realtime events between API instances and workers. */
export const REALTIME_CHANNEL = "forma:events";

/**
 * Events pushed to clients. `workspaceId` scopes delivery to members who
 * subscribed to that workspace; `userId` targets one user's sockets only.
 */
export type RealtimeEvent =
  | { type: "media.updated"; workspaceId: string; assetId: string; status: string; projectId: string | null }
  | { type: "export.updated"; workspaceId: string; exportJobId: string; projectId: string; status: string; progress: number }
  | { type: "ai.updated"; workspaceId: string; jobId: string; status: string; progress: number }
  | { type: "comment.created"; workspaceId: string; projectId: string; commentId: string; authorName: string }
  | { type: "project.saved"; workspaceId: string; projectId: string; version: number; client: string; authorId: string }
  | { type: "notification"; userId: string; title: string };

export type RealtimeEventType = RealtimeEvent["type"];

/** Messages a client may send. */
export type RealtimeClientMessage = { type: "subscribe"; workspaceId: string } | { type: "unsubscribe"; workspaceId: string } | { type: "ping" };

/** Messages the server sends besides events. */
export type RealtimeServerMessage =
  | { type: "ready"; userId: string }
  | { type: "subscribed"; workspaceId: string }
  | { type: "error"; message: string }
  | { type: "pong" }
  | { type: "event"; event: RealtimeEvent };
