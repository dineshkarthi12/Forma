import { evaluateProperty, staticProp } from "./keyframes";
import { EditError, type AnimatableProperty, type Clip, type ClipKind, type Marker, type Timeline, type Track, type TrackKind } from "./types";

/**
 * Pure timeline edit operations. Every function returns a new Timeline and
 * never mutates its input; invalid edits throw EditError and leave the
 * original untouched (the editor shows the message).
 */

let idCounter = 0;
export function createId(prefix = "c"): string {
  const rnd =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rnd}${(idCounter++).toString(36)}`;
}

export const clipEnd = (c: Clip) => c.start + c.duration;

export const MIN_RAMP_SPEED = 0.1;
export const MAX_RAMP_SPEED = 16;
const clampSpeed = (v: number) => Math.min(MAX_RAMP_SPEED, Math.max(MIN_RAMP_SPEED, v));

/** Playback speed at a clip-local frame (ramp-aware). */
export function speedAt(c: Clip, frame: number): number {
  return c.speedRamp ? clampSpeed(evaluateProperty(c.speedRamp, frame)) : c.speed;
}

/**
 * Seconds of source consumed from the clip's start to clip-local `frames`
 * (may be fractional). Ramps integrate per frame: each timeline frame advances
 * the source by speed/fps, so preview, render and edits agree to the frame.
 */
export function sourceOffset(c: Clip, frames: number, fps: number): number {
  if (!c.speedRamp) return (frames / fps) * c.speed;
  const n = Math.floor(frames);
  let s = 0;
  for (let i = 0; i < n; i++) s += speedAt(c, i);
  return (s + (frames - n) * speedAt(c, n)) / fps;
}

/** Seconds of source consumed by a clip. */
export const sourceSpan = (c: Clip, fps: number) => sourceOffset(c, c.duration, fps);

/** Max timeline frames the clip could last from its current source in-point. */
export function maxDuration(c: Clip, fps: number): number {
  if (!Number.isFinite(c.sourceDuration)) return Number.POSITIVE_INFINITY;
  if (!c.speedRamp) return Math.floor(((c.sourceDuration - c.sourceIn) * fps) / c.speed + 1e-6);
  const avail = (c.sourceDuration - c.sourceIn) * fps + 1e-6;
  let used = 0, f = 0;
  while (used + speedAt(c, f) <= avail && f < 10_000_000) used += speedAt(c, f++);
  return f;
}

/**
 * Re-bases a ramp after removing `delta` frames from the clip's head. Keys
 * keep their exact curve: keys before the new start move to negative frames,
 * so a partly-trimmed eased segment evaluates exactly as before.
 */
function shiftRamp(r: AnimatableProperty, delta: number): AnimatableProperty {
  return { ...r, keyframes: r.keyframes.map((k) => ({ ...k, frame: k.frame - delta })) };
}

export function timelineDuration(tl: Timeline): number {
  let end = 0;
  for (const t of tl.tracks) for (const c of t.clips) end = Math.max(end, clipEnd(c));
  return end;
}

// ── construction ─────────────────────────────────────────────────────

export function createTimeline(opts: Partial<Pick<Timeline, "name" | "fps" | "width" | "height" | "sampleRate">> = {}): Timeline {
  return {
    id: createId("tl"),
    name: opts.name ?? "Sequence 1",
    fps: opts.fps ?? 25,
    width: opts.width ?? 1920,
    height: opts.height ?? 1080,
    sampleRate: opts.sampleRate ?? 48000,
    tracks: [createTrack("video", "V1"), createTrack("video", "V2"), createTrack("audio", "A1"), createTrack("audio", "A2")],
    markers: [],
  };
}

export function createTrack(kind: TrackKind, name: string): Track {
  return { id: createId("trk"), kind, name, clips: [], locked: false, disabled: false, gainDb: 0 };
}

export interface ClipInit {
  kind: ClipKind;
  name: string;
  assetId?: string | null;
  start: number;
  duration: number;
  sourceIn?: number;
  sourceDuration?: number;
  speed?: number;
  title?: Clip["title"];
  color?: string;
  linkId?: string;
}

export function createClip(init: ClipInit): Clip {
  if (!Number.isInteger(init.start) || init.start < 0) throw new EditError("Clip start must be a non-negative frame");
  if (!Number.isInteger(init.duration) || init.duration < 1) throw new EditError("Clip duration must be at least one frame");
  return {
    id: createId(),
    kind: init.kind,
    name: init.name,
    assetId: init.assetId ?? null,
    start: init.start,
    duration: init.duration,
    sourceIn: init.sourceIn ?? 0,
    sourceDuration: init.sourceDuration ?? Number.POSITIVE_INFINITY,
    speed: init.speed ?? 1,
    reverse: false,
    transform: {
      x: staticProp(0),
      y: staticProp(0),
      scale: staticProp(1),
      rotation: staticProp(0),
      opacity: staticProp(1),
    },
    gainDb: 0,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    crossfadeIn: 0,
    title: init.title,
    color: init.color,
    linkId: init.linkId,
  };
}

// ── lookup helpers ───────────────────────────────────────────────────

export interface ClipRef {
  track: Track;
  trackIndex: number;
  clip: Clip;
  clipIndex: number;
}

export function findClip(tl: Timeline, clipId: string): ClipRef {
  for (let ti = 0; ti < tl.tracks.length; ti++) {
    const track = tl.tracks[ti]!;
    const ci = track.clips.findIndex((c) => c.id === clipId);
    if (ci >= 0) return { track, trackIndex: ti, clip: track.clips[ci]!, clipIndex: ci };
  }
  throw new EditError(`Clip ${clipId} not found`);
}

function trackIndex(tl: Timeline, trackId: string): number {
  const i = tl.tracks.findIndex((t) => t.id === trackId);
  if (i < 0) throw new EditError(`Track ${trackId} not found`);
  return i;
}

function assertUnlocked(track: Track) {
  if (track.locked) throw new EditError(`Track ${track.name} is locked`);
}

function kindFits(track: Track, clip: Clip) {
  const audio = clip.kind === "audio";
  if (audio !== (track.kind === "audio")) throw new EditError(`A ${clip.kind} clip cannot go on ${track.kind} track ${track.name}`);
}

const sortClips = (clips: Clip[]) => [...clips].sort((a, b) => a.start - b.start);

function withTrack(tl: Timeline, ti: number, clips: Clip[]): Timeline {
  const tracks = tl.tracks.slice();
  tracks[ti] = { ...tracks[ti]!, clips: sortClips(clips) };
  return { ...tl, tracks };
}

/** Moves a clip's head by `delta` frames, adjusting its source in-point. */
function shiftHead(c: Clip, delta: number, fps: number): Clip {
  const sec = sourceOffset(c, delta, fps);
  return {
    ...c,
    start: c.start + delta,
    duration: c.duration - delta,
    sourceIn: c.reverse ? c.sourceIn : c.sourceIn + sec,
    ...(c.speedRamp ? { speedRamp: shiftRamp(c.speedRamp, delta) } : {}),
  };
}

/** Moves a clip's tail to `duration` frames, adjusting reverse in-point. */
function setTail(c: Clip, duration: number, fps: number): Clip {
  if (!c.reverse) return { ...c, duration };
  const sec = ((c.duration - duration) / fps) * c.speed;
  return { ...c, duration, sourceIn: c.sourceIn + sec };
}

function checkSource(c: Clip, fps: number) {
  const eps = 1e-6;
  if (c.duration < 1) throw new EditError("Clip must be at least one frame long");
  if (c.sourceIn < -eps) throw new EditError("Not enough source media before the in-point");
  if (Number.isFinite(c.sourceDuration) && c.sourceIn + sourceSpan(c, fps) > c.sourceDuration + 1 / fps + eps)
    throw new EditError("Not enough source media after the out-point");
}

// ── placement ────────────────────────────────────────────────────────

/** Removes [from, to) from a list of clips, trimming/splitting anything overlapping. */
function carve(clips: Clip[], from: number, to: number, fps: number): Clip[] {
  const out: Clip[] = [];
  for (const e of clips) {
    const eEnd = clipEnd(e);
    if (eEnd <= from || e.start >= to) {
      out.push(e);
      continue;
    }
    if (e.start < from) out.push({ ...setTail(e, from - e.start, fps), fadeOut: 0 });
    if (eEnd > to) {
      const right = shiftHead(e, to - e.start, fps);
      out.push({ ...right, id: e.start < from ? createId() : e.id, fadeIn: 0, crossfadeIn: 0 });
    }
  }
  return out;
}

/** Shifts clips at/after `at` right by `by` frames, splitting any clip spanning `at`. */
function openGap(clips: Clip[], at: number, by: number, fps: number): Clip[] {
  const out: Clip[] = [];
  for (const e of clips) {
    if (clipEnd(e) <= at) out.push(e);
    else if (e.start >= at) out.push({ ...e, start: e.start + by });
    else {
      out.push({ ...setTail(e, at - e.start, fps), fadeOut: 0 });
      const right = shiftHead(e, at - e.start, fps);
      out.push({ ...right, id: createId(), start: right.start + by, fadeIn: 0, crossfadeIn: 0 });
    }
  }
  return out;
}

export type PlaceMode = "overwrite" | "insert";

export function addClip(tl: Timeline, trackId: string, clip: Clip, mode: PlaceMode = "overwrite"): Timeline {
  const ti = trackIndex(tl, trackId);
  const track = tl.tracks[ti]!;
  assertUnlocked(track);
  kindFits(track, clip);
  checkSource(clip, tl.fps);
  const base = mode === "insert" ? openGap(track.clips, clip.start, clip.duration, tl.fps) : carve(track.clips, clip.start, clipEnd(clip), tl.fps);
  return withTrack(tl, ti, [...base, clip]);
}

/** Appends a clip at the end of a track. */
export function appendClip(tl: Timeline, trackId: string, clip: Omit<Clip, "start"> & { start?: number }): Timeline {
  const track = tl.tracks[trackIndex(tl, trackId)]!;
  const start = track.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  return addClip(tl, trackId, { ...clip, start } as Clip);
}

function linkedIds(tl: Timeline, clip: Clip): string[] {
  if (!clip.linkId) return [clip.id];
  return tl.tracks.flatMap((t) => t.clips.filter((c) => c.linkId === clip.linkId).map((c) => c.id));
}

export function removeClip(tl: Timeline, clipId: string, opts: { ripple?: boolean } = {}): Timeline {
  const ref = findClip(tl, clipId);
  let out = tl;
  for (const id of linkedIds(tl, ref.clip)) {
    const r = findClip(out, id);
    assertUnlocked(r.track);
    let clips = r.track.clips.filter((c) => c.id !== id);
    if (opts.ripple) clips = clips.map((c) => (c.start >= clipEnd(r.clip) ? { ...c, start: c.start - r.clip.duration } : c));
    out = withTrack(out, r.trackIndex, clips);
  }
  return out;
}

/** Moves a clip (and its linked clips, by the same delta) to a new start and optionally another track. */
export function moveClip(tl: Timeline, clipId: string, to: { start: number; trackId?: string }, mode: PlaceMode = "overwrite"): Timeline {
  const ref = findClip(tl, clipId);
  if (to.start < 0 || !Number.isInteger(to.start)) throw new EditError("Clips cannot start before frame 0");
  const delta = to.start - ref.clip.start;
  const ids = linkedIds(tl, ref.clip);
  const moving = ids.map((id) => findClip(tl, id));
  for (const m of moving) {
    assertUnlocked(m.track);
    if (m.clip.start + delta < 0) throw new EditError("Clips cannot start before frame 0");
  }
  // lift all moving clips first, then place them
  let out = tl;
  for (const m of moving) {
    const r = findClip(out, m.clip.id);
    out = withTrack(out, r.trackIndex, r.track.clips.filter((c) => c.id !== m.clip.id));
  }
  for (const m of moving) {
    const target = m.clip.id === clipId && to.trackId ? to.trackId : m.track.id;
    out = addClip(out, target, { ...m.clip, start: m.clip.start + delta }, mode);
  }
  return out;
}

// ── trimming ─────────────────────────────────────────────────────────

function neighbours(track: Track, clip: Clip) {
  const sorted = sortClips(track.clips);
  const i = sorted.findIndex((c) => c.id === clip.id);
  return { prev: i > 0 ? sorted[i - 1] : undefined, next: sorted[i + 1] };
}

function replaceClip(tl: Timeline, ref: ClipRef, next: Clip): Timeline {
  return withTrack(tl, ref.trackIndex, ref.track.clips.map((c) => (c.id === ref.clip.id ? next : c)));
}

/** Moves the clip's in-point on the timeline (head trim). Cannot overlap the previous clip. */
export function trimStart(tl: Timeline, clipId: string, newStart: number): Timeline {
  const ref = findClip(tl, clipId);
  assertUnlocked(ref.track);
  const { prev } = neighbours(ref.track, ref.clip);
  if (prev && newStart < clipEnd(prev)) throw new EditError("Trim would overlap the previous clip");
  if (newStart < 0) throw new EditError("Clips cannot start before frame 0");
  const next = shiftHead(ref.clip, newStart - ref.clip.start, tl.fps);
  checkSource(next, tl.fps);
  return replaceClip(tl, ref, next);
}

/** Moves the clip's out-point (tail trim). Cannot overlap the next clip. */
export function trimEnd(tl: Timeline, clipId: string, newEnd: number): Timeline {
  const ref = findClip(tl, clipId);
  assertUnlocked(ref.track);
  const { next } = neighbours(ref.track, ref.clip);
  if (next && newEnd > next.start) throw new EditError("Trim would overlap the next clip");
  const updated = setTail(ref.clip, newEnd - ref.clip.start, tl.fps);
  checkSource(updated, tl.fps);
  return replaceClip(tl, ref, updated);
}

/** Ripple trim of the out-point: later clips on the track move by the same amount. */
export function rippleTrimEnd(tl: Timeline, clipId: string, newEnd: number): Timeline {
  const ref = findClip(tl, clipId);
  assertUnlocked(ref.track);
  const delta = newEnd - clipEnd(ref.clip);
  const updated = setTail(ref.clip, newEnd - ref.clip.start, tl.fps);
  checkSource(updated, tl.fps);
  const clips = ref.track.clips.map((c) =>
    c.id === clipId ? updated : c.start >= clipEnd(ref.clip) ? { ...c, start: c.start + delta } : c,
  );
  return withTrack(tl, ref.trackIndex, clips);
}

/** Ripple trim of the in-point: the clip keeps its start; it and later clips shift. */
export function rippleTrimStart(tl: Timeline, clipId: string, headDelta: number): Timeline {
  const ref = findClip(tl, clipId);
  assertUnlocked(ref.track);
  const trimmed = shiftHead(ref.clip, headDelta, tl.fps);
  const updated = { ...trimmed, start: ref.clip.start };
  checkSource(updated, tl.fps);
  const clips = ref.track.clips.map((c) =>
    c.id === clipId ? updated : c.start >= clipEnd(ref.clip) ? { ...c, start: c.start - headDelta } : c,
  );
  return withTrack(tl, ref.trackIndex, clips);
}

/** Roll edit: moves the cut between a clip and the adjacent next clip; total length unchanged. */
export function rollEdit(tl: Timeline, leftClipId: string, delta: number): Timeline {
  const ref = findClip(tl, leftClipId);
  assertUnlocked(ref.track);
  const { next } = neighbours(ref.track, ref.clip);
  if (!next || next.start !== clipEnd(ref.clip)) throw new EditError("Roll needs an adjacent clip after the edit point");
  const left = setTail(ref.clip, ref.clip.duration + delta, tl.fps);
  const right = shiftHead(next, delta, tl.fps);
  checkSource(left, tl.fps);
  checkSource(right, tl.fps);
  return withTrack(tl, ref.trackIndex, ref.track.clips.map((c) => (c.id === left.id ? left : c.id === right.id ? right : c)));
}

/** Slip edit: changes which part of the source plays; position and length unchanged. */
export function slipEdit(tl: Timeline, clipId: string, deltaFrames: number): Timeline {
  const ref = findClip(tl, clipId);
  assertUnlocked(ref.track);
  if (!Number.isFinite(ref.clip.sourceDuration)) throw new EditError("Stills and generators cannot be slipped");
  const updated = { ...ref.clip, sourceIn: ref.clip.sourceIn + (deltaFrames / tl.fps) * ref.clip.speed };
  checkSource(updated, tl.fps);
  return replaceClip(tl, ref, updated);
}

/** Slide edit: moves the clip between its neighbours, which trim to compensate. */
export function slideEdit(tl: Timeline, clipId: string, delta: number): Timeline {
  const ref = findClip(tl, clipId);
  assertUnlocked(ref.track);
  const { prev, next } = neighbours(ref.track, ref.clip);
  const moved = { ...ref.clip, start: ref.clip.start + delta };
  if (moved.start < 0) throw new EditError("Clips cannot start before frame 0");
  let clips = ref.track.clips.map((c) => (c.id === clipId ? moved : c));
  if (prev && clipEnd(prev) === ref.clip.start) {
    const p = setTail(prev, prev.duration + delta, tl.fps);
    checkSource(p, tl.fps);
    clips = clips.map((c) => (c.id === p.id ? p : c));
  } else if (prev && moved.start < clipEnd(prev)) throw new EditError("Slide would overlap the previous clip");
  if (next && next.start === clipEnd(ref.clip)) {
    const n = shiftHead(next, delta, tl.fps);
    checkSource(n, tl.fps);
    clips = clips.map((c) => (c.id === n.id ? n : c));
  } else if (next && clipEnd(moved) > next.start) throw new EditError("Slide would overlap the next clip");
  return withTrack(tl, ref.trackIndex, clips);
}

// ── split / speed ────────────────────────────────────────────────────

export function splitClip(tl: Timeline, clipId: string, frame: number): Timeline {
  const ref = findClip(tl, clipId);
  let out = tl;
  for (const id of linkedIds(tl, ref.clip)) {
    const r = findClip(out, id);
    assertUnlocked(r.track);
    const c = r.clip;
    if (frame <= c.start || frame >= clipEnd(c)) {
      if (id === clipId) throw new EditError("Split point must be inside the clip");
      continue;
    }
    const linkSuffix = c.linkId ? `${c.linkId}_b` : undefined;
    const left: Clip = { ...setTail(c, frame - c.start, tl.fps), fadeOut: 0 };
    const right: Clip = { ...shiftHead(c, frame - c.start, tl.fps), id: createId(), fadeIn: 0, crossfadeIn: 0, linkId: linkSuffix };
    out = withTrack(out, r.trackIndex, [...r.track.clips.filter((x) => x.id !== id), left, right]);
  }
  return out;
}

/** Splits every clip under the playhead on unlocked tracks. */
export function splitAll(tl: Timeline, frame: number): Timeline {
  let out = tl;
  const done = new Set<string>();
  for (const t of tl.tracks) {
    if (t.locked) continue;
    for (const c of t.clips)
      if (frame > c.start && frame < clipEnd(c) && !done.has(c.id)) {
        for (const id of linkedIds(out, c)) done.add(id);
        out = splitClip(out, c.id, frame);
      }
  }
  return out;
}

export function setSpeed(tl: Timeline, clipId: string, speed: number, opts: { ripple?: boolean } = {}): Timeline {
  if (!(speed >= 0.1 && speed <= 16)) throw new EditError("Speed must be between 10% and 1600%");
  const ref = findClip(tl, clipId);
  assertUnlocked(ref.track);
  if (ref.clip.speedRamp) throw new EditError("This clip has a speed ramp: remove it to set a constant speed");
  const span = sourceSpan(ref.clip, tl.fps);
  const duration = Math.max(1, Math.round((span * tl.fps) / speed));
  const updated = { ...ref.clip, speed, duration };
  const { next } = neighbours(ref.track, ref.clip);
  const delta = duration - ref.clip.duration;
  if (!opts.ripple && next && clipEnd(updated) > next.start) throw new EditError("Not enough room: enable ripple or make space");
  const clips = ref.track.clips.map((c) =>
    c.id === clipId ? updated : opts.ripple && c.start >= clipEnd(ref.clip) ? { ...c, start: c.start + delta } : c,
  );
  return withTrack(tl, ref.trackIndex, clips);
}

/**
 * Sets (or with null removes) a clip's speed ramp. The clip keeps its length;
 * the ramp must not need more source media than the clip has.
 */
export function setSpeedRamp(tl: Timeline, clipId: string, ramp: AnimatableProperty | null): Timeline {
  const ref = findClip(tl, clipId);
  assertUnlocked(ref.track);
  const c = ref.clip;
  if (ramp && c.kind !== "video") throw new EditError("Speed ramps apply to video clips");
  if (ramp && c.reverse) throw new EditError("Speed ramps can't be combined with reverse");
  const clean = ramp && { value: clampSpeed(ramp.value), keyframes: ramp.keyframes.map((k) => ({ ...k, frame: Math.round(k.frame), value: clampSpeed(k.value) })) };
  const next: Clip = { ...c, speedRamp: clean && clean.keyframes.length ? clean : null };
  try {
    checkSource(next, tl.fps);
  } catch {
    throw new EditError("Not enough source media for this speed ramp: lower the speed or shorten the clip");
  }
  return withTrack(tl, ref.trackIndex, ref.track.clips.map((x) => (x.id === clipId ? next : x)));
}

/** Generic property update for non-structural fields (gain, fades, transform, title…). */
export function updateClip(
  tl: Timeline,
  clipId: string,
  patch: Partial<Pick<Clip, "name" | "gainDb" | "muted" | "fadeIn" | "fadeOut" | "crossfadeIn" | "transform" | "title" | "color" | "reverse" | "grade" | "stabilize">>,
): Timeline {
  const ref = findClip(tl, clipId);
  assertUnlocked(ref.track);
  const next = { ...ref.clip, ...patch };
  if (next.reverse && next.speedRamp) throw new EditError("Speed ramps can't be combined with reverse");
  if (next.fadeIn < 0 || next.fadeOut < 0 || next.fadeIn + next.fadeOut > next.duration)
    throw new EditError("Fades must fit within the clip");
  if (next.crossfadeIn > 0) {
    const handleFrames = next.reverse
      ? ((next.sourceDuration - next.sourceIn - sourceSpan(next, tl.fps)) * tl.fps) / next.speed
      : (next.sourceIn * tl.fps) / next.speed;
    if (Number.isFinite(next.sourceDuration) && handleFrames + 1e-6 < next.crossfadeIn)
      throw new EditError(`Crossfade needs ${next.crossfadeIn} frames of handle before the in-point`);
  }
  return replaceClip(tl, ref, next);
}

// ── tracks & markers ─────────────────────────────────────────────────

export function addTrack(tl: Timeline, kind: TrackKind): Timeline {
  const count = tl.tracks.filter((t) => t.kind === kind).length + 1;
  const track = createTrack(kind, `${kind === "video" ? "V" : "A"}${count}`);
  const lastVideo = tl.tracks.map((t) => t.kind).lastIndexOf("video");
  const tracks = tl.tracks.slice();
  if (kind === "video") tracks.splice(lastVideo + 1, 0, track);
  else tracks.push(track);
  return { ...tl, tracks };
}

export function removeTrack(tl: Timeline, trackId: string): Timeline {
  const t = tl.tracks[trackIndex(tl, trackId)]!;
  if (t.clips.length) throw new EditError("Remove the clips on this track first");
  return { ...tl, tracks: tl.tracks.filter((x) => x.id !== trackId) };
}

export function updateTrack(tl: Timeline, trackId: string, patch: Partial<Pick<Track, "name" | "locked" | "disabled" | "gainDb">>): Timeline {
  const ti = trackIndex(tl, trackId);
  const tracks = tl.tracks.slice();
  tracks[ti] = { ...tracks[ti]!, ...patch };
  return { ...tl, tracks };
}

export function addMarker(tl: Timeline, frame: number, label = "", color: Marker["color"] = "mint"): Timeline {
  return { ...tl, markers: [...tl.markers, { id: createId("m"), frame, label, color }].sort((a, b) => a.frame - b.frame) };
}

export function removeMarker(tl: Timeline, markerId: string): Timeline {
  return { ...tl, markers: tl.markers.filter((m) => m.id !== markerId) };
}

// ── snapping & validation ────────────────────────────────────────────

/** Snaps a frame to the nearest edit point (clip edges, markers, playhead, 0) within `threshold`. */
export function snapFrame(
  tl: Timeline,
  frame: number,
  threshold: number,
  opts: { excludeClipIds?: string[]; playhead?: number } = {},
): { frame: number; snapped: boolean } {
  const ex = new Set(opts.excludeClipIds ?? []);
  const points = [0, ...tl.markers.map((m) => m.frame)];
  if (opts.playhead !== undefined) points.push(opts.playhead);
  for (const t of tl.tracks) for (const c of t.clips) if (!ex.has(c.id)) points.push(c.start, clipEnd(c));
  let best = frame;
  let bestD = threshold + 1;
  for (const p of points) {
    const d = Math.abs(p - frame);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return bestD <= threshold ? { frame: best, snapped: true } : { frame, snapped: false };
}

/** Returns a list of integrity problems (empty = valid). Used on load of untrusted documents. */
export function validateTimeline(tl: Timeline): string[] {
  const problems: string[] = [];
  if (!(tl.fps > 0 && tl.fps <= 240)) problems.push("Invalid frame rate");
  if (!(tl.width > 0 && tl.height > 0 && tl.width <= 8192 && tl.height <= 8192)) problems.push("Invalid resolution");
  const ids = new Set<string>();
  for (const t of tl.tracks) {
    const sorted = sortClips(t.clips);
    for (let i = 0; i < sorted.length; i++) {
      const c = sorted[i]!;
      if (ids.has(c.id)) problems.push(`Duplicate clip id ${c.id}`);
      ids.add(c.id);
      if (!Number.isInteger(c.start) || !Number.isInteger(c.duration) || c.duration < 1 || c.start < 0)
        problems.push(`Clip ${c.name} has invalid timing`);
      if (i > 0 && c.start < clipEnd(sorted[i - 1]!)) problems.push(`Clips overlap on track ${t.name}`);
      if ((c.kind === "audio") !== (t.kind === "audio")) problems.push(`Clip ${c.name} is on the wrong track type`);
      try {
        checkSource(c, tl.fps);
      } catch (e) {
        problems.push(`${c.name}: ${(e as Error).message}`);
      }
    }
  }
  return problems;
}
