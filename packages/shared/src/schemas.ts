import { z } from "zod";
import { ROLES } from "./permissions";

export const id = z.string().min(1).max(64);

export const paginationQuery = z.object({
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type PaginationQuery = z.infer<typeof paginationQuery>;
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

// ── Auth ───────────────────────────────────────────────────────────────
export const email = z.string().trim().toLowerCase().email().max(254);
export const password = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(200)
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), "Include at least one letter and one number");

export const signUpInput = z.object({
  name: z.string().trim().min(1).max(80),
  email,
  password,
});
export type SignUpInput = z.infer<typeof signUpInput>;

export const signInInput = z.object({
  email,
  password: z.string().min(1).max(200),
  /** Clients identify themselves so sessions can be listed and revoked per device. */
  client: z.enum(["web", "mobile", "desktop"]).default("web"),
});
export type SignInInput = z.infer<typeof signInInput>;

export interface UserDto {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface SessionDto {
  user: UserDto;
  /** Returned to mobile/desktop only. Web receives an HttpOnly cookie instead. */
  token?: string;
  expiresAt: string;
}

// ── Workspaces ─────────────────────────────────────────────────────────
export const role = z.enum(ROLES);

export const createWorkspaceInput = z.object({
  name: z.string().trim().min(1).max(80),
});
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceInput>;

export interface WorkspaceDto {
  id: string;
  name: string;
  slug: string;
  role: z.infer<typeof role>;
  plan: "FREE" | "PRO" | "STUDIO";
  storageUsedBytes: number;
  storageLimitBytes: number;
  createdAt: string;
}

export const inviteMemberInput = z.object({
  email,
  role: role.exclude(["OWNER"]),
});
export type InviteMemberInput = z.infer<typeof inviteMemberInput>;

export const updateMemberInput = z.object({ role });

export interface MemberDto {
  userId: string;
  name: string;
  email: string;
  role: z.infer<typeof role>;
  joinedAt: string;
}

// ── Projects ───────────────────────────────────────────────────────────
export const PROJECT_KINDS = ["PHOTO", "VIDEO", "COLOR", "MOTION", "MIXED"] as const;
export const PROJECT_STATUSES = ["IN_PROGRESS", "IN_REVIEW", "APPROVED", "ON_HOLD", "COMPLETED", "ARCHIVED"] as const;

export const createProjectInput = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(PROJECT_KINDS),
  description: z.string().max(2000).optional(),
});
export type CreateProjectInput = z.infer<typeof createProjectInput>;

export const updateProjectInput = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(2000).nullable().optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  coverAssetId: id.nullable().optional(),
});
export type UpdateProjectInput = z.infer<typeof updateProjectInput>;

export const listProjectsQuery = paginationQuery.extend({
  q: z.string().max(120).optional(),
  kind: z.enum(PROJECT_KINDS).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
});

export interface ProjectDto {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  kind: (typeof PROJECT_KINDS)[number];
  status: (typeof PROJECT_STATUSES)[number];
  coverUrl: string | null;
  headVersion: number;
  updatedAt: string;
  createdAt: string;
}

export const saveVersionInput = z.object({
  /** The version the client edited. A stale value yields 409 VERSION_CONFLICT. */
  baseVersion: z.number().int().min(0),
  document: z.record(z.unknown()),
  message: z.string().max(200).optional(),
  client: z.enum(["web", "mobile", "desktop"]),
});
export type SaveVersionInput = z.infer<typeof saveVersionInput>;

export interface ProjectVersionDto {
  id: string;
  number: number;
  baseVersion: number;
  message: string | null;
  client: string;
  authorName: string;
  createdAt: string;
  document?: Record<string, unknown>;
}

// ── Media ──────────────────────────────────────────────────────────────
export const MEDIA_KINDS = ["IMAGE", "RAW", "VIDEO", "AUDIO", "LUT", "OTHER"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
export const MEDIA_STATUSES = ["UPLOADING", "PROCESSING", "READY", "FAILED"] as const;

export const createUploadInput = z.object({
  fileName: z.string().trim().min(1).max(255),
  sizeBytes: z.number().int().positive(),
  /** Declared by the client. Verified against file signature on completion. */
  mimeType: z.string().max(120),
  projectId: id.optional(),
  folderId: id.optional(),
  partSizeBytes: z.number().int().min(256 * 1024).max(64 * 1024 * 1024).default(8 * 1024 * 1024),
});
export type CreateUploadInput = z.infer<typeof createUploadInput>;

export interface UploadSessionDto {
  id: string;
  partSizeBytes: number;
  partCount: number;
  receivedParts: number[];
  status: "OPEN" | "COMPLETED" | "ABORTED";
  expiresAt: string;
}

export const listMediaQuery = paginationQuery.extend({
  q: z.string().max(120).optional(),
  kind: z.enum(MEDIA_KINDS).optional(),
  projectId: id.optional(),
  folderId: id.optional(),
  favorite: z.coerce.boolean().optional(),
});

export const updateMediaInput = z.object({
  name: z.string().trim().min(1).max(255).optional(),
  rating: z.number().int().min(0).max(5).optional(),
  flag: z.enum(["NONE", "PICK", "REJECT"]).optional(),
  favorite: z.boolean().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(50).optional(),
  folderId: id.nullable().optional(),
});
export type UpdateMediaInput = z.infer<typeof updateMediaInput>;

export interface MediaMetadataDto {
  width?: number;
  height?: number;
  durationSec?: number;
  frameRate?: number;
  videoCodec?: string;
  audioCodec?: string;
  audioChannels?: number;
  sampleRate?: number;
  camera?: string;
  lens?: string;
  iso?: number;
  aperture?: number;
  shutter?: string;
  focalLength?: number;
  capturedAt?: string;
  colorSpace?: string;
  bitDepth?: number;
}

export interface MediaAssetDto {
  id: string;
  workspaceId: string;
  projectId: string | null;
  folderId: string | null;
  name: string;
  kind: MediaKind;
  mimeType: string;
  sizeBytes: number;
  status: (typeof MEDIA_STATUSES)[number];
  rating: number;
  flag: "NONE" | "PICK" | "REJECT";
  favorite: boolean;
  tags: string[];
  metadata: MediaMetadataDto;
  thumbnailUrl: string | null;
  previewUrl: string | null;
  proxyUrl: string | null;
  createdAt: string;
}

// ── Jobs ───────────────────────────────────────────────────────────────
export const JOB_STATUSES = ["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "CANCELLED"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const createExportInput = z.object({
  projectId: id,
  preset: z.enum(["h264-1080p", "h264-720p", "h264-2160p", "prores-422-1080p", "audio-wav"]),
  fileName: z.string().trim().min(1).max(200).optional(),
});
export type CreateExportInput = z.infer<typeof createExportInput>;

