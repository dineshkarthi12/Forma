import { bakeLut3D, compileGrade, formatCube, isNeutralGrade, normalizeGrade } from "@forma/color-engine";
import { captionsToAss } from "./captions";
import { evaluateProperty } from "./keyframes";
import { clipEnd, sourceOffset, sourceSpan, timelineDuration } from "./ops";
import { EditError, type AnimatableProperty, type Clip, type Timeline } from "./types";

/**
 * Compiles a Timeline into FFmpeg arguments. Pure: no I/O. The runner (see
 * `./node`) writes `files` into `workDir` and spawns FFmpeg with `args`.
 * Used by the cloud media-worker and the desktop main process alike.
 */

export interface SourceInfo {
  path: string;
  hasVideo: boolean;
  hasAudio: boolean;
  /** Still image (looped for the clip's duration). */
  still?: boolean;
}

export type SourceResolver = (assetId: string) => SourceInfo | undefined;

export const EXPORT_PRESETS = {
  "h264-2160p": { label: "H.264 · 2160p", ext: "mp4", height: 2160, video: ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"], audio: ["-c:a", "aac", "-b:a", "256k"], container: ["-movflags", "+faststart"] },
  "h264-1080p": { label: "H.264 · 1080p", ext: "mp4", height: 1080, video: ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"], audio: ["-c:a", "aac", "-b:a", "192k"], container: ["-movflags", "+faststart"] },
  "h264-720p": { label: "H.264 · 720p", ext: "mp4", height: 720, video: ["-c:v", "libx264", "-preset", "fast", "-crf", "21", "-pix_fmt", "yuv420p"], audio: ["-c:a", "aac", "-b:a", "160k"], container: ["-movflags", "+faststart"] },
  "prores-422-1080p": { label: "ProRes 422 · 1080p", ext: "mov", height: 1080, video: ["-c:v", "prores_ks", "-profile:v", "2", "-pix_fmt", "yuv422p10le"], audio: ["-c:a", "pcm_s16le"], container: [] },
  "audio-wav": { label: "WAV · 48 kHz", ext: "wav", height: 0, video: [], audio: ["-c:a", "pcm_s16le"], container: [] },
} as const;
export type ExportPresetId = keyof typeof EXPORT_PRESETS;

export interface CompileOptions {
  preset: ExportPresetId;
  output: string;
  /**
   * "vidstab" (two-pass, default) or "none" for FFmpeg builds without vid.stab:
   * stabilisation is then skipped and reported as a warning (FFmpeg's single-pass
   * deshake was tested and removed too little shake to be worth shipping).
   */
  stabilizer?: "vidstab" | "none";
  /** TrueType font for burned-in captions (the editor's caption font); libass falls back to a system font otherwise. */
  captionFont?: { family: string; file: string; data: Uint8Array };
  /** Directory for generated helper files (title text). */
  workDir: string;
  /** Render only [inFrame, outFrame). Defaults to the whole timeline. */
  range?: { inFrame: number; outFrame: number };
}

export interface CompiledRender {
  args: string[];
  /** FFmpeg runs needed before `args` (e.g. stabilisation analysis), in order. */
  passes: Array<{ label: string; args: string[]; durationSec: number }>;
  files: Array<{ name: string; content: string | Uint8Array }>;
  durationSec: number;
  /** Features the renderer approximated or ignored — shown to the user, never hidden. */
  warnings: string[];
}

const num = (v: number) => (Math.round(v * 1e6) / 1e6).toString();

/** atempo accepts 0.5–2.0 per instance; chain for other speeds. */
export function atempoChain(speed: number): string[] {
  const out: string[] = [];
  let s = speed;
  while (s > 2) {
    out.push("atempo=2");
    s /= 2;
  }
  while (s < 0.5) {
    out.push("atempo=0.5");
    s /= 0.5;
  }
  if (Math.abs(s - 1) > 1e-6) out.push(`atempo=${num(s)}`);
  return out;
}

/**
 * Piecewise-linear FFmpeg expression in `t` (seconds since output start) for
 * an animated property. Eased segments are sampled so the render follows the
 * same curve as the preview.
 */
/** Samples an animated property at its keyframes and along eased segments (as the render does). */
export function sampleProperty(p: AnimatableProperty): Array<[number, number]> {
  if (p.keyframes.length === 0) return [[0, p.value]];
  const keys = [...p.keyframes].sort((a, b) => a.frame - b.frame);
  const first = keys[0]!.frame;
  const last = keys[keys.length - 1]!.frame;
  const step = Math.max(1, Math.ceil((last - first) / 120));
  const samples: Array<[number, number]> = [];
  for (let f = first; f < last; f += step) samples.push([f, evaluateProperty(p, f)]);
  samples.push([last, evaluateProperty(p, last)]);
  return samples;
}

const even = (v: number) => Math.max(2, Math.ceil(v / 2) * 2);

export function keyframeExpr(p: AnimatableProperty, clipStartSec: number, fps: number, tVar = "t"): string {
  if (p.keyframes.length === 0) return num(p.value);
  const samples = sampleProperty(p);
  if (samples.length === 1) return num(samples[0]![1]);
  return piecewiseLinear(samples.map(([f, v]) => [clipStartSec + f / fps, v]), tVar);
}

/**
 * Piecewise-linear FFmpeg expression in `v` through `pts` (x ascending),
 * holding the end values outside the range. Built as a balanced tree of if()
 * so even hundreds of segments stay a few levels deep (FFmpeg's expression
 * parser rejects nesting deeper than ~98).
 */
export function piecewiseLinear(pts: Array<[number, number]>, v: string): string {
  if (pts.length === 1) return num(pts[0]![1]);
  const seg = (i: number) => {
    const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!;
    return `${num(y0)}+(${v}-${num(x0)})*${num((y1 - y0) / Math.max(1e-12, x1 - x0))}`;
  };
  const build = (lo: number, hi: number): string => {
    if (lo === hi) return seg(lo);
    const mid = (lo + hi) >> 1;
    return `if(lt(${v}\\,${num(pts[mid + 1]![0])})\\,${build(lo, mid)}\\,${build(mid + 1, hi)})`;
  };
  const first = pts[0]!, last = pts[pts.length - 1]!;
  return `if(lt(${v}\\,${num(first[0])})\\,${num(first[1])}\\,if(gte(${v}\\,${num(last[0])})\\,${num(last[1])}\\,${build(0, pts.length - 2)}))`;
}

/**
 * Time-remap for a speed-ramped clip: output time (s, from the start of the
 * visible range) as a piecewise-linear function of the input timestamp T
 * (s, from the range's first source frame). Inverts the cumulative source
 * offset sampled every few frames (≤ 200 segments).
 */
function rampTimeExpr(c: Clip, a0: number, a1: number, fps: number): string {
  const base = sourceOffset(c, a0, fps);
  const step = Math.max(1, Math.ceil((a1 - a0) / 200));
  const pts: Array<[number, number]> = [];
  for (let f = a0; f < a1; f += step) pts.push([sourceOffset(c, f, fps) - base, (f - a0) / fps]);
  pts.push([sourceOffset(c, a1, fps) - base, (a1 - a0) / fps]);
  return piecewiseLinear(pts, "T");
}

/** Escapes a file path for use inside a quoted filtergraph option. */
function escapePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/:/g, "\\\\:").replace(/'/g, "\\\\'");
}

function hexColor(c: string | undefined, fallback = "000000"): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(c ?? "");
  return `0x${(m?.[1] ?? fallback).toUpperCase()}`;
}

