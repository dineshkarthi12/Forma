import type {
  AIJob, Comment, ExportJob, MediaAsset, MediaMetadata, MediaTag, Notification, Project, ProjectVersion, Tag, User, Workspace,
} from "@forma/database";
import type {
  AiJobDto, CommentDto, ExportJobDto, MediaAssetDto, MediaMetadataDto, NotificationDto, ProjectDto, ProjectVersionDto, Role, UserDto, WorkspaceDto,
} from "@forma/shared";
import type { StorageAdapter } from "@forma/storage";

export type Signer = (key: string | null | undefined, downloadName?: string) => Promise<string | null>;

export function makeSigner(storage: StorageAdapter, ttlSec: number): Signer {
  return async (key, downloadName) => (key ? storage.signedGetUrl(key, ttlSec, { downloadName }) : null);
}

export const userDto = (u: User): UserDto => ({ id: u.id, email: u.email, name: u.name, avatarUrl: null, createdAt: u.createdAt.toISOString() });

export const workspaceDto = (w: Workspace, role: Role, usedBytes: bigint | number): WorkspaceDto => ({
  id: w.id,
  name: w.name,
  slug: w.slug,
  role,
  plan: w.plan,
  storageUsedBytes: Number(usedBytes),
  storageLimitBytes: Number(w.storageLimitBytes),
  createdAt: w.createdAt.toISOString(),
});

export async function projectDto(p: Project, sign: Signer, coverKey?: string | null): Promise<ProjectDto> {
  return {
    id: p.id,
    workspaceId: p.workspaceId,
    name: p.name,
    description: p.description,
    kind: p.kind,
    status: p.status,
    coverUrl: await sign(coverKey),
    headVersion: p.headVersion,
    updatedAt: p.updatedAt.toISOString(),
    createdAt: p.createdAt.toISOString(),
  };
}

export const versionDto = (v: ProjectVersion & { author: User }, withDocument = false): ProjectVersionDto => ({
  id: v.id,
  number: v.number,
  baseVersion: v.baseVersion,
  message: v.message,
  client: v.client,
  authorName: v.author.name,
  createdAt: v.createdAt.toISOString(),
  ...(withDocument ? { document: v.document as Record<string, unknown> } : {}),
});

export type AssetWithRelations = MediaAsset & { metadata: MediaMetadata | null; tags: Array<MediaTag & { tag: Tag }> };

export async function assetDto(a: AssetWithRelations, sign: Signer): Promise<MediaAssetDto> {
  const [thumbnailUrl, previewUrl, proxyUrl] = await Promise.all([sign(a.thumbKey), sign(a.previewKey), sign(a.proxyKey)]);
  return {
    id: a.id,
    workspaceId: a.workspaceId,
    projectId: a.projectId,
    folderId: a.folderId,
    name: a.name,
    kind: a.kind,
    mimeType: a.mimeType,
    sizeBytes: Number(a.sizeBytes),
    status: a.status,
    rating: a.rating,
    flag: a.flag,
    favorite: a.favorite,
    tags: a.tags.map((t) => t.tag.name),
    metadata: (a.metadata?.data ?? {}) as MediaMetadataDto,
    thumbnailUrl,
    previewUrl,
    proxyUrl,
    createdAt: a.createdAt.toISOString(),
  };
}

export async function exportDto(j: ExportJob, sign: Signer): Promise<ExportJobDto> {
  return {
    id: j.id,
    projectId: j.projectId,
    preset: j.preset,
    status: j.status,
    progress: j.progress,
    error: j.error,
    fileName: j.fileName,
    assetId: j.assetId ?? null,
    outputUrl: j.status === "SUCCEEDED" ? await sign(j.outputKey, j.fileName) : null,
    createdAt: j.createdAt.toISOString(),
    finishedAt: j.finishedAt?.toISOString() ?? null,
  };
}

export async function aiJobDto(j: AIJob, sign: Signer, resultKey?: string | null): Promise<AiJobDto> {
  return {
    id: j.id,
    operation: j.operation as AiJobDto["operation"],
    provider: j.provider,
    demo: j.demo,
    status: j.status,
    progress: j.progress,
    prompt: j.prompt,
    error: j.error,
    resultAssetId: j.resultAssetId,
    resultUrl: await sign(resultKey),
    decision: j.decision,
    createdAt: j.createdAt.toISOString(),
  };
}

export const commentDto = (c: Comment & { author: User }): CommentDto => ({
  id: c.id,
  projectId: c.projectId,
  assetId: c.assetId,
  authorId: c.authorId,
  authorName: c.author.name,
  body: c.body,
  timecodeSec: c.timecodeSec,
  region: (c.region as CommentDto["region"]) ?? null,
  parentId: c.parentId,
  resolved: c.resolved,
  createdAt: c.createdAt.toISOString(),
});

export const notificationDto = (n: Notification): NotificationDto => ({
  id: n.id,
  type: n.type,
  title: n.title,
  body: n.body,
  link: n.link,
  read: n.readAt !== null,
  createdAt: n.createdAt.toISOString(),
});

/** Opaque cursor pagination on (createdAt desc, id). */
export function pageArgs(cursor: string | undefined, limit: number) {
  return { take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) };
}
export function toPage<T extends { id: string }>(rows: T[], limit: number) {
  const more = rows.length > limit;
  const items = more ? rows.slice(0, limit) : rows;
  return { items, nextCursor: more ? items[items.length - 1]!.id : null };
}
