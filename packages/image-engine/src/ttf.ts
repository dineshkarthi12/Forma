/**
 * Minimal TrueType (glyf) reader: just what text rendering needs — cmap
 * (formats 4 and 12), horizontal metrics, and glyph outlines (simple and
 * composite) as flattened-ready contours. Pure TypeScript, so text renders
 * identically in browsers, Node workers and React Native.
 */

export type Pt = { x: number; y: number; on: boolean };

export interface ParsedFont {
  unitsPerEm: number;
  ascender: number;
  descender: number;
  lineGap: number;
  glyphIndex(codePoint: number): number;
  advance(glyph: number): number;
  /** Contours in font units (y up), each a list of on/off-curve points. */
  contours(glyph: number): Pt[][];
  kerning(a: number, b: number): number;
}

export function parseTrueType(bytes: Uint8Array, kernPairs: number[] = []): ParsedFont {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => dv.getUint16(o), i16 = (o: number) => dv.getInt16(o), u32 = (o: number) => dv.getUint32(o);
  const tables: Record<string, number> = {};
  const numTables = u16(4);
  for (let i = 0; i < numTables; i++) {
    const r = 12 + i * 16;
    tables[String.fromCharCode(bytes[r]!, bytes[r + 1]!, bytes[r + 2]!, bytes[r + 3]!)] = u32(r + 8);
  }
  for (const t of ["cmap", "head", "hhea", "hmtx", "maxp", "loca", "glyf"]) if (tables[t] === undefined) throw new Error(`Font is missing the ${t} table`);
  const head = tables.head!, hhea = tables.hhea!, maxp = tables.maxp!;
  const unitsPerEm = u16(head + 18);
  const longLoca = i16(head + 50) === 1;
  const numGlyphs = u16(maxp + 4);
  const numHMetrics = u16(hhea + 34);
  const loca = (g: number) => (longLoca ? u32(tables.loca! + g * 4) : u16(tables.loca! + g * 2) * 2);

  // cmap: prefer a Unicode format-12 or format-4 subtable.
  const cmap = tables.cmap!;
  let sub = -1, fmt = 0;
  for (let i = 0; i < u16(cmap + 2); i++) {
    const rec = cmap + 4 + i * 8;
    const pid = u16(rec), eid = u16(rec + 2), off = cmap + u32(rec + 4);
    const f = u16(off);
    const unicode = pid === 0 || (pid === 3 && (eid === 1 || eid === 10));
    if (unicode && (f === 12 || (f === 4 && fmt !== 12))) { sub = off; fmt = f; }
  }
  if (sub < 0) throw new Error("Font has no Unicode cmap");
  const cmapCache = new Map<number, number>();
  const lookup = (cp: number): number => {
    if (fmt === 12) {
      const n = u32(sub + 12);
      for (let i = 0; i < n; i++) {
        const g = sub + 16 + i * 12, start = u32(g), end = u32(g + 4);
        if (cp >= start && cp <= end) return u32(g + 8) + cp - start;
      }
      return 0;
    }
    if (cp > 0xffff) return 0;
    const segX2 = u16(sub + 6), ends = sub + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
    for (let i = 0; i < segX2 / 2; i++) {
      if (cp > u16(ends + i * 2)) continue;
      const start = u16(starts + i * 2);
      if (cp < start) return 0;
      const delta = i16(deltas + i * 2), ro = u16(ranges + i * 2);
      if (ro === 0) return (cp + delta) & 0xffff;
      const gi = u16(ranges + i * 2 + ro + (cp - start) * 2);
      return gi === 0 ? 0 : (gi + delta) & 0xffff;
    }
    return 0;
  };

  const glyphCache = new Map<number, Pt[][]>();
  const contours = (g: number, depth = 0): Pt[][] => {
    const hit = glyphCache.get(g);
    if (hit) return hit;
    const out: Pt[][] = [];
    if (g < 0 || g >= numGlyphs || depth > 8) return out;
    const start = loca(g), end = loca(g + 1);
    if (end > start) {
      const o = tables.glyf! + start;
      const nc = i16(o);
      if (nc >= 0) {
        // simple glyph
        const endPts: number[] = [];
        for (let i = 0; i < nc; i++) endPts.push(u16(o + 10 + i * 2));
        const n = nc ? endPts[nc - 1]! + 1 : 0;
        let p = o + 10 + nc * 2;
        p += 2 + u16(p); // skip instructions
        const flags: number[] = [];
        while (flags.length < n) {
          const f = bytes[p++]!;
          flags.push(f);
          if (f & 8) { let r = bytes[p++]!; while (r-- > 0) flags.push(f); }
        }
        const xs: number[] = [], ys: number[] = [];
        let v = 0;
        for (const f of flags) {
          if (f & 2) { const d = bytes[p++]!; v += f & 16 ? d : -d; }
          else if (!(f & 16)) { v += i16(p); p += 2; }
          xs.push(v);
        }
        v = 0;
        for (const f of flags) {
          if (f & 4) { const d = bytes[p++]!; v += f & 32 ? d : -d; }
          else if (!(f & 32)) { v += i16(p); p += 2; }
          ys.push(v);
        }
        let s = 0;
        for (const e of endPts) {
          const c: Pt[] = [];
          for (let i = s; i <= e; i++) c.push({ x: xs[i]!, y: ys[i]!, on: (flags[i]! & 1) === 1 });
          if (c.length) out.push(c);
          s = e + 1;
        }
      } else {
        // composite glyph
        let p = o + 10;
        for (;;) {
          const flags = u16(p), gi = u16(p + 2);
          p += 4;
          let dx: number, dy: number;
          if (flags & 1) { dx = i16(p); dy = i16(p + 2); p += 4; } else { dx = (bytes[p]! << 24) >> 24; dy = (bytes[p + 1]! << 24) >> 24; p += 2; }
          let a = 1, b = 0, c = 0, d = 1;
          const f2 = (q: number) => i16(q) / 16384;
          if (flags & 8) { a = d = f2(p); p += 2; }
          else if (flags & 0x40) { a = f2(p); d = f2(p + 2); p += 4; }
          else if (flags & 0x80) { a = f2(p); b = f2(p + 2); c = f2(p + 4); d = f2(p + 6); p += 8; }
          // ARGS_ARE_XY_VALUES assumed (point matching is rare in Latin fonts).
          for (const ct of contours(gi, depth + 1)) out.push(ct.map((q) => ({ x: a * q.x + c * q.y + dx, y: b * q.x + d * q.y + dy, on: q.on })));
          if (!(flags & 0x20)) break;
        }
      }
    }
    glyphCache.set(g, out);
    return out;
  };

  const kern = new Map<number, number>();
  for (let i = 0; i + 2 < kernPairs.length; i += 3) kern.set(kernPairs[i]! * 65536 + kernPairs[i + 1]!, kernPairs[i + 2]!);

  return {
    unitsPerEm,
    ascender: i16(hhea + 4),
    descender: i16(hhea + 6),
    lineGap: i16(hhea + 8),
    glyphIndex: (cp) => {
      let g = cmapCache.get(cp);
      if (g === undefined) { g = lookup(cp); cmapCache.set(cp, g); }
      return g;
    },
    advance: (g) => u16(tables.hmtx! + Math.min(g, numHMetrics - 1) * 4),
    contours,
    kerning: (a, b) => kern.get(a * 65536 + b) ?? 0,
  };
}

