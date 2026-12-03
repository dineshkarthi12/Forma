import { EMBEDDED_FONTS } from "./fonts.generated";
import { CoverageRaster, ellipsePoly, rectPoly, segmentPoly, type Poly } from "./raster";
import { flattenContours, parseTrueType, type ParsedFont } from "./ttf";
import { OVERLAY_FONTS, type OverlayFont, type OverlayItem, type ShapeOverlay, type TextOverlay } from "./types";

// ── fonts ────────────────────────────────────────────────────────────

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function base64(s: string): Uint8Array {
  const lut = new Uint8Array(128);
  for (let i = 0; i < 64; i++) lut[B64.charCodeAt(i)] = i;
  const clean = s.replace(/=+$/, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (lut[clean.charCodeAt(i)]! << 18) | (lut[clean.charCodeAt(i + 1)]! << 12) | ((lut[clean.charCodeAt(i + 2)] ?? 0) << 6) | (lut[clean.charCodeAt(i + 3)] ?? 0);
    out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

/** Raw TrueType bytes of an embedded font (e.g. for FFmpeg/libass caption burn-in). */
export function embeddedFontBytes(key: OverlayFont): Uint8Array {
  return base64((EMBEDDED_FONTS[key] ?? EMBEDDED_FONTS.inter!).ttf);
}

const fonts = new Map<OverlayFont, ParsedFont>();
/** Parsed embedded font (lazy; parsed once per process). */
export function overlayFont(key: OverlayFont): ParsedFont {
  let f = fonts.get(key);
  if (!f) {
    const e = EMBEDDED_FONTS[key] ?? EMBEDDED_FONTS.inter!;
    f = parseTrueType(base64(e.ttf), e.kern);
    fonts.set(key, f);
  }
  return f;
}
export const OVERLAY_FONT_LABELS: Record<OverlayFont, string> = {
  inter: "Inter", "inter-bold": "Inter Bold", playfair: "Playfair Display", mono: "JetBrains Mono", tamil: "Noto Sans Tamil", "tamil-bold": "Noto Sans Tamil Bold",
};

/** Where characters missing from a font are taken from (Tamil ↔ Latin). */
const FALLBACK: Record<OverlayFont, OverlayFont> = {
  inter: "tamil", "inter-bold": "tamil-bold", playfair: "tamil-bold", mono: "tamil", tamil: "inter", "tamil-bold": "inter-bold",
};
/** Fonts whose runs need OpenType shaping (complex scripts). */
const SHAPED_FONTS = new Set<OverlayFont>(["tamil", "tamil-bold"]);

/** Shaped glyphs in font units, relative to the run start (y up). */
export interface ShapedRun { glyphs: Array<{ glyph: number; x: number; y: number }>; advance: number }
export type TextShaper = (font: OverlayFont, text: string) => ShapedRun;
// Shared through globalThis so the separately bundled shaping entry and the core engine see one registry.
const SHAPER = Symbol.for("forma.image-engine.textShaper");
const registry = globalThis as unknown as Record<symbol, TextShaper | null | undefined>;
/**
 * Installs a complex-script shaper (HarfBuzz, see `@forma/image-engine/shaping`).
 * Without one, Tamil and similar scripts render glyph-by-glyph (legible but
 * without conjuncts and vowel-sign reordering).
 */
export function setTextShaper(s: TextShaper | null): void {
  registry[SHAPER] = s;
}
export const textShapingAvailable = () => !!registry[SHAPER];

// ── layout ───────────────────────────────────────────────────────────

export interface TextLayout {
  /** Box size in px. */
  width: number;
  height: number;
  /** Box top-left relative to the anchor (before rotation), px. */
  left: number;
  top: number;
  /** Glyphs with their own font and scale (runs may fall back to another font). */
  glyphs: Array<{ glyph: number; x: number; baseline: number; font: ParsedFont; scale: number }>;
  scale: number;
  font: ParsedFont;
}

type Run = { key: OverlayFont; text: string };
/** Splits a line into runs by which font has the characters (chosen font first, then its fallback). */
function fontRuns(line: string, key: OverlayFont): Run[] {
  const primary = overlayFont(key), alt = FALLBACK[key], altFont = overlayFont(alt);
  const runs: Run[] = [];
  for (const ch of Array.from(line)) {
    const cp = ch.codePointAt(0)!;
    const prev = runs[runs.length - 1];
    // Whitespace and marks join the current run, so clusters never split.
    const join = prev && (/\s/.test(ch) || (cp >= 0x0300 && cp <= 0x036f) || (cp >= 0x0b82 && cp <= 0x0bcd && prev.key === alt));
    const k = join ? prev.key : primary.glyphIndex(cp) || !altFont.glyphIndex(cp) ? key : alt;
    if (prev && prev.key === k) prev.text += ch;
    else runs.push({ key: k, text: ch });
  }
  return runs;
}

/** Lays out a text overlay for an output whose short edge is `S` px. */
export function layoutText(t: TextOverlay, S: number): TextLayout {
  const font = overlayFont(t.font);
  const size = t.size * S;
  const scale = size / font.unitsPerEm;
  const lines = t.text.split("\n");
  const adv = t.lineHeight * size;
  const lineGlyphs = lines.map((line) => {
    const gs: Array<{ glyph: number; x: number; y: number; font: ParsedFont; scale: number }> = [];
    let pen = 0;
    let prevCp = -1;
    for (const run of fontRuns(line, t.font)) {
      const rf = overlayFont(run.key);
      const rs = size / rf.unitsPerEm;
      const shaper = registry[SHAPER];
      if (SHAPED_FONTS.has(run.key) && shaper) {
        if (gs.length) pen += t.letterSpacing * size;
        const shaped = shaper(run.key, run.text);
        for (const g of shaped.glyphs) gs.push({ glyph: g.glyph, x: pen + g.x * rs, y: -g.y * rs, font: rf, scale: rs });
        pen += shaped.advance * rs;
        prevCp = -1;
        continue;
      }
      for (const ch of Array.from(run.text)) {
        const cp = ch.codePointAt(0)!;
        const g = rf.glyphIndex(cp);
        if (gs.length) pen += (prevCp >= 0 && run.key === t.font ? rf.kerning(prevCp, cp) * rs : 0) + t.letterSpacing * size;
        gs.push({ glyph: g, x: pen, y: 0, font: rf, scale: rs });
        pen += rf.advance(g) * rs;
        prevCp = cp;
      }
    }
    return { gs, width: pen };
  });
  const width = Math.max(0, ...lineGlyphs.map((l) => l.width));
  const lineBox = (font.ascender - font.descender) * scale;
  const height = Math.max(lineBox, (lines.length - 1) * adv + lineBox);
  const left = t.align === "left" ? 0 : t.align === "center" ? -width / 2 : -width;
  const top = -height / 2;
  const glyphs: TextLayout["glyphs"] = [];
  lineGlyphs.forEach((l, i) => {
    const off = t.align === "left" ? 0 : t.align === "center" ? (width - l.width) / 2 : width - l.width;
    const baseline = top + font.ascender * scale + i * adv;
    for (const g of l.gs) glyphs.push({ glyph: g.glyph, x: left + off + g.x, baseline: baseline + g.y, font: g.font, scale: g.scale });
  });
  return { width, height, left, top, glyphs, scale, font };
}

/** Item bounds in output px: centre, size and rotation (for selection boxes and hit testing). */
export function overlayBounds(item: OverlayItem, outW: number, outH: number): { cx: number; cy: number; w: number; h: number; rotation: number } {
  const S = Math.min(outW, outH);
  const ax = item.x * outW, ay = item.y * outH;
  if (item.type === "text") {
    const l = layoutText(item, S);
    const lx = l.left + l.width / 2, ly = l.top + l.height / 2;
    const r = (item.rotation * Math.PI) / 180;
    return { cx: ax + lx * Math.cos(r) - ly * Math.sin(r), cy: ay + lx * Math.sin(r) + ly * Math.cos(r), w: l.width, h: l.height, rotation: item.rotation };
  }
  if (item.type === "line" || item.type === "arrow") {
    const bx = item.x2 * outW, by = item.y2 * outH;
    return { cx: (ax + bx) / 2, cy: (ay + by) / 2, w: Math.hypot(bx - ax, by - ay), h: Math.max(1, item.strokeWidth * S), rotation: (Math.atan2(by - ay, bx - ax) * 180) / Math.PI };
  }
  return { cx: ax, cy: ay, w: item.w * S, h: item.h * S, rotation: item.rotation };
}

// ── rasterising ──────────────────────────────────────────────────────

function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1]!, 16) : 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

