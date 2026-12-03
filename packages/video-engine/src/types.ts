import type { ColorGrade } from "@forma/color-engine";

/**
 * Timeline data model. All timeline positions are integer FRAMES at the
 * sequence frame rate (frame-accurate editing; no float drift). Source
 * in-points are SECONDS of source media (sources may have other frame rates).
 */
export type ClipKind = "video" | "audio" | "image" | "title" | "color";
export type TrackKind = "video" | "audio";

export interface Easing {
  /** "bezier" uses cubic-bezier control points (graph editor). */
  type: "linear" | "hold" | "easeIn" | "easeOut" | "easeInOut" | "bezier";
  bezier?: [number, number, number, number];
}

export interface Keyframe {
  /** Frame offset from the clip's start. */
  frame: number;
  value: number;
  easing: Easing;
}

export interface AnimatableProperty {
  value: number;
  keyframes: Keyframe[];
}

export interface Transform {
  /** Offset from centre in output pixels. */
  x: AnimatableProperty;
  y: AnimatableProperty;
  scale: AnimatableProperty; // 1 = fit
  rotation: AnimatableProperty; // degrees
  opacity: AnimatableProperty; // 0–1
}

export interface TitleStyle {
  text: string;
  fontFamily: string;
  fontSize: number; // px at sequence resolution
  color: string; // #RRGGBB
  /** Normalised position of the text centre (0–1). */
  x: number;
  y: number;
}

export interface Clip {
  id: string;
  kind: ClipKind;
  name: string;
  /** Media asset id (video/audio/image). Null for title/colour generators. */
  assetId: string | null;
  /** Timeline start frame. */
  start: number;
  /** Length on the timeline in frames (after speed). */
  duration: number;
  /** Source in-point, seconds. */
  sourceIn: number;
  /** Total length of the source media in seconds (Infinity for stills/generators). */
  sourceDuration: number;
  speed: number; // 0.1–16
  reverse: boolean;
  transform: Transform;
  /** Audio gain in dB (audio and video-with-audio clips). */
  gainDb: number;
  muted: boolean;
  /** Fade in/out in frames (video opacity and audio). */
  fadeIn: number;
  fadeOut: number;
  /** Crossfade from the previous clip on the same track, in frames. Uses this clip's head handle. */
  crossfadeIn: number;
  title?: TitleStyle;
  color?: string;
  /** Clips sharing a linkId move/trim together (A/V sync). */
  linkId?: string;
  /** Colour grade for video/image clips (FORMA Color); rendered via a baked 3D LUT. */
  grade?: ColorGrade | null;
  /**
   * Speed ramp (time remapping): speed over clip-local timeline frames, eased
   * between keyframes. When set it replaces `speed`; the clip keeps its length
   * and plays as much source as the ramp consumes. Not combinable with reverse.
   */
  speedRamp?: AnimatableProperty | null;
  /** Video stabilisation (two-pass vidstab on export). `smoothing` = frames each side, 1–60. */
  stabilize?: { smoothing: number } | null;
}

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  clips: Clip[]; // sorted by start, non-overlapping
  locked: boolean;
  /** video: hidden; audio: muted */
  disabled: boolean;
  gainDb: number;
}

export interface Marker {
  id: string;
  frame: number;
  label: string;
  color: "mint" | "teal" | "amber" | "red" | "blue";
}

export interface Timeline {
  id: string;
  name: string;
  fps: number;
  width: number;
  height: number;
  sampleRate: number;
  /** Video tracks ordered bottom (index 0) → top. Audio tracks follow. */
  tracks: Track[];
  markers: Marker[];
  /** Subtitles / closed captions (optional: older timelines have none). */
  captions?: CaptionTrack | null;
}

export interface CaptionCue {
  id: string;
  /** Timeline frames, end exclusive. */
  start: number;
  end: number;
  text: string;
}

export interface CaptionStyle {
  /** Text height as a fraction of the frame height. */
  size: number;
  position: "bottom" | "top";
  color: string; // #RRGGBB
  /** Dark box behind the text for legibility. */
  box: boolean;
}

export interface CaptionTrack {
  cues: CaptionCue[]; // sorted by start
  style: CaptionStyle;
  /** Burn the captions into rendered video. */
  burnIn: boolean;
  /** BCP-47 language tag for sidecar files (e.g. "en", "ta"). */
  language: string;
}

export class EditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EditError";
  }
}