/** Converts TrueType contours (quadratic, implied on-curve points) to polylines via a point mapper. */
export function flattenContours(cs: Pt[][], map: (x: number, y: number) => [number, number], tolerancePx = 0.25): Array<Array<[number, number]>> {
  const out: Array<Array<[number, number]>> = [];
  for (const c of cs) {
    if (c.length < 2) continue;
    // Expand implied on-curve points between consecutive off-curve points.
    const pts: Pt[] = [];
    for (let i = 0; i < c.length; i++) {
      const a = c[i]!, b = c[(i + 1) % c.length]!;
      pts.push(a);
      if (!a.on && !b.on) pts.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });
    }
    let s = pts.findIndex((q) => q.on);
    if (s < 0) continue;
    const ring = [...pts.slice(s), ...pts.slice(0, s)];
    const poly: Array<[number, number]> = [map(ring[0]!.x, ring[0]!.y)];
    for (let i = 1; i <= ring.length; i++) {
      const q = ring[i % ring.length]!;
      if (q.on) { poly.push(map(q.x, q.y)); continue; }
      const p0 = poly[poly.length - 1]!, cp = map(q.x, q.y), e = ring[(i + 1) % ring.length]!, p2 = map(e.x, e.y);
      const dev = Math.hypot(p0[0] - 2 * cp[0] + p2[0], p0[1] - 2 * cp[1] + p2[1]);
      const n = Math.max(1, Math.min(32, Math.ceil(Math.sqrt(dev / (8 * tolerancePx)) * 2)));
      for (let k = 1; k <= n; k++) {
        const t = k / n, u = 1 - t;
        poly.push([u * u * p0[0] + 2 * u * t * cp[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * cp[1] + t * t * p2[1]]);
      }
      i++;
    }
    out.push(poly);
  }
  return out;
}
