import type { MediaKind } from "./schemas";

/** Allow-listed MIME types per media kind. Applied after server-side signature sniffing. */
export const MIME_ALLOW_LIST: Record<string, MediaKind> = {
  "image/jpeg": "IMAGE",
  "image/png": "IMAGE",
  "image/webp": "IMAGE",
  "image/tiff": "IMAGE",
  "image/heic": "IMAGE",
  "image/heif": "IMAGE",
  "image/avif": "IMAGE",
  "image/x-canon-cr2": "RAW",
  "image/x-canon-cr3": "RAW",
  "image/x-nikon-nef": "RAW",
  "image/x-sony-arw": "RAW",
  "image/x-adobe-dng": "RAW",
  "image/x-fujifilm-raf": "RAW",
  "image/x-olympus-orf": "RAW",
  "image/x-panasonic-rw2": "RAW",
  "video/mp4": "VIDEO",
  "video/quicktime": "VIDEO",
  "video/x-matroska": "VIDEO",
  "video/webm": "VIDEO",
  "audio/mpeg": "AUDIO",
  "audio/wav": "AUDIO",
  "audio/x-wav": "AUDIO",
  "audio/vnd.wave": "AUDIO",
  "audio/aac": "AUDIO",
  "audio/mp4": "AUDIO",
  "audio/flac": "AUDIO",
  "audio/x-flac": "AUDIO",
  "audio/ogg": "AUDIO",
};

/** Formats without a reliable magic number, accepted by extension + content checks. */
export const EXTENSION_KINDS: Record<string, MediaKind> = {
  cube: "LUT",
};

export function mediaKindForMime(mime: string): MediaKind | null {
  return MIME_ALLOW_LIST[mime.toLowerCase()] ?? null;
}

export const MAX_UPLOAD_BYTES: Record<MediaKind, number> = {
  IMAGE: 300 * 1024 * 1024,
  RAW: 300 * 1024 * 1024,
  VIDEO: 50 * 1024 * 1024 * 1024,
  AUDIO: 2 * 1024 * 1024 * 1024,
  LUT: 64 * 1024 * 1024,
  OTHER: 0,
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

/** Formats seconds as HH:MM:SS:FF timecode at the given frame rate. */
export function formatTimecode(seconds: number, fps = 25): string {
  const totalFrames = Math.max(0, Math.round(seconds * fps));
  const f = totalFrames % Math.round(fps);
  const s = Math.floor(totalFrames / Math.round(fps));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}:${pad(f)}`;
}