export function compileFfmpegRender(tl: Timeline, resolve: SourceResolver, opts: CompileOptions): CompiledRender {
  const preset = EXPORT_PRESETS[opts.preset];
  const fps = tl.fps;
  const inF = opts.range?.inFrame ?? 0;
  const outF = opts.range?.outFrame ?? timelineDuration(tl);
  if (outF <= inF) throw new EditError("Nothing to render: the timeline is empty");
  const total = (outF - inF) / fps;
  const W = tl.width, H = tl.height;
  const inputs: string[] = [];
  const graph: string[] = [];
  const files: CompiledRender["files"] = [];
  const passes: CompiledRender["passes"] = [];
  const warnings = new Set<string>();
  let inputIndex = 0;
  const wantVideo = preset.video.length > 0;

  /** Adds `-ss/-t -i` for the part of a source needed by [fromSec, fromSec+durSec). */
  const addInput = (src: SourceInfo, fromSec: number, durSec: number): number => {
    if (src.still) inputs.push("-loop", "1", "-framerate", num(fps), "-t", num(durSec), "-i", src.path);
    else inputs.push("-ss", num(Math.max(0, fromSec)), "-t", num(durSec), "-i", src.path);
    return inputIndex++;
  };

  // ── video ────────────────────────────────────────────────────────
  let lastV = "";
  let vCount = 0;
  if (wantVideo) {
    graph.push(`color=c=black:s=${W}x${H}:r=${num(fps)}:d=${num(total)},format=yuv420p,setsar=1[base]`);
    lastV = "base";
    for (const track of tl.tracks) {
      if (track.kind !== "video" || track.disabled) continue;
      for (const c of track.clips) {
        const early = c.crossfadeIn;
        const visStart = Math.max(inF, c.start - early);
        const visEnd = Math.min(outF, clipEnd(c));
        if (visEnd <= visStart) continue;
        const lenSec = (visEnd - visStart) / fps;
        const offsetSec = (visStart - inF) / fps;
        const label = `v${vCount++}`;
        let head: string;
        if (c.kind === "color") head = `color=c=${hexColor(c.color)}:s=${W}x${H}:r=${num(fps)}:d=${num(lenSec)},format=yuva420p`;
        else if (c.kind === "title") {
          if (!c.title) continue;
          const name = `title_${label}.txt`;
          files.push({ name, content: c.title.text });
          const textfile = escapePath(`${opts.workDir}/${name}`);
          head =
            `color=c=black@0.0:s=${W}x${H}:r=${num(fps)}:d=${num(lenSec)},format=rgba,` +
            `drawtext=font='${c.title.fontFamily.replace(/[^\w \-]/g, "")}':textfile='${textfile}':fontsize=${Math.round(c.title.fontSize)}:` +
            `fontcolor=${hexColor(c.title.color, "FFFFFF")}:x=(w-text_w)*${num(c.title.x)}:y=(h-text_h)*${num(c.title.y)},format=yuva420p`;
        } else {
          const src = c.assetId ? resolve(c.assetId) : undefined;
          if (!src?.hasVideo) throw new EditError(`Media for clip "${c.name}" is missing or has no video`);
          // Source range covering [visStart, visEnd) in timeline frames.
          const ramp = !!c.speedRamp && !c.reverse;
          const a0 = visStart - c.start, a1 = visEnd - c.start; // clip-local frame range
          const fromSec = ramp
            ? c.sourceIn + sourceOffset(c, a0, fps)
            : c.reverse
              ? c.sourceIn + sourceSpan(c, fps) - ((visEnd - c.start) / fps) * c.speed
              : c.sourceIn + ((visStart - c.start) / fps) * c.speed;
          const durSec = ramp ? sourceOffset(c, a1, fps) - sourceOffset(c, a0, fps) : lenSec * c.speed;
          const k = addInput(src, fromSec, durSec + 1 / fps);
          const chain = [`setpts=PTS-STARTPTS`];
          if (c.reverse) chain.push("reverse");
          if (ramp) chain.push(`setpts='(${rampTimeExpr(c, a0, a1, fps)})/TB'`);
          else if (c.speed !== 1) chain.push(`setpts=PTS/${num(c.speed)}`);
          chain.push(`fps=${num(fps)}`, `trim=duration=${num(lenSec)}`);
          head = `[${k}:v]${chain.join(",")}`;
          if (c.kind === "video" && c.stabilize && opts.stabilizer === "none") {
            warnings.add(`Stabilisation skipped for "${c.name}": this FFmpeg build has no vid.stab`);
          } else if (c.kind === "video" && c.stabilize) {
            // Two-pass vidstab: analyse exactly the frames this clip uses (same seek, speed and
            // reverse chain), then smooth the camera path; optzoom crops just enough to hide edges.
            const trf = `${opts.workDir}/stab_${label}.trf`;
            const smoothing = Math.round(Math.min(60, Math.max(1, Number(c.stabilize.smoothing) || 15)));
            passes.push({
              label: `Analysing motion in "${c.name}"`,
              durationSec: lenSec,
              args: [
                "-hide_banner", "-nostats", "-progress", "pipe:1", "-y",
                ...(src.still ? [] : ["-ss", num(Math.max(0, fromSec))]), "-t", num(durSec + 1 / fps), "-i", src.path,
                "-filter_complex", `[0:v]${chain.join(",")},vidstabdetect=shakiness=6:accuracy=15:result='${escapePath(trf)}'[o]`,
                "-map", "[o]", "-f", "null", "-",
              ],
            });
            head += `,vidstabtransform=input='${escapePath(trf)}':smoothing=${smoothing}:zoom=0:optzoom=1:interpol=bicubic:crop=black`;
          }
        }
        // Colour grade: baked to a 65³ LUT so the render evaluates exactly the
        // editor's grading function (max error ≈ 1.8 8-bit code values).
        let gradeFilter = "";
        if ((c.kind === "video" || c.kind === "image") && c.grade) {
          const g = normalizeGrade(c.grade);
          if (!isNeutralGrade(g)) {
            const name = `grade_${label}.cube`;
            files.push({ name, content: formatCube(bakeLut3D(compileGrade(g), 65)) });
            gradeFilter = `lut3d=file='${escapePath(`${opts.workDir}/${name}`)}':interp=tetrahedral`;
          }
        }
        // Filters before the final setpts see clip-local time: t = 0 at visStart.
        const localStart = (c.start - visStart) / fps;
        const scaleP = c.transform.scale;
        const animScale = scaleP.keyframes.length > 0;
        const scale = scaleP.value;
        const parts = gradeFilter ? [head, gradeFilter] : [head];
        if (animScale) {
          // Per-frame scale, then padded to a constant box (the largest size the
          // animation reaches) so every later filter sees a fixed frame size.
          const S = `max(0.001\\,${keyframeExpr(scaleP, localStart, fps)})`;
          const maxS = Math.max(0.001, ...sampleProperty(scaleP).map(([, v]) => v));
          if (c.kind === "video" || c.kind === "image") {
            parts.push(
              `scale=w='max(2\\,trunc(${W}*${S}/2)*2)':h='max(2\\,trunc(${H}*${S}/2)*2)':force_original_aspect_ratio=decrease:force_divisible_by=2:eval=frame`,
              "setsar=1",
              "format=yuva420p",
              `pad=w=${even(W * maxS)}:h=${even(H * maxS)}:x='(ow-iw)/2':y='(oh-ih)/2':color=0x00000000:eval=frame`,
            );
          } else {
            parts.push(
              "format=yuva420p",
              `scale=w='max(2\\,trunc(iw*${S}/2)*2)':h='max(2\\,trunc(ih*${S}/2)*2)':eval=frame`,
              `pad=w=${even(W * maxS)}:h=${even(H * maxS)}:x='(ow-iw)/2':y='(oh-ih)/2':color=0x00000000:eval=frame`,
            );
          }
        } else if (c.kind === "video" || c.kind === "image") {
          parts.push(
            `scale=w=${Math.round(W * scale)}:h=${Math.round(H * scale)}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
            "setsar=1",
            "format=yuva420p",
          );
        } else if (scale !== 1) parts.push(`scale=w=iw*${num(scale)}:h=ih*${num(scale)}`, "format=yuva420p");
        const rot = c.transform.rotation;
        if (rot.value !== 0 || rot.keyframes.length) {
          const a = rot.keyframes.length ? `(${keyframeExpr(rot, localStart, fps)})*PI/180` : `${num(rot.value)}*PI/180`;
          parts.push(`rotate=a='${a}':c=0x00000000:ow=hypot(iw\\,ih):oh=hypot(iw\\,ih)`);
        }
        const opP = c.transform.opacity;
        if (opP.keyframes.length) {
          // Per-frame opacity on the alpha plane (geq's time variable is T).
          parts.push("format=yuva420p", `geq=lum='lum(X\\,Y)':cb='cb(X\\,Y)':cr='cr(X\\,Y)':a='alpha(X\\,Y)*clip(${keyframeExpr(opP, localStart, fps, "T")}\\,0\\,1)'`);
        } else if (opP.value < 1) parts.push(`colorchannelmixer=aa=${num(Math.max(0, opP.value))}`);
        // fades on the alpha channel: crossfade (pre-roll), fade in, fade out
        const preRoll = (c.start - visStart) / fps;
        if (early > 0 && preRoll > 0) parts.push(`fade=t=in:st=0:d=${num(preRoll)}:alpha=1`);
        if (c.fadeIn > 0 && c.start >= inF) parts.push(`fade=t=in:st=${num(preRoll)}:d=${num(c.fadeIn / fps)}:alpha=1`);
        if (c.fadeOut > 0 && clipEnd(c) <= outF) parts.push(`fade=t=out:st=${num(lenSec - c.fadeOut / fps)}:d=${num(c.fadeOut / fps)}:alpha=1`);
        parts.push(`setpts=PTS+${num(offsetSec)}/TB`);
        graph.push(`${parts.join(",")}[${label}]`);
        const startSec = (c.start - inF) / fps;
        const x = c.transform.x.keyframes.length ? keyframeExpr(c.transform.x, startSec, fps) : num(c.transform.x.value);
        const y = c.transform.y.keyframes.length ? keyframeExpr(c.transform.y, startSec, fps) : num(c.transform.y.value);
        const next = `o${vCount}`;
        graph.push(`[${lastV}][${label}]overlay=x='(W-w)/2+${x}':y='(H-h)/2+${y}':eof_action=pass:eval=frame[${next}]`);
        lastV = next;
      }
    }
    const finalScale = preset.height && H > preset.height ? `,scale=-2:${preset.height}` : "";
    // Captions burn in at sequence resolution (before any preset downscale), timed from the render's in-point.
    let subs = "";
    const ass = captionsToAss(tl, inF, outF, opts.captionFont?.family ?? "Inter");
    if (ass) {
      files.push({ name: "captions.ass", content: ass });
      if (opts.captionFont) files.push({ name: opts.captionFont.file, content: opts.captionFont.data });
      else warnings.add("Burned-in captions use a system font (no caption font supplied)");
      subs = `subtitles=filename='${escapePath(`${opts.workDir}/captions.ass`)}':fontsdir='${escapePath(opts.workDir)}',`;
    }
    graph.push(`[${lastV}]${subs}format=yuv420p${finalScale},trim=duration=${num(total)}[vout]`);
  }

  // ── audio ────────────────────────────────────────────────────────
  // Speed-ramped video clips keep their picture timing; their (linked) audio is muted.
  const rampedLinks = new Set(tl.tracks.flatMap((t) => t.clips.filter((c) => c.kind === "video" && c.speedRamp && !c.reverse).map((c) => c.linkId ?? c.id)));
  const sr = tl.sampleRate;
  graph.push(`anullsrc=r=${sr}:cl=stereo,atrim=duration=${num(total)}[sil]`);
  const aLabels: string[] = ["sil"];
  let aCount = 0;
  for (const track of tl.tracks) {
    if (track.disabled) continue;
    for (const c of track.clips) {
      if (c.muted || !c.assetId) continue;
      const contributes = c.kind === "audio" || (c.kind === "video" && !c.linkId);
      if (!contributes) continue;
      if (rampedLinks.has(c.linkId ?? c.id)) {
        warnings.add(`Audio is muted on the speed-ramped clip "${c.name}"`);
        continue;
      }
      const src = resolve(c.assetId);
      if (!src) throw new EditError(`Media for clip "${c.name}" is missing`);
      if (!src.hasAudio) continue;
      const visStart = Math.max(inF, c.start);
      const visEnd = Math.min(outF, clipEnd(c));
      if (visEnd <= visStart) continue;
      const lenSec = (visEnd - visStart) / fps;
      const fromSec = c.reverse
        ? c.sourceIn + sourceSpan(c, fps) - ((visEnd - c.start) / fps) * c.speed
        : c.sourceIn + ((visStart - c.start) / fps) * c.speed;
      const k = addInput(src, fromSec, lenSec * c.speed + 1 / fps);
      const label = `a${aCount++}`;
      const chain = [`[${k}:a]asetpts=PTS-STARTPTS`];
      if (c.reverse) chain.push("areverse");
      chain.push(...atempoChain(c.speed));
      chain.push(`aresample=${sr}`, "aformat=sample_fmts=fltp:channel_layouts=stereo", `atrim=duration=${num(lenSec)}`);
      const gain = c.gainDb + track.gainDb;
      if (gain !== 0) chain.push(`volume=${num(gain)}dB`);
      if (c.fadeIn > 0 && c.start >= inF) chain.push(`afade=t=in:st=0:d=${num(c.fadeIn / fps)}`);
      if (c.fadeOut > 0 && clipEnd(c) <= outF) chain.push(`afade=t=out:st=${num(lenSec - c.fadeOut / fps)}:d=${num(c.fadeOut / fps)}`);
      const delayMs = Math.round(((visStart - inF) / fps) * 1000);
      if (delayMs > 0) chain.push(`adelay=${delayMs}:all=1`);
      graph.push(`${chain.join(",")}[${label}]`);
      aLabels.push(label);
    }
  }
  graph.push(`${aLabels.map((l) => `[${l}]`).join("")}amix=inputs=${aLabels.length}:duration=first:normalize=0:dropout_transition=0[aout]`);

  const args = [
    "-hide_banner",
    "-y",
    "-nostdin",
    ...inputs,
    "-filter_complex",
    graph.join(";\n"),
    ...(wantVideo ? ["-map", "[vout]", ...preset.video, "-r", num(fps)] : []),
    "-map",
    "[aout]",
    ...preset.audio,
    "-ar",
    String(sr),
    "-t",
    num(total),
    ...preset.container,
    "-progress",
    "pipe:1",
    "-nostats",
    opts.output,
  ];
  return { args, passes, files, durationSec: total, warnings: [...warnings] };
}

/** Parses `-progress pipe:1` output into a 0–1 fraction. Returns null for unrelated lines. */
export function parseProgress(line: string, totalSec: number): number | null {
  const m = /^out_time_(?:us|ms)=(\d+)/.exec(line.trim());
  if (!m) return line.trim() === "progress=end" ? 1 : null;
  const sec = Number(m[1]) / 1e6;
  return totalSec > 0 ? Math.max(0, Math.min(1, sec / totalSec)) : null;
}