interface Paint { polys: Poly[]; color: [number, number, number]; alpha: number; blur?: number }

function textPaints(t: TextOverlay, outW: number, outH: number): Paint[] {
  const S = Math.min(outW, outH);
  const l = layoutText(t, S);
  const r = (t.rotation * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const ax = t.x * outW, ay = t.y * outH;
  const polys: Poly[] = [];
  for (const g of l.glyphs) {
    const cs = g.font.contours(g.glyph);
    if (!cs.length) continue;
    polys.push(...flattenContours(cs, (fx, fy) => {
      const lx = g.x + fx * g.scale, ly = g.baseline - fy * g.scale;
      return [ax + lx * c - ly * s, ay + lx * s + ly * c];
    }));
  }
  const paints: Paint[] = [];
  if (t.shadow.enabled && t.shadow.opacity > 0) {
    const dx = t.shadow.dx * S, dy = t.shadow.dy * S;
    paints.push({ polys: polys.map((p) => p.map(([x, y]) => [x + dx, y + dy] as [number, number])), color: hexRgb(t.shadow.color), alpha: t.shadow.opacity * t.opacity, blur: t.shadow.blur * S });
  }
  paints.push({ polys, color: hexRgb(t.color), alpha: t.opacity });
  return paints;
}

function shapePaints(sh: ShapeOverlay, outW: number, outH: number): Paint[] {
  const S = Math.min(outW, outH);
  const cx = sh.x * outW, cy = sh.y * outH;
  const sw = sh.strokeWidth * S;
  const rot = (sh.rotation * Math.PI) / 180;
  const paints: Paint[] = [];
  if (sh.type === "line" || sh.type === "arrow") {
    if (!sh.stroke) return paints;
    const x1 = sh.x2 * outW, y1 = sh.y2 * outH;
    const len = Math.hypot(x1 - cx, y1 - cy) || 1;
    const ux = (x1 - cx) / len, uy = (y1 - cy) / len;
    const polys: Poly[] = [];
    if (sh.type === "arrow") {
      const head = Math.min(len * 0.6, Math.max(sw * 4, 6));
      const bx = x1 - ux * head, by = y1 - uy * head;
      polys.push(segmentPoly(cx, cy, bx + ux * 0.5, by + uy * 0.5, sw));
      const hw = Math.max(sw * 2.4, 5);
      polys.push([[x1, y1], [bx - uy * hw, by + ux * hw], [bx + uy * hw, by - ux * hw]]);
      // Consistent winding so the overlap adds, not cancels.
      if (orient(polys[1]!) !== orient(polys[0]!)) polys[1]!.reverse();
    } else polys.push(segmentPoly(cx, cy, x1, y1, sw));
    paints.push({ polys, color: hexRgb(sh.stroke), alpha: sh.opacity });
    return paints;
  }
  const w = sh.w * S, h = sh.h * S, rad = sh.radius * S;
  const shape = (ww: number, hh: number, rr: number, rev: boolean) =>
    sh.type === "ellipse" ? ellipsePoly(cx, cy, ww / 2, hh / 2, rot, rev) : rectPoly(cx, cy, ww, hh, rr, rot, rev);
  if (sh.fill) paints.push({ polys: [shape(w, h, rad, false)], color: hexRgb(sh.fill), alpha: sh.opacity });
  if (sh.stroke && sw > 0) {
    const outer = shape(w + sw, h + sw, rad + sw / 2, false);
    const iw = w - sw, ih = h - sw;
    const polys: Poly[] = [outer];
    if (iw > 0 && ih > 0) {
      const inner = shape(iw, ih, Math.max(0, rad - sw / 2), false);
      if (orient(inner) === orient(outer)) inner.reverse();
      polys.push(inner);
    }
    paints.push({ polys, color: hexRgb(sh.stroke), alpha: sh.opacity });
  }
  return paints;
}

function orient(p: Poly): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const [x0, y0] = p[i]!, [x1, y1] = p[(i + 1) % p.length]!; a += x0 * y1 - x1 * y0; }
  return Math.sign(a);
}