/** Full-resolution render of a photo's saved edit (server-side, same engine as the editors). */
export const createPhotoExportInput = z
  .object({
    assetId: id,
    format: z.enum(["jpeg", "png", "webp", "tiff"]).default("jpeg"),
    quality: z.number().int().min(50).max(100).default(92),
    /** 16-bit is available for PNG and TIFF (TIFF is always 16-bit). */
    bitDepth: z.union([z.literal(8), z.literal(16)]).default(8),
    /** Optional long-edge limit in pixels (0 = original size). */
    maxEdge: z.number().int().min(0).max(20000).default(0),
  })
  .transform((v) => (v.format === "tiff" ? { ...v, bitDepth: 16 as const } : v))
  .refine((v) => v.bitDepth === 8 || v.format === "png" || v.format === "tiff", { message: "16-bit export is available for PNG and TIFF", path: ["bitDepth"] });
export type CreatePhotoExportInput = z.infer<typeof createPhotoExportInput>;

export interface ExportJobDto {
  id: string;
  projectId: string;
  preset: string;
  /** Output file name (e.g. "ridge-edit.jpg"). */
  fileName: string;
  /** Photo exports: the asset rendered. */
  assetId: string | null;
  status: JobStatus;
  progress: number;
  error: string | null;
  outputUrl: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export const AI_OPERATIONS = [
  "text-to-image",
  "image-to-image",
  "remove-background",
  "remove-object",
  "generative-fill",
  "generative-expand",
  "upscale",
  "denoise",
  "caption-video",
  "text-to-video",
  "image-to-video",
] as const;
export type AiOperation = (typeof AI_OPERATIONS)[number];

export const createAiJobInput = z.object({
  operation: z.enum(AI_OPERATIONS),
  provider: z.string().max(40).optional(),
  inputAssetId: id.optional(),
  prompt: z.string().max(2000).optional(),
  params: z.record(z.unknown()).default({}),
  projectId: id.optional(),
});
export type CreateAiJobInput = z.infer<typeof createAiJobInput>;

export interface AiProviderStatusDto {
  id: string;
  name: string;
  operations: AiOperation[];
  available: boolean;
  /** True for the built-in demo provider. Demo results must be labelled as such. */
  demo: boolean;
  reason?: string;
}

export interface AiJobDto {
  id: string;
  operation: AiOperation;
  provider: string;
  demo: boolean;
  status: JobStatus;
  progress: number;
  prompt: string | null;
  error: string | null;
  resultAssetId: string | null;
  resultUrl: string | null;
  decision: "PENDING" | "ACCEPTED" | "REJECTED";
  createdAt: string;
}

// ── Collaboration ──────────────────────────────────────────────────────
export const createCommentInput = z.object({
  body: z.string().trim().min(1).max(4000),
  assetId: id.optional(),
  /** Seconds into a video, for time-coded comments. */
  timecodeSec: z.number().min(0).optional(),
  /** Normalised (0–1) image annotation rectangle. */
  region: z
    .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0).max(1), h: z.number().min(0).max(1) })
    .optional(),
  parentId: id.optional(),
});
export type CreateCommentInput = z.infer<typeof createCommentInput>;

export interface CommentDto {
  id: string;
  projectId: string;
  assetId: string | null;
  authorName: string;
  authorId: string;
  body: string;
  timecodeSec: number | null;
  region: { x: number; y: number; w: number; h: number } | null;
  parentId: string | null;
  resolved: boolean;
  createdAt: string;
}

export const setApprovalInput = z.object({
  status: z.enum(["PENDING", "APPROVED", "CHANGES_REQUESTED"]),
  note: z.string().max(1000).optional(),
});

export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export interface ActivityDto {
  id: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string | null;
  createdAt: string;
}
