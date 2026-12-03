import { createId } from "./ops";
import { EditError, type CaptionCue, type CaptionStyle, type CaptionTrack, type Timeline } from "./types";

export const DEFAULT_CAPTION_STYLE: CaptionStyle = { size: 0.05, position: "bottom", color: "#FFFFFF", box: true };
export const MAX_CUES = 5000;
const MAX_TEXT = 500;

export function createCaptionTrack(language = "en"): CaptionTrack {
  return { cues: [], style: { ...DEFAULT_CAPTION_STYLE }, burnIn: true, language };
}

const sortCues = (cues: CaptionCue[]) => [...cues].sort((a, b) => a.start - b.start || a.end - b.end);

function cleanCue(c: CaptionCue): CaptionCue {
  const start = Math.max(0, Math.round(c.start));
  const end = Math.max(start + 1, Math.round(c.end));
  return { id: c.id, start, end, text: c.text.slice(0, MAX_TEXT) };
}

/** Replaces the timeline's caption track (cues sorted and validated). */
export function setCaptions(tl: Timeline, track: CaptionTrack | null): Timeline {
  if (!track) return { ...tl, captions: null };
  if (track.cues.length > MAX_CUES) throw new EditError(`Captions are limited to ${MAX_CUES} cues`);
  return { ...tl, captions: { ...track, cues: sortCues(track.cues.map(cleanCue)) } };
}

/** Adds a cue; duration defaults to 2 s and stops at the next cue. */
export function addCue(tl: Timeline, frame: number, text = "", durationFrames?: number): { timeline: Timeline; cue: CaptionCue } {
  const track = tl.captions ?? createCaptionTrack();
  const next = track.cues.find((c) => c.start > frame);
  const dur = durationFrames ?? Math.round(tl.fps * 2);
  const end = Math.max(frame + 1, next ? Math.min(frame + dur, next.start) : frame + dur);
  const cue: CaptionCue = { id: createId("cue"), start: Math.max(0, Math.round(frame)), end, text };
  return { timeline: setCaptions(tl, { ...track, cues: [...track.cues, cue] }), cue };
}

export function updateCue(tl: Timeline, id: string, patch: Partial<Omit<CaptionCue, "id">>): Timeline {
  const track = tl.captions;
  if (!track || !track.cues.some((c) => c.id === id)) throw new EditError("Caption not found");
  return setCaptions(tl, { ...track, cues: track.cues.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
}

export function removeCue(tl: Timeline, id: string): Timeline {
  const track = tl.captions;
  if (!track) return tl;
  return setCaptions(tl, { ...track, cues: track.cues.filter((c) => c.id !== id) });
}

/** Cues visible at a frame (end exclusive). */
export function cuesAt(track: CaptionTrack | null | undefined, frame: number): CaptionCue[] {
  return track ? track.cues.filter((c) => frame >= c.start && frame < c.end && c.text.trim()) : [];
}

// ── SRT / WebVTT ─────────────────────────────────────────────────────

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
function stamp(frame: number, fps: number, sep: "," | "."): string {
  const ms = Math.round((frame / fps) * 1000);
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${sep}${pad(ms % 1000, 3)}`;
}

export function formatSrt(track: CaptionTrack, fps: number): string {
  return track.cues.filter((c) => c.text.trim()).map((c, i) => `${i + 1}\n${stamp(c.start, fps, ",")} --> ${stamp(c.end, fps, ",")}\n${c.text.trim()}\n`).join("\n");
}

export function formatVtt(track: CaptionTrack, fps: number): string {
  const body = track.cues.filter((c) => c.text.trim()).map((c) => `${stamp(c.start, fps, ".")} --> ${stamp(c.end, fps, ".")}\n${c.text.trim().replace(/-->/g, "->")}\n`).join("\n");
  return `WEBVTT${track.language ? `\nLanguage: ${track.language}` : ""}\n\n${body}`;
}

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
function toFrame(t: string, fps: number): number {
  const m = TIME.exec(t);
  if (!m) throw new EditError(`Invalid timestamp "${t}"`);
  const sec = Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]!.padEnd(3, "0")) / 1000;
  return Math.round(sec * fps);
}

/** Parses SRT or WebVTT into cues at the timeline's frame rate. Formatting tags are stripped. */
export function parseSubtitles(text: string, fps: number): CaptionCue[] {
  const blocks = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/);
  const cues: CaptionCue[] = [];
  for (const b of blocks) {
    const lines = b.split("\n").filter((l) => l.length > 0);
    const ti = lines.findIndex((l) => l.includes("-->"));
    if (ti < 0) continue;
    const [a, rest] = lines[ti]!.split("-->");
    const start = toFrame(a!, fps), end = toFrame(rest!.trim().split(/\s+/)[0]!, fps);
    const body = lines.slice(ti + 1).join("\n").replace(/<[^>]+>/g, "").replace(/\{\\[^}]*\}/g, "").trim();
    if (!body || end <= start) continue;
    cues.push({ id: createId("cue"), start, end, text: body.slice(0, MAX_TEXT) });
    if (cues.length >= MAX_CUES) break;
  }
  if (!cues.length) throw new EditError("No captions found in this file (expected SRT or WebVTT)");
  return sortCues(cues);
}

// ── burn-in (ASS for FFmpeg's libass) ────────────────────────────────

function assTime(frame: number, fps: number): string {
  const cs = Math.max(0, Math.round((frame / fps) * 100));
  return `${Math.floor(cs / 360000)}:${pad(Math.floor(cs / 6000) % 60)}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
}
const assColour = (hex: string, alpha = 0) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex) ?? ["", "FF", "FF", "FF"];
  return `&H${alpha.toString(16).toUpperCase().padStart(2, "0")}${m[3]!.toUpperCase()}${m[2]!.toUpperCase()}${m[1]!.toUpperCase()}`;
};