/** Box blur (3 passes ≈ Gaussian) of a coverage buffer, in place. */
function blur(cov: Float32Array, w: number, h: number, radius: number) {
  const r = Math.max(1, Math.round(radius / 1.7));
  const tmp = new Float32Array(cov.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let x = -r; x <= r; x++) s += cov[y * w + Math.min(w - 1, Math.max(0, x))]!;
      for (let x = 0; x < w; x++) {
        tmp[y * w + x] = s / (2 * r + 1);
        s += cov[y * w + Math.min(w - 1, x + r + 1)]! - cov[y * w + Math.max(0, x - r)]!;
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]!;
      for (let y = 0; y < h; y++) {
        cov[y * w + x] = s / (2 * r + 1);
        s += tmp[Math.min(h - 1, y + r + 1) * w + x]! - tmp[Math.max(0, y - r) * w + x]!;
      }
    }
  }
}

/** Rasterises one paint, clipped to the output, calling `put(pixelIndex, coverage)`. */
function rasterPaint(p: Paint, outW: number, outH: number, put: (i: number, a: number) => void) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of p.polys) for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  if (!Number.isFinite(x0)) return;
  const pad = Math.ceil((p.blur ?? 0) * 1.5) + 2;
  const bx0 = Math.max(0, Math.floor(x0) - pad), by0 = Math.max(0, Math.floor(y0) - pad);
  const bx1 = Math.min(outW, Math.ceil(x1) + pad), by1 = Math.min(outH, Math.ceil(y1) + pad);
  const w = bx1 - bx0, h = by1 - by0;
  if (w <= 0 || h <= 0) return;
  const r = new CoverageRaster(w, h);
  for (const poly of p.polys) r.polygon(poly, -bx0, -by0);
  const cov = r.coverage();
  if (p.blur && p.blur > 0.5) blur(cov, w, h, p.blur);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = cov[y * w + x]! * p.alpha;
      if (a > 0) put((by0 + y) * outW + bx0 + x, a);
    }
}

