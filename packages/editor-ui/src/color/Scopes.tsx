import { computeParade, computeVectorscope, computeWaveform, vectorscopeTarget, type PixelSource } from "@forma/color-engine";
import { Tabs } from "@forma/ui";
import { useEffect, useRef, useState } from "react";

export type ScopeKind = "waveform" | "parade" | "vectorscope";

/** Scopes drawn from the actual rendered pixels (sub-sampled for speed). */
export function Scopes({ image, height = 180 }: { image: PixelSource | null; height?: number }) {
  const [kind, setKind] = useState<ScopeKind>("waveform");
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !image) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth || 360;
    c.width = w * dpr;
    c.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#10211F";
    ctx.fillRect(0, 0, w, height);
    const step = Math.max(1, Math.floor(Math.sqrt((image.width * image.height) / 200_000)));
    const plot = (data: Uint32Array, cols: number, max: number, x0: number, width: number, color: [number, number, number]) => {
      const img = ctx.createImageData(cols, 256);
      const norm = Math.log1p(max);
      for (let col = 0; col < cols; col++)
        for (let lvl = 0; lvl < 256; lvl++) {
          const v = data[col * 256 + lvl]!;
          if (!v) continue;
          const a = Math.min(1, Math.log1p(v) / norm) * 255;
          const i = ((255 - lvl) * cols + col) * 4;
          img.data[i] = color[0];
          img.data[i + 1] = color[1];
          img.data[i + 2] = color[2];
          img.data[i + 3] = a;
        }
      const tmp = document.createElement("canvas");
      tmp.width = cols;
      tmp.height = 256;
      tmp.getContext("2d")?.putImageData(img, 0, 0);
      ctx.drawImage(tmp, x0, 0, width, height);
    };
    const grid = () => {
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.font = "9px ui-monospace, monospace";
      for (const p of [0, 25, 50, 75, 100]) {
        const y = height - (p / 100) * height;
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
        ctx.stroke();
        ctx.fillText(String(p), 2, Math.max(9, y - 2));
      }
    };
    if (kind === "waveform") {
      const wf = computeWaveform(image, 256, "luma", step);
      plot(wf.data, wf.columns, wf.max, 0, w, [140, 235, 200]);
      grid();
    } else if (kind === "parade") {
      const p = computeParade(image, 128, step);
      const third = w / 3;
      plot(p.r.data, p.r.columns, p.r.max, 0, third - 2, [255, 90, 80]);
      plot(p.g.data, p.g.columns, p.g.max, third, third - 2, [90, 230, 120]);
      plot(p.b.data, p.b.columns, p.b.max, 2 * third, third - 2, [90, 150, 255]);
      grid();
    } else {
      const s = Math.min(w, height);
      const v = computeVectorscope(image, 256, step);
      const img = ctx.createImageData(256, 256);
      const norm = Math.log1p(v.max);
      for (let i = 0; i < v.data.length; i++) {
        const n = v.data[i]!;
        if (!n) continue;
        const a = Math.min(1, Math.log1p(n) / norm);
        img.data[i * 4] = 140;
        img.data[i * 4 + 1] = 235;
        img.data[i * 4 + 2] = 200;
        img.data[i * 4 + 3] = a * 255;
      }
      const tmp = document.createElement("canvas");
      tmp.width = tmp.height = 256;
      tmp.getContext("2d")?.putImageData(img, 0, 0);
      const x0 = (w - s) / 2;
      ctx.strokeStyle = "rgba(255,255,255,0.15)";
      ctx.beginPath();
      ctx.arc(x0 + s / 2, s / 2, s / 2 - 1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.drawImage(tmp, x0, 0, s, s);
      // 75% colour bar targets and the skin-tone line
      const targets: Array<[string, [number, number, number]]> = [["R", [0.75, 0, 0]], ["Mg", [0.75, 0, 0.75]], ["B", [0, 0, 0.75]], ["Cy", [0, 0.75, 0.75]], ["G", [0, 0.75, 0]], ["Yl", [0.75, 0.75, 0]]];
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      for (const [name, rgb] of targets) {
        const p = vectorscopeTarget(rgb, 256);
        const x = x0 + (p.x / 256) * s, y = (p.y / 256) * s;
        ctx.strokeRect(x - 4, y - 4, 8, 8);
        ctx.fillText(name, x + 6, y + 3);
      }
      const skin = vectorscopeTarget([0.8, 0.6, 0.5], 256);
      ctx.strokeStyle = "rgba(255,200,150,0.5)";
      ctx.beginPath();
      ctx.moveTo(x0 + s / 2, s / 2);
      const dx = skin.x - 128, dy = skin.y - 128, k = 128 / Math.hypot(dx, dy);
      ctx.lineTo(x0 + ((128 + dx * k) / 256) * s, ((128 + dy * k) / 256) * s);
      ctx.stroke();
    }
  }, [image, kind, height]);
  return (
    <div>
      <Tabs label="Scope" size="sm" className="mb-2" value={kind} onChange={setKind}
        items={[{ id: "waveform", label: "Waveform" }, { id: "parade", label: "RGB parade" }, { id: "vectorscope", label: "Vectorscope" }]} />
      <canvas ref={ref} className="block w-full rounded-sm" style={{ height }} role="img" aria-label={`${kind === "parade" ? "RGB parade" : kind[0]!.toUpperCase() + kind.slice(1)} of the graded image`} />
    </div>
  );
}