/**
 * Advanced SubStation script for burning captions into a render of
 * [inFrame, outFrame). Sized in the sequence's own pixels (PlayRes), using
 * the bundled Inter Bold so the render matches the editor preview.
 */
export function captionsToAss(tl: Timeline, inFrame: number, outFrame: number, fontName = "Inter"): string | null {
  const track = tl.captions;
  if (!track || !track.burnIn) return null;
  const cues = track.cues.filter((c) => c.text.trim() && c.end > inFrame && c.start < outFrame);
  if (!cues.length) return null;
  const st = track.style;
  const size = Math.max(8, Math.round(st.size * tl.height));
  const margin = Math.round(tl.height * 0.06);
  const style = [
    // With BorderStyle 3 libass fills the box with OutlineColour: 0x60 alpha ≈ 62% opaque black (matches the preview).
    "Default", fontName, size, assColour(st.color), assColour(st.color), st.box ? "&H60000000" : "&H00000000", "&H80000000",
    -1, 0, 0, 0, 100, 100, 0, 0, st.box ? 3 : 1, st.box ? Math.round(size * 0.18) : Math.max(1, Math.round(size * 0.06)), st.box ? 0 : Math.round(size * 0.05),
    st.position === "top" ? 8 : 2, Math.round(tl.width * 0.05), Math.round(tl.width * 0.05), margin, 1,
  ].join(",");
  const events = cues.map((c) =>
    `Dialogue: 0,${assTime(Math.max(c.start, inFrame) - inFrame, tl.fps)},${assTime(Math.min(c.end, outFrame) - inFrame, tl.fps)},Default,,0,0,0,,${c.text.trim().replace(/\\/g, "\\\\").replace(/[{}]/g, "").replace(/\n/g, "\\N")}`);
  return [
    "[Script Info]", "ScriptType: v4.00+", `PlayResX: ${tl.width}`, `PlayResY: ${tl.height}`, "WrapStyle: 0", "ScaledBorderAndShadow: yes", "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: ${style}`, "",
    "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events, "",
  ].join("\n");
}

/** Validates an untrusted caption track (from a saved document). */
export function normalizeCaptions(raw: unknown): CaptionTrack | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<CaptionTrack>;
  const st = { ...DEFAULT_CAPTION_STYLE, ...(r.style ?? {}) };
  const cues = (Array.isArray(r.cues) ? r.cues : []).slice(0, MAX_CUES)
    .filter((c): c is CaptionCue => !!c && typeof c === "object" && typeof (c as CaptionCue).text === "string" && Number.isFinite((c as CaptionCue).start) && Number.isFinite((c as CaptionCue).end))
    .map((c) => cleanCue({ id: typeof c.id === "string" ? c.id.slice(0, 40) : createId("cue"), start: c.start, end: c.end, text: c.text }));
  return {
    cues: sortCues(cues),
    style: {
      size: Math.min(0.2, Math.max(0.02, Number(st.size) || DEFAULT_CAPTION_STYLE.size)),
      position: st.position === "top" ? "top" : "bottom",
      color: /^#[0-9a-f]{6}$/i.test(String(st.color)) ? String(st.color).toUpperCase() : "#FFFFFF",
      box: st.box !== false,
    },
    burnIn: r.burnIn !== false,
    language: typeof r.language === "string" && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(r.language) ? r.language : "en",
  };
}