function paintsOf(item: OverlayItem, outW: number, outH: number): Paint[] {
  if (!item.visible || item.opacity <= 0) return [];
  return item.type === "text" ? (item.text.trim() ? textPaints(item, outW, outH) : []) : shapePaints(item, outW, outH);
}

/** Composites overlays onto an encoded RGB float buffer (in place), bottom to top. */
export function applyOverlays(rgb: Float32Array, outW: number, outH: number, items: OverlayItem[]): void {
  for (const item of items)
    for (const p of paintsOf(item, outW, outH)) {
      const [cr, cg, cb] = p.color;
      rasterPaint(p, outW, outH, (i, a) => {
        rgb[i * 3] = rgb[i * 3]! + (cr - rgb[i * 3]!) * a;
        rgb[i * 3 + 1] = rgb[i * 3 + 1]! + (cg - rgb[i * 3 + 1]!) * a;
        rgb[i * 3 + 2] = rgb[i * 3 + 2]! + (cb - rgb[i * 3 + 2]!) * a;
      });
    }
}

/** Overlays alone on a transparent RGBA canvas (straight alpha), e.g. to draw over a GPU preview. */
export function renderOverlays(items: OverlayItem[], outW: number, outH: number): Uint8ClampedArray {
  const rgb = new Float32Array(outW * outH * 3), alpha = new Float32Array(outW * outH);
  for (const item of items)
    for (const p of paintsOf(item, outW, outH)) {
      const [cr, cg, cb] = p.color;
      rasterPaint(p, outW, outH, (i, a) => {
        const da = alpha[i]!, oa = a + da * (1 - a);
        for (let c = 0; c < 3; c++) rgb[i * 3 + c] = (([cr, cg, cb][c]! * a) + rgb[i * 3 + c]! * da * (1 - a)) / oa;
        alpha[i] = oa;
      });
    }
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let i = 0; i < outW * outH; i++) {
    out[i * 4] = rgb[i * 3]! * 255; out[i * 4 + 1] = rgb[i * 3 + 1]! * 255; out[i * 4 + 2] = rgb[i * 3 + 2]! * 255; out[i * 4 + 3] = alpha[i]! * 255;
  }
  return out;
}

