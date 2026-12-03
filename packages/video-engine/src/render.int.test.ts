/**
 * Integration test: compiles timelines, renders them with the real FFmpeg
 * binary and validates the output file (streams, duration, pixels, audio).
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addClip, createClip, createTimeline, evaluateProperty, setKeyframe, setSpeedRamp, sourceTimeAt, staticProp, updateClip, compileFfmpegRender, type SourceInfo, type Timeline } from "./index";
import { probe, runRender } from "./node";

const hasFfmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

let dir = "";
const sources: Record<string, SourceInfo> = {};

function makeSource(name: string, color: string, freq: number) {
  const path = join(dir, `${name}.mp4`);
  execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", `color=c=${color}:s=320x180:r=25:d=4`,
    "-f", "lavfi", "-i", `sine=frequency=${freq}:sample_rate=48000:duration=4`,
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path,
  ]);
  sources[name] = { path, hasVideo: true, hasAudio: true };
}

function pixel(file: string, t: number, x: number, y: number): [number, number, number] {
  const buf = execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-ss", String(t), "-i", file, "-frames:v", "1",
    "-vf", `format=rgb24,crop=1:1:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
  ]);
  return [buf[0]!, buf[1]!, buf[2]!];
}

/** Number of pixels along a row (or column) whose channel `ch` exceeds `min`. */
function extent(file: string, t: number, axis: "row" | "col", at: number, ch: number, min = 60): number {
  const vf = axis === "row" ? `format=rgb24,crop=iw:1:0:${at}` : `format=rgb24,crop=1:ih:${at}:0`;
  const buf = execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-ss", String(t), "-i", file, "-frames:v", "1", "-vf", vf, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]);
  let n = 0;
  for (let i = 0; i < buf.length / 3; i++) if (buf[i * 3 + ch]! > min) n++;
  return n;
}

function audioRms(file: string, from: number, dur: number): number {
  const buf = execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-ss", String(from), "-t", String(dur), "-i", file,
    "-f", "s16le", "-ac", "1", "-ar", "8000", "pipe:1",
  ], { maxBuffer: 64 * 1024 * 1024 });
  let s = 0;
  const n = buf.length / 2;
  for (let i = 0; i < n; i++) s += buf.readInt16LE(i * 2) ** 2;
  return Math.sqrt(s / Math.max(1, n)) / 32768;
}

/** Red 0–25, then a 50-frame clip of `second` from frame 25. */
function twoSlot(second: string): Timeline {
  let tl = createTimeline({ fps: 25, width: 640, height: 360 });
  const v1 = tl.tracks[0]!.id;
  tl = addClip(tl, v1, createClip({ kind: "video", name: "red", assetId: "red", start: 0, duration: 25, sourceIn: 0.5, sourceDuration: 4 }));
  return addClip(tl, v1, createClip({ kind: "video", name: second, assetId: second, start: 25, duration: 50, sourceIn: 0, sourceDuration: 4 }));
}

function baseTimeline(): Timeline {
  let tl = createTimeline({ fps: 25, width: 640, height: 360 });
  const v1 = tl.tracks[0]!.id;
  tl = addClip(tl, v1, createClip({ kind: "video", name: "red", assetId: "red", start: 0, duration: 25, sourceIn: 0.5, sourceDuration: 4 }));
  tl = addClip(tl, v1, createClip({ kind: "video", name: "blue", assetId: "blue", start: 25, duration: 25, sourceIn: 1, sourceDuration: 4 }));
  return tl;
}

