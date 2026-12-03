import { existsSync } from "node:fs";
import { join } from "node:path";

export interface MediaTools {
  ffmpeg: string;
  ffprobe: string;
  /** Where the binaries come from: an explicit override, the copy bundled in the installer, or PATH. */
  source: "env" | "bundled" | "path" | "missing";
}

/**
 * Resolves FFmpeg/ffprobe for local probing and rendering:
 * FFMPEG_PATH/FFPROBE_PATH → the build bundled with the installer
 * (resources/ffmpeg) → PATH. With FORMA_FFMPEG_STRICT=1 the PATH fallback is
 * disabled (used by the installer E2E to prove the bundled build is used).
 */
export function resolveMediaTools(opts: {
  env: Record<string, string | undefined>;
  resourcesPath: string;
  platform: NodeJS.Platform;
  exists?: (p: string) => boolean;
}): MediaTools {
  const exists = opts.exists ?? existsSync;
  const exe = (n: string) => (opts.platform === "win32" ? `${n}.exe` : n);
  if (opts.env.FFMPEG_PATH) return { ffmpeg: opts.env.FFMPEG_PATH, ffprobe: opts.env.FFPROBE_PATH || join(opts.env.FFMPEG_PATH, "..", exe("ffprobe")), source: "env" };
  const dir = join(opts.resourcesPath, "ffmpeg");
  const ff = join(dir, exe("ffmpeg")), fp = join(dir, exe("ffprobe"));
  if (exists(ff) && exists(fp)) return { ffmpeg: ff, ffprobe: fp, source: "bundled" };
  if (opts.env.FORMA_FFMPEG_STRICT === "1") return { ffmpeg: ff, ffprobe: fp, source: "missing" };
  return { ffmpeg: "ffmpeg", ffprobe: "ffprobe", source: "path" };
}
