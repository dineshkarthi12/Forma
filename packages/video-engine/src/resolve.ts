import { evaluateProperty } from "./keyframes";
import { clipEnd, sourceOffset } from "./ops";
import type { Clip, Timeline } from "./types";

export interface ResolvedLayer {
  clip: Clip;
  trackId: string;
  /** Source time in seconds to display at this frame. */
  sourceTime: number;
  opacity: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

/** Source time (s) shown by a clip at a timeline frame. */
export function sourceTimeAt(clip: Clip, frame: number, fps: number): number {
  if (clip.speedRamp) return clip.sourceIn + sourceOffset(clip, Math.max(0, frame - clip.start), fps);
  const local = (frame - clip.start) / fps;
  const span = (clip.duration / fps) * clip.speed;
  return clip.reverse ? clip.sourceIn + span - local * clip.speed : clip.sourceIn + local * clip.speed;
}

function fadeFactor(clip: Clip, frame: number): number {
  const local = frame - clip.start;
  let f = 1;
  if (clip.fadeIn > 0 && local < clip.fadeIn) f = Math.min(f, local / clip.fadeIn);
  const fromEnd = clipEnd(clip) - frame;
  if (clip.fadeOut > 0 && fromEnd < clip.fadeOut) f = Math.min(f, fromEnd / clip.fadeOut);
  return Math.max(0, f);
}

/**
 * Visible video layers at `frame`, bottom → top. The preview player and the
 * renderer share this logic, so the preview matches the export.
 * Crossfades: a clip with `crossfadeIn` starts showing `crossfadeIn` frames
 * early (from its handle) and fades from 0 to its opacity over that span.
 */
export function resolveVideoFrame(tl: Timeline, frame: number): ResolvedLayer[] {
  const layers: ResolvedLayer[] = [];
  for (const t of tl.tracks) {
    if (t.kind !== "video" || t.disabled) continue;
    for (const c of t.clips) {
      const early = c.crossfadeIn;
      if (frame < c.start - early || frame >= clipEnd(c)) continue;
      const local = frame - c.start;
      let opacity = evaluateProperty(c.transform.opacity, Math.max(0, local)) * fadeFactor(c, Math.max(frame, c.start));
      if (early > 0 && frame < c.start) opacity *= (frame - (c.start - early)) / early;
      layers.push({
        clip: c,
        trackId: t.id,
        sourceTime: sourceTimeAt(c, frame, tl.fps),
        opacity,
        x: evaluateProperty(c.transform.x, local),
        y: evaluateProperty(c.transform.y, local),
        scale: evaluateProperty(c.transform.scale, local),
        rotation: evaluateProperty(c.transform.rotation, local),
      });
    }
  }
  return layers;
}

export interface ResolvedAudio {
  clip: Clip;
  trackId: string;
  sourceTime: number;
  gain: number; // linear
}

export const dbToGain = (db: number) => Math.pow(10, db / 20);

export function resolveAudioFrame(tl: Timeline, frame: number): ResolvedAudio[] {
  const out: ResolvedAudio[] = [];
  // Speed-ramped video mutes its (linked) audio — same as the render.
  const ramped = new Set(tl.tracks.flatMap((t) => t.clips.filter((c) => c.kind === "video" && c.speedRamp && !c.reverse).map((c) => c.linkId ?? c.id)));
  for (const t of tl.tracks) {
    if (t.disabled) continue;
    for (const c of t.clips) {
      if (c.muted || frame < c.start || frame >= clipEnd(c)) continue;
      if (ramped.has(c.linkId ?? c.id)) continue;
      if (c.kind !== "audio" && c.kind !== "video") continue;
      if (t.kind === "video" && c.kind === "video" && c.linkId) continue; // linked audio lives on audio track
      out.push({ clip: c, trackId: t.id, sourceTime: sourceTimeAt(c, frame, tl.fps), gain: dbToGain(c.gainDb + t.gainDb) * fadeFactor(c, frame) });
    }
  }
  return out;
}
