import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { encodePng16, encodeTiff16 } from "../src/encode16";

describe("16-bit encoders (verified by FFmpeg as an independent decoder)", () => {
  const w = 97, h = 13; // odd sizes on purpose
  const data = new Uint16Array(w * h * 4);
  for (let i = 0; i < data.length; i++) data[i] = (i * 2654435761) % 65536;
  const img = { width: w, height: h, data };
  const decode = (file: string) => {
    const raw = execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgb48le", "pipe:1"], { maxBuffer: 1 << 24 });
    return Array.from({ length: w * h * 3 }, (_, k) => raw.readUInt16LE(k * 2));
  };
  const expected = Array.from({ length: w * h * 3 }, (_, k) => data[Math.floor(k / 3) * 4 + (k % 3)]!);
  const dir = mkdtempSync(join(tmpdir(), "forma-enc16-"));

  it("PNG round-trips every 16-bit sample exactly", () => {
    const f = join(dir, "a.png");
    writeFileSync(f, encodePng16(img));
    expect(decode(f)).toEqual(expected);
  });
  it("TIFF round-trips every 16-bit sample exactly", () => {
    const f = join(dir, "a.tif");
    writeFileSync(f, encodeTiff16(img));
    expect(decode(f)).toEqual(expected);
  });
});