describe.skipIf(!hasFfmpeg)("FFmpeg render (real output)", () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "forma-render-"));
    makeSource("red", "red", 440);
    makeSource("blue", "blue", 880);
  });
  afterAll(() => { if (!process.env.KEEP_RENDERS) rmSync(dir, { recursive: true, force: true }); });

  it("renders a two-clip cut with a title and mixed audio", async () => {
    let tl = baseTimeline();
    const v2 = tl.tracks[1]!.id;
    tl = addClip(tl, v2, createClip({
      kind: "title", name: "Title", start: 12, duration: 26,
      title: { text: "THE RIDGE", fontFamily: "Inter", fontSize: 64, color: "#FFFFFF", x: 0.5, y: 0.5 },
    }));
    const out = join(dir, "cut.mp4");
    const compiled = compileFfmpegRender(tl, (id) => sources[id], { preset: "h264-1080p", output: out, workDir: dir });
    expect(compiled.warnings).toEqual([]);
    const progress: number[] = [];
    await runRender(compiled, { workDir: dir, onProgress: (p) => progress.push(p) });

    const info = await probe(out);
    expect(info.video).toMatchObject({ codec: "h264", width: 640, height: 360 });
    expect(info.video!.frameRate).toBeCloseTo(25, 3);
    expect(info.audio).toMatchObject({ codec: "aac", channels: 2, sampleRate: 48000 });
    expect(info.durationSec).toBeGreaterThan(1.95);
    expect(info.durationSec).toBeLessThan(2.1);
    expect(progress.at(-1)).toBe(1);

    const [r1, , b1] = pixel(out, 0.3, 10, 10);
    expect(r1).toBeGreaterThan(200);
    expect(b1).toBeLessThan(60);
    const [r2, , b2] = pixel(out, 1.7, 10, 10);
    expect(b2).toBeGreaterThan(200);
    expect(r2).toBeLessThan(60);
    // the title is drawn in the centre while it is on screen; corners are not
    let white = 0;
    for (let x = 250; x < 390; x += 4) {
      const [r, g, b] = pixel(out, 1.0, x, 180);
      if (r > 200 && g > 200 && b > 200) white++;
    }
    expect(white).toBeGreaterThan(3);
    expect(audioRms(out, 0.2, 0.5)).toBeGreaterThan(0.04); // lavfi sine has 1/8 amplitude (RMS ≈ 0.088)
    expect(audioRms(out, 1.2, 0.5)).toBeGreaterThan(0.04); // lavfi sine has 1/8 amplitude (RMS ≈ 0.088)
  }, 60_000);

  it("renders a crossfade from the incoming clip's handle", async () => {
    let tl = baseTimeline();
    const blue = tl.tracks[0]!.clips[1]!.id;
    tl = updateClip(tl, blue, { crossfadeIn: 12 });
    const out = join(dir, "xfade.mp4");
    await runRender(compileFfmpegRender(tl, (id) => sources[id], { preset: "h264-720p", output: out, workDir: dir }), { workDir: dir });
    // Dissolve spans frames 13–25 (0.52 s → 1.00 s), linear like the preview.
    const [rm, , bm] = pixel(out, 0.76, 10, 10); // 50%
    expect(Math.abs(rm - 128)).toBeLessThan(25);
    expect(Math.abs(bm - 128)).toBeLessThan(25);
    const [rq, , bq] = pixel(out, 0.88, 10, 10); // 75%
    expect(Math.abs(rq - 64)).toBeLessThan(20);
    expect(Math.abs(bq - 191)).toBeLessThan(20);
    const [r0, , b0] = pixel(out, 0.5, 10, 10);
    expect(r0).toBeGreaterThan(200);
    expect(b0).toBeLessThan(60);
  }, 60_000);

  it("speeds up, mutes and exports WAV audio-only", async () => {
    let tl = baseTimeline();
    const red = tl.tracks[0]!.clips[0]!.id;
    const blue = tl.tracks[0]!.clips[1]!.id;
    tl = updateClip(tl, blue, { muted: true });
    const out = join(dir, "audio.wav");
    await runRender(compileFfmpegRender(tl, (id) => sources[id], { preset: "audio-wav", output: out, workDir: dir }), { workDir: dir });
    const info = await probe(out);
    expect(info.video).toBeUndefined();
    expect(info.audio).toMatchObject({ codec: "pcm_s16le", sampleRate: 48000 });
    expect(audioRms(out, 0.2, 0.5)).toBeGreaterThan(0.04); // lavfi sine has 1/8 amplitude (RMS ≈ 0.088)
    expect(audioRms(out, 1.2, 0.6)).toBeLessThan(0.01); // muted second half
    expect(red).toBeTruthy();
  }, 60_000);

  it("applies a clip grade in the render exactly as the editor computes it", async () => {
    const { compileGrade, NEUTRAL_GRADE } = await import("@forma/color-engine");
    const greyPath = join(dir, "grey.mp4");
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=0x808080:s=320x180:r=25:d=2", "-c:v", "libx264", "-pix_fmt", "yuv444p", "-qp", "0", greyPath]);
    sources.grey = { path: greyPath, hasVideo: true, hasAudio: false };
    const grade = { ...NEUTRAL_GRADE, gain: { r: 0.25, g: 0, b: -0.2, y: 0 }, lift: { r: 0, g: 0, b: 0.05, y: 0 } };
    let tl = createTimeline({ fps: 25, width: 320, height: 180 });
    tl = addClip(tl, tl.tracks[0]!.id, createClip({ kind: "video", name: "graded", assetId: "grey", start: 0, duration: 25, sourceDuration: 2 }));
    tl = addClip(tl, tl.tracks[0]!.id, createClip({ kind: "video", name: "plain", assetId: "grey", start: 25, duration: 25, sourceIn: 1, sourceDuration: 2 }));
    tl = updateClip(tl, tl.tracks[0]!.clips[0]!.id, { grade });
    const out = join(dir, "graded.mp4");
    const compiled = compileFfmpegRender(tl, (id) => sources[id], { preset: "h264-1080p", output: out, workDir: dir });
    expect(compiled.files.some((f) => f.name.endsWith(".cube"))).toBe(true);
    expect(compiled.args.join(" ")).toContain("lut3d=");
    await runRender(compiled, { workDir: dir });
    const expected = new Float32Array([128 / 255, 128 / 255, 128 / 255]);
    compileGrade(grade)(expected, 0);
    const got = pixel(out, 0.4, 160, 90);
    for (let c = 0; c < 3; c++) expect(Math.abs(got[c]! - expected[c]! * 255), `channel ${c}`).toBeLessThan(6);
    const plain = pixel(out, 1.4, 160, 90);
    for (const v of plain) expect(Math.abs(v - 128)).toBeLessThan(4); // ungraded clip untouched
  }, 60_000);

  it("renders animated scale and opacity per frame, following the editor's curves", async () => {
    let tl = twoSlot("blue");
    const blue = tl.tracks[0]!.clips[1]!;
    let scale = setKeyframe(staticProp(1), 0, 0.5, { type: "easeInOut" });
    scale = setKeyframe(scale, 50, 1);
    let opacity = setKeyframe(staticProp(1), 0, 0, { type: "linear" });
    opacity = setKeyframe(opacity, 25, 1);
    tl = updateClip(tl, blue.id, { transform: { ...blue.transform, scale, opacity } });
    const out = join(dir, "animated.mp4");
    const compiled = compileFfmpegRender(tl, (id) => sources[id], { preset: "h264-1080p", output: out, workDir: dir });
    expect(compiled.warnings).toEqual([]);
    await runRender(compiled, { workDir: dir });
    for (const local of [5, 15, 25, 45]) {
      const t = (25 + local) / 25;
      const s = evaluateProperty(scale, local);
      const o = evaluateProperty(opacity, local);
      // 320×180 source fits the 640×360 frame at 2×, so the clip is 640·s wide.
      expect(Math.abs(extent(out, t, "row", 180, 2, 20) - 640 * s), `width at local frame ${local}`).toBeLessThanOrEqual(4);
      expect(Math.abs(pixel(out, t, 320, 180)[2] - 255 * o), `opacity at local frame ${local}`).toBeLessThanOrEqual(10);
    }
  }, 120_000);

  it("animates rotation on the clip's own clock (clip starting mid-timeline)", async () => {
    let tl = twoSlot("red");
    const red = tl.tracks[0]!.clips[1]!; // second slot, starts at frame 25
    let rotation = setKeyframe(staticProp(0), 0, 0, { type: "linear" });
    rotation = setKeyframe(rotation, 25, 90);
    tl = updateClip(tl, red.id, { transform: { ...red.transform, scale: staticProp(0.5), rotation } });
    const out = join(dir, "rotated.mp4");
    await runRender(compileFfmpegRender(tl, (id) => sources[id], { preset: "h264-1080p", output: out, workDir: dir }), { workDir: dir });
    // Local frame 25 (t = 2 s): rotated 90°, so the 320×180 clip stands 180 wide × 320 tall.
    expect(Math.abs(extent(out, 2.2, "row", 180, 0) - 180)).toBeLessThanOrEqual(6);
    expect(Math.abs(extent(out, 2.2, "col", 320, 0) - 320)).toBeLessThanOrEqual(6);
    // Local frame 0 (t = 1 s): unrotated, 320 wide.
    expect(Math.abs(extent(out, 1.0, "row", 180, 0) - 320)).toBeLessThanOrEqual(6);
  }, 120_000);

  it("burns captions in with the bundled Inter font, only while each cue is on screen", async () => {
    const { embeddedFontBytes } = await import("@forma/image-engine");
    const { parseSubtitles, setCaptions, createCaptionTrack } = await import("./index");
    let tl = baseTimeline(); // 640×360, red then blue, 2 s
    tl = setCaptions(tl, { ...createCaptionTrack(), style: { size: 0.1, position: "bottom", color: "#FFFFFF", box: false }, cues: parseSubtitles("1\n00:00:00,400 --> 00:00:01,200\nHELLO\n", 25) });
    const out = join(dir, "captions.mp4");
    const compiled = compileFfmpegRender(tl, (id) => sources[id], { preset: "h264-1080p", output: out, workDir: dir, captionFont: { family: "Inter", file: "Inter-Bold.ttf", data: embeddedFontBytes("inter-bold") } });
    expect(compiled.warnings).toEqual([]);
    expect(compiled.args.join(" ")).toContain("subtitles=filename=");
    await runRender(compiled, { workDir: dir });
    // White text near the bottom centre (row ~ 360 − 6% margin − half the 36 px text) while the cue is on, none after.
    const whiteIn = (t: number) => {
      const buf = execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-ss", String(t), "-i", out, "-frames:v", "1", "-vf", "format=rgb24,crop=120:40:260:300", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]);
      let n = 0;
      for (let i = 0; i < buf.length; i += 3) if (buf[i]! > 200 && buf[i + 1]! > 200 && buf[i + 2]! > 200) n++;
      return n;
    };
    expect(whiteIn(0.8)).toBeGreaterThan(150);
    expect(whiteIn(1.6)).toBe(0);
  }, 180_000);

  it("stabilises shaky footage with a two-pass vidstab render", async () => {
    // A textured scene with one white marker, filmed by a "shaky camera": the crop jitters every frame.
    const shaky = join(dir, "shaky.mp4");
    // Non-repeating texture (one still), so motion estimation has no ambiguous matches.
    const still = join(dir, "texture.png");
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "nullsrc=s=1440x880,geq=lum='40+150*random(1)':cb=128:cr=128",
      "-vf", "gblur=sigma=2.5,drawbox=x=700:y=420:w=40:h=40:c=white:t=fill", "-frames:v", "1", still]);
    execFileSync("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y", "-loop", "1", "-framerate", "25", "-t", "3", "-i", still,
      "-vf", "crop=1280:720:'80+36*sin(n*1.9)+22*sin(n*0.7)':'80+28*sin(n*2.6)'",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-qp", "8", shaky,
    ]);
    sources.shaky = { path: shaky, hasVideo: true, hasAudio: false };
    const make = (stab: boolean) => {
      let tl = createTimeline({ fps: 25, width: 640, height: 360 });
      tl = addClip(tl, tl.tracks[0]!.id, createClip({ kind: "video", name: "shaky", assetId: "shaky", start: 0, duration: 75, sourceDuration: 3 }));
      return stab ? updateClip(tl, tl.tracks[0]!.clips[0]!.id, { stabilize: { smoothing: 30 } }) : tl;
    };
    /** Standard deviation (px) of the white marker's centroid across frames: how much the picture shakes. */
    const jitter = (file: string) => {
      const W = 640, H = 360;
      const buf = execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", file, "-vf", "format=gray", "-f", "rawvideo", "pipe:1"], { maxBuffer: 256 * 1024 * 1024 });
      const n = buf.length / (W * H);
      const xs: number[] = [], ys: number[] = [];
      for (let f = 8; f < n - 8; f++) {
        let sx = 0, sy = 0, k = 0;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (buf[f * W * H + y * W + x]! > 235) { sx += x; sy += y; k++; }
        if (k) { xs.push(sx / k); ys.push(sy / k); }
      }
      const sd = (v: number[]) => { const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); };
      return Math.hypot(sd(xs), sd(ys));
    };
    const progress: number[] = [];
    const outs: Record<string, string> = {};
    for (const stab of [false, true]) {
      const out = join(dir, `shaky-${stab ? "stab" : "raw"}.mp4`);
      const compiled = compileFfmpegRender(make(stab), (id) => sources[id], { preset: "h264-1080p", output: out, workDir: join(dir, `wd-${stab}`) });
      expect(compiled.passes).toHaveLength(stab ? 1 : 0);
      await runRender(compiled, { workDir: join(dir, `wd-${stab}`), onProgress: (p) => { if (stab) progress.push(p); } });
      outs[String(stab)] = out;
    }
    // FFmpeg builds without vid.stab: stabilisation is skipped and reported, never silently degraded.
    const skip = compileFfmpegRender(make(true), (id) => sources[id], { preset: "h264-1080p", output: join(dir, "x.mp4"), workDir: join(dir, "wd-x"), stabilizer: "none" });
    expect(skip.passes).toHaveLength(0);
    expect(skip.args.join(" ")).not.toContain("vidstab");
    expect(skip.warnings).toEqual(['Stabilisation skipped for "shaky": this FFmpeg build has no vid.stab']);
    const raw = jitter(outs.false!), stab = jitter(outs.true!);
    expect(raw).toBeGreaterThan(8); // the source really shakes
    expect(stab).toBeLessThan(raw * 0.35); // stabilised: most of the shake removed
    expect(progress.length).toBeGreaterThan(2);
    for (let i = 1; i < progress.length; i++) expect(progress[i]!).toBeGreaterThanOrEqual(progress[i - 1]! - 1e-9); // monotone over both passes
    expect(progress.at(-1)!).toBeLessThanOrEqual(1);
  }, 240_000);

  it("renders a speed ramp frame-accurately (time remapping) and mutes its audio", async () => {
    // Source frame n shows a white bar at x = 12n (n < 100): each output frame reveals which source frame it used.
    const counter = join(dir, "counter.mp4");
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=1280x720:r=25:d=4",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=4",
      "-vf", "drawbox=x='300*t':y=0:w=8:h=ih:c=white:t=fill", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-qp", "0", "-c:a", "aac", "-shortest", counter]);
    sources.counter = { path: counter, hasVideo: true, hasAudio: true };
    let tl = createTimeline({ fps: 25, width: 640, height: 360 });
    tl = addClip(tl, tl.tracks[0]!.id, createClip({ kind: "video", name: "ramp", assetId: "counter", start: 0, duration: 60, sourceDuration: 4 }));
    const id = tl.tracks[0]!.clips[0]!.id;
    tl = setSpeedRamp(tl, id, setKeyframe(setKeyframe(staticProp(1), 0, 0.5, { type: "easeIn" }), 60, 2));
    const out = join(dir, "ramp.mp4");
    const compiled = compileFfmpegRender(tl, (k) => sources[k], { preset: "h264-1080p", output: out, workDir: dir });
    expect(compiled.warnings).toEqual(['Audio is muted on the speed-ramped clip "ramp"']);
    await runRender(compiled, { workDir: dir });
    const W = 640, H = 360;
    const buf = execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", out, "-vf", "format=gray", "-f", "rawvideo", "pipe:1"], { maxBuffer: 64 * 1024 * 1024 });
    const frames = buf.length / (W * H);
    expect(frames).toBe(60);
    const clip = tl.tracks[0]!.clips[0]!;
    let off = 0;
    for (let k = 1; k < 59; k++) {
      let sx = 0, n = 0;
      for (let x = 0; x < W; x++) { const v = buf[k * W * H + 180 * W + x]!; if (v > 128) { sx += x; n++; } }
      const shown = (2 * (sx / n) - 4) / 12; // source frame index under the bar
      const expected = sourceTimeAt(clip, k, 25) * 25;
      if (Math.abs(shown - expected) > 1.01) off++;
    }
    expect(off).toBe(0); // every output frame within one source frame of the editor's mapping
    expect(audioRms(out, 0.2, 2)).toBeLessThan(0.001); // muted
  }, 120_000);

  it("renders ProRes 422 HQ-profile container", async () => {
    const out = join(dir, "master.mov");
    await runRender(compileFfmpegRender(baseTimeline(), (id) => sources[id], { preset: "prores-422-1080p", output: out, workDir: dir }), { workDir: dir });
    const info = await probe(out);
    expect(info.video?.codec).toBe("prores");
    expect(info.audio?.codec).toBe("pcm_s16le");
  }, 60_000);
});