// ── construction & validation ────────────────────────────────────────

export const MAX_OVERLAYS = 50;
const newId = () => `O${Math.random().toString(36).slice(2, 10)}`;

export function createTextOverlay(text = "Your text"): TextOverlay {
  return {
    id: newId(), type: "text", visible: true, opacity: 1, rotation: 0, text, font: "inter-bold", size: 0.08, color: "#FFFFFF", align: "center",
    x: 0.5, y: 0.5, letterSpacing: 0, lineHeight: 1.2, shadow: { enabled: true, color: "#000000", opacity: 0.45, blur: 0.006, dx: 0, dy: 0.003 },
  };
}

export function createShapeOverlay(type: ShapeOverlay["type"]): ShapeOverlay {
  const line = type === "line" || type === "arrow";
  return {
    id: newId(), type, visible: true, opacity: 1, rotation: 0, x: line ? 0.35 : 0.5, y: 0.5, w: 0.3, h: 0.2, x2: 0.65, y2: 0.5,
    fill: line ? null : "#20BFA5", stroke: line ? "#FFFFFF" : null, strokeWidth: line ? 0.008 : 0.006, radius: 0,
  };
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const col = (v: unknown, d: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : d);
const colOrNull = (v: unknown, d: string | null) => (v === null ? null : typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : d);

/** Validates untrusted overlay data. */
export function normalizeOverlays(raw: unknown): OverlayItem[] {
  if (!Array.isArray(raw)) return [];
  const out: OverlayItem[] = [];
  const known = new Set(["text", "rect", "ellipse", "line", "arrow"]);
  for (const r of (raw as unknown[]).filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x) && known.has((x as { type?: string }).type ?? "")).slice(0, MAX_OVERLAYS)) {
    const base = {
      id: typeof r.id === "string" && r.id.length <= 40 ? r.id : `O${out.length}`,
      visible: r.visible !== false,
      opacity: num(r.opacity, 0, 1, 1),
      rotation: num(r.rotation, -180, 180, 0),
    };
    if (r.type === "text") {
      const d = createTextOverlay();
      const sh = (r.shadow ?? {}) as Record<string, unknown>;
      out.push({
        ...base, type: "text",
        text: typeof r.text === "string" ? r.text.slice(0, 500) : d.text,
        font: (OVERLAY_FONTS as readonly string[]).includes(r.font as string) ? (r.font as OverlayFont) : "inter",
        size: num(r.size, 0.005, 1, d.size), color: col(r.color, d.color),
        align: r.align === "left" || r.align === "right" ? r.align : "center",
        x: num(r.x, -1, 2, 0.5), y: num(r.y, -1, 2, 0.5),
        letterSpacing: num(r.letterSpacing, -0.2, 1, 0), lineHeight: num(r.lineHeight, 0.6, 4, 1.2),
        shadow: { enabled: sh.enabled === true, color: col(sh.color, "#000000"), opacity: num(sh.opacity, 0, 1, 0.45), blur: num(sh.blur, 0, 0.1, 0.006), dx: num(sh.dx, -0.2, 0.2, 0), dy: num(sh.dy, -0.2, 0.2, 0.003) },
      });
    } else if (r.type === "rect" || r.type === "ellipse" || r.type === "line" || r.type === "arrow") {
      const d = createShapeOverlay(r.type);
      out.push({
        ...base, type: r.type,
        x: num(r.x, -1, 2, d.x), y: num(r.y, -1, 2, d.y), w: num(r.w, 0.001, 4, d.w), h: num(r.h, 0.001, 4, d.h),
        x2: num(r.x2, -1, 2, d.x2), y2: num(r.y2, -1, 2, d.y2),
        fill: colOrNull(r.fill, d.fill), stroke: colOrNull(r.stroke, d.stroke),
        strokeWidth: num(r.strokeWidth, 0, 0.2, d.strokeWidth), radius: num(r.radius, 0, 1, 0),
      });
    }
  }
  return out;
}
