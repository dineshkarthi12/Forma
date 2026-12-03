import { normalizePhotoEdit, type PhotoEdit } from "@forma/image-engine";
import { createTimeline, normalizeCaptions, validateTimeline, type Timeline } from "@forma/video-engine";

/**
 * The project document saved as a ProjectVersion. Small (edit parameters and
 * timeline structure only) — media bytes live in object storage.
 */
export interface PhotoEntry {
  assetId: string;
  edit: PhotoEdit;
  /** Client-side modification time, ms since epoch. */
  modifiedAt: number;
}

export interface ProjectDocument {
  schema: 1;
  photos: Record<string, PhotoEntry>;
  activePhotoId: string | null;
  timeline: Timeline | null;
  /** Desktop-only: local file references keyed by asset id. */
  localMedia?: Record<string, { path: string; sha256?: string; sizeBytes: number; syncState: "local-only" | "uploading" | "synced" | "missing" }>;
}

export function emptyDocument(kind: "PHOTO" | "VIDEO" | "COLOR" | "MOTION" | "MIXED" = "PHOTO"): ProjectDocument {
  return {
    schema: 1,
    photos: {},
    activePhotoId: null,
    timeline: kind === "VIDEO" || kind === "MOTION" || kind === "MIXED" ? createTimeline() : null,
  };
}

export class DocumentError extends Error {
  constructor(message: string, readonly problems: string[] = []) {
    super(message);
    this.name = "DocumentError";
  }
}

/**
 * Parses an untrusted document (network/disk). Photo edits are clamped;
 * timelines are structurally validated and rejected if inconsistent.
 */
export function parseDocument(raw: unknown): ProjectDocument {
  if (!raw || typeof raw !== "object") throw new DocumentError("Document must be an object");
  const r = raw as Record<string, unknown>;
  if (r.schema !== 1) throw new DocumentError(`Unsupported document schema ${String(r.schema)}`);
  const photos: Record<string, PhotoEntry> = {};
  const rp = (r.photos ?? {}) as Record<string, Partial<PhotoEntry>>;
  if (typeof rp !== "object") throw new DocumentError("photos must be an object");
  for (const [id, p] of Object.entries(rp)) {
    if (!p || typeof p.assetId !== "string") throw new DocumentError(`Photo entry ${id} is missing assetId`);
    photos[id] = { assetId: p.assetId, edit: normalizePhotoEdit((p.edit ?? {}) as Record<string, unknown>), modifiedAt: Number(p.modifiedAt) || 0 };
  }
  let timeline: Timeline | null = null;
  if (r.timeline) {
    timeline = r.timeline as Timeline;
    const problems = Array.isArray(timeline.tracks) ? validateTimeline(timeline) : ["timeline.tracks missing"];
    if (problems.length) throw new DocumentError("Timeline is invalid", problems);
    if ("captions" in timeline) timeline = { ...timeline, captions: normalizeCaptions(timeline.captions) };
  }
  const active = typeof r.activePhotoId === "string" && photos[r.activePhotoId] ? r.activePhotoId : null;
  const doc: ProjectDocument = { schema: 1, photos, activePhotoId: active, timeline };
  if (r.localMedia && typeof r.localMedia === "object") doc.localMedia = r.localMedia as ProjectDocument["localMedia"];
  return doc;
}

export function setPhotoEdit(doc: ProjectDocument, assetId: string, edit: PhotoEdit, now = Date.now()): ProjectDocument {
  return { ...doc, photos: { ...doc.photos, [assetId]: { assetId, edit, modifiedAt: now } } };
}
