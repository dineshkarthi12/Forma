import { computeHistogram } from "@forma/color-engine";
import { useEffect, useRef } from "react";

/** RGB + luma histogram computed from the rendered pixels (not decorative). */
export function Histogram({ image, height = 96 }: { image: { width: number; height: number; data: Uint8ClampedArray } | null; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const clip = useRef<{ lo: number; hi: number }>({ lo: 0, hi: 0 });
  useEffect(() => {
    const c = ref.current;
    if (!c || !image) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    c.width = w * dpr;
    c.height = height * dpr;
    const ctx = c.getContext("2d")!;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, height);
    const h = computeHistogram(image, Math.max(1, Math.floor(Math.sqrt((image.width * image.height) / 250_000))));
    clip.current = { lo: h.clippedShadows, hi: h.clippedHighlights };
    let max = 1;
    for (const ch of [h.r, h.g, h.b]) for (let i = 2; i < 254; i++) max = Math.max(max, ch[i]!);
    const draw = (bins: Uint32Array, color: string) => {
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let i = 0; i < 256; i++) ctx.lineTo((i / 255) * w, height - Math.min(1, bins[i]! / max) * (height - 4));
      ctx.lineTo(w, height);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    ctx.globalCompositeOperation = "multiply";
    draw(h.r, "rgba(225, 80, 70, 0.55)");
    draw(h.g, "rgba(70, 175, 110, 0.55)");
    draw(h.b, "rgba(70, 120, 215, 0.55)");
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "rgba(36,44,43,0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 256; i++) {
      const y = height - Math.min(1, h.luma[i]! / max) * (height - 4);
      if (i === 0) ctx.moveTo(0, y);
      else ctx.lineTo((i / 255) * w, y);
    }
    ctx.stroke();
  }, [image, height]);
  return (
    <figure className="m-0">
      <canvas ref={ref} className="block w-full rounded-sm bg-surface2" style={{ height }} role="img" aria-label="Histogram of the edited image" />
    </figure>
  );
}
