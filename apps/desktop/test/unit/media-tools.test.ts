import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveMediaTools } from "../../src/main/media-tools";

describe("FFmpeg resolution", () => {
  const res = "/opt/FORMA/resources";
  const bundled = new Set([join(res, "ffmpeg", "ffmpeg"), join(res, "ffmpeg", "ffprobe"), join(res, "ffmpeg", "ffmpeg.exe"), join(res, "ffmpeg", "ffprobe.exe")]);
  const exists = (p: string) => bundled.has(p);
  it("prefers an explicit override, then the bundled build, then PATH", () => {
    expect(resolveMediaTools({ env: { FFMPEG_PATH: "/x/ffmpeg", FFPROBE_PATH: "/x/ffprobe" }, resourcesPath: res, platform: "linux", exists })).toEqual({ ffmpeg: "/x/ffmpeg", ffprobe: "/x/ffprobe", source: "env" });
    expect(resolveMediaTools({ env: {}, resourcesPath: res, platform: "linux", exists })).toEqual({ ffmpeg: join(res, "ffmpeg", "ffmpeg"), ffprobe: join(res, "ffmpeg", "ffprobe"), source: "bundled" });
    expect(resolveMediaTools({ env: {}, resourcesPath: res, platform: "win32", exists }).ffmpeg).toBe(join(res, "ffmpeg", "ffmpeg.exe"));
    expect(resolveMediaTools({ env: {}, resourcesPath: "/elsewhere", platform: "linux", exists })).toEqual({ ffmpeg: "ffmpeg", ffprobe: "ffprobe", source: "path" });
  });
  it("strict mode never falls back to PATH", () => {
    expect(resolveMediaTools({ env: { FORMA_FFMPEG_STRICT: "1" }, resourcesPath: "/elsewhere", platform: "linux", exists }).source).toBe("missing");
  });
});
