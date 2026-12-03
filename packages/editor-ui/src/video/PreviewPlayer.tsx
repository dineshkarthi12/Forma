import { bakeLut3D, compileGrade, isNeutralGrade, normalizeGrade } from "@forma/color-engine";
import { cuesAt, resolveAudioFrame, resolveVideoFrame, speedAt, type Timeline } from "@forma/video-engine";
import { LutGL } from "./lut-gl";
import { useEffect, useReducer, useRef } from "react";

export interface PlayableAsset {
  id: string;
  name: string;
  kind: "VIDEO" | "IMAGE" | "AUDIO";
  /** Browser-playable URL: proxy for video, preview for images, original for audio. */
  url: string | null;
  durationSec?: number;
  hasAudio?: boolean;
  thumbnailUrl?: string | null;
}

/**
 * Canvas preview that composites the timeline at the playhead using the same
 * frame resolution as the renderer. Media elements are pooled per asset.
 * Limitation: reversed clips preview as stills while playing (export is exact).
 */
/**
 * Draws the captions active at `frame`, styled like the FFmpeg burn-in
 * (Inter Bold, 62% black box, 6% margin, sized from the frame height).
 */
export function drawCaptions(ctx: CanvasRenderingContext2D, W: number, H: number, timeline: Timeline, frame: number) {
  const track = timeline.captions;
  const cues = cuesAt(track, frame);
  if (!track || !cues.length) return;
  const st = track.style;
  const size = st.size * H;
  const pad = size * 0.18, lineH = size * 1.2, margin = H * 0.06;
  ctx.save();
  ctx.font = `700 ${size}px Inter, "Inter Variable", system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = cues.flatMap((c) => c.text.trim().split("\n"));
  const blockH = lines.length * lineH;
  let y = st.position === "top" ? margin + lineH / 2 : H - margin - blockH + lineH / 2;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    if (st.box) {
      ctx.fillStyle = "rgba(0,0,0,0.62)";
      ctx.fillRect(W / 2 - w / 2 - pad, y - lineH / 2, w + pad * 2, lineH);
    } else {
      ctx.lineWidth = Math.max(1, size * 0.12);
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      ctx.strokeText(line, W / 2, y);
    }
    ctx.fillStyle = st.color;
    ctx.fillText(line, W / 2, y);
    y += lineH;
  }
  ctx.restore();
}

export function PreviewPlayer({ timeline, frame, playing, assets }: { timeline: Timeline; frame: number; playing: boolean; assets: PlayableAsset[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pool = useRef(new Map<string, HTMLVideoElement | HTMLImageElement>());
  const assetMap = useRef(new Map<string, PlayableAsset>());
  // Media decodes asynchronously: repaint when a seek lands or a frame/image loads.
  const [, repaint] = useReducer((x: number) => x + 1, 0);
  // GPU grading pass (created lazily; null = WebGL2 unavailable → ungraded preview).
  const gl = useRef<LutGL | null | undefined>(undefined);
  const luts = useRef(new Map<string, ReturnType<typeof bakeLut3D>>());
  assetMap.current = new Map(assets.map((a) => [a.id, a]));

  const element = (assetId: string) => {
    let el = pool.current.get(assetId);
    const a = assetMap.current.get(assetId);
    if (!el && a?.url) {
      if (a.kind === "IMAGE") {
        el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => repaint();
        el.src = a.url;
      } else {
        const v = document.createElement("video");
        v.crossOrigin = "anonymous";
        v.preload = "auto";
        v.playsInline = true;
        v.addEventListener("seeked", () => repaint());
        v.addEventListener("loadeddata", () => repaint());
        v.src = a.url;
        el = v;
      }
      pool.current.set(assetId, el);
    }
    return el;
  };

  useEffect(() => () => {
    for (const el of pool.current.values()) if (el instanceof HTMLVideoElement) { el.pause(); el.removeAttribute("src"); el.load(); }
    pool.current.clear();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    const layers = resolveVideoFrame(timeline, frame);
    const audio = resolveAudioFrame(timeline, frame);
    const active = new Set<HTMLVideoElement>();

    // sync media elements
    const sync = (assetId: string, t: number, speed: number, gain: number | null) => {
      const el = element(assetId);
      if (!(el instanceof HTMLVideoElement)) return el;
      active.add(el);
      el.muted = gain === null;
      if (gain !== null) el.volume = Math.max(0, Math.min(1, gain));
      el.playbackRate = Math.max(0.25, Math.min(4, speed));
      const drift = Math.abs(el.currentTime - t);
      if (playing) {
        if (drift > 0.25) el.currentTime = t;
        if (el.paused) void el.play().catch(() => undefined);
      } else {
        if (!el.paused) el.pause();
        if (drift > 1 / 60) el.currentTime = t;
      }
      return el;
    };
    const audioGain = new Map(audio.map((a) => [a.clip.assetId, a.gain]));
    for (const a of audio) if (a.clip.assetId && !layers.some((l) => l.clip.assetId === a.clip.assetId)) sync(a.clip.assetId, a.sourceTime, a.clip.speed, a.gain);

    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, c.width, c.height);
    const k = c.width / timeline.width;
    for (const l of layers) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, l.opacity));
      ctx.translate(c.width / 2 + l.x * k, c.height / 2 + l.y * k);
      ctx.rotate((l.rotation * Math.PI) / 180);
      if (l.clip.kind === "color") {
        ctx.fillStyle = l.clip.color ?? "#000";
        ctx.fillRect(-c.width / 2, -c.height / 2, c.width, c.height);
      } else if (l.clip.kind === "title" && l.clip.title) {
        const t = l.clip.title;
        ctx.fillStyle = t.color;
        ctx.font = `600 ${t.fontSize * k * l.scale}px ${t.fontFamily}, Inter, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(t.text, (t.x - 0.5) * c.width, (t.y - 0.5) * c.height);
      } else if (l.clip.assetId) {
        const el = sync(l.clip.assetId, l.sourceTime, l.clip.reverse ? 1 : speedAt(l.clip, frame - l.clip.start), l.clip.muted ? null : audioGain.get(l.clip.assetId) ?? null);
        const w = el instanceof HTMLVideoElement ? el.videoWidth : el?.naturalWidth ?? 0;
        const h = el instanceof HTMLVideoElement ? el.videoHeight : el?.naturalHeight ?? 0;
        if (el && w && h) {
          const fit = Math.min(c.width / w, c.height / h) * l.scale;
          let frame: CanvasImageSource = el;
          const g = l.clip.grade ? normalizeGrade(l.clip.grade) : null;
          if (g && !isNeutralGrade(g)) {
            if (gl.current === undefined) gl.current = LutGL.create();
            if (gl.current) {
              const key = JSON.stringify(g);
              let lut = luts.current.get(key);
              if (!lut) {
                lut = bakeLut3D(compileGrade(g), 33);
                luts.current.set(key, lut);
                if (luts.current.size > 32) luts.current.delete(luts.current.keys().next().value!);
              }
              gl.current.setLut(key, lut);
              const dw = Math.max(1, Math.round(w * fit)), dh = Math.max(1, Math.round(h * fit));
              frame = gl.current.draw(el, dw, dh);
            }
          }
          ctx.drawImage(frame, (-w * fit) / 2, (-h * fit) / 2, w * fit, h * fit);
        }
      }
      ctx.restore();
    }
    drawCaptions(ctx, c.width, c.height, timeline, frame);
    for (const el of pool.current.values()) if (el instanceof HTMLVideoElement && !active.has(el) && !el.paused) el.pause();
  });

  return (
    <canvas ref={canvas} width={960} height={Math.round((960 * timeline.height) / timeline.width)}
      className="block max-h-full max-w-full bg-black shadow-md" style={{ aspectRatio: `${timeline.width} / ${timeline.height}` }} aria-label="Timeline preview" />
  );
}
