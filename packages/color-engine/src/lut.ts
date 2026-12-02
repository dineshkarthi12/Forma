/**
 * Adobe/Resolve `.cube` LUT support (1D and 3D) with trilinear interpolation.
 * Spec: Adobe Cube LUT Specification 1.0.
 */
export interface Lut {
  title: string;
  kind: "1D" | "3D";
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** RGB triplets. 3D order: red fastest, then green, then blue. */
  data: Float32Array;
}

export class LutParseError extends Error {
  constructor(message: string, readonly line?: number) {
    super(line ? `${message} (line ${line})` : message);
    this.name = "LutParseError";
  }
}

export function parseCube(text: string): Lut {
  let title = "";
  let kind: "1D" | "3D" | null = null;
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];
  const lines = text.split(/\r?\n/);
  for (let ln = 0; ln < lines.length; ln++) {
    const line = lines[ln]!.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    const key = parts[0]!.toUpperCase();
    const triple = (): [number, number, number] => {
      const v = parts.slice(1, 4).map(Number);
      if (v.length !== 3 || v.some((n) => !Number.isFinite(n))) throw new LutParseError(`Invalid ${key}`, ln + 1);
      return v as [number, number, number];
    };
    if (key === "TITLE") title = line.slice(5).trim().replace(/^"|"$/g, "");
    else if (key === "LUT_1D_SIZE" || key === "LUT_3D_SIZE") {
      if (kind) throw new LutParseError("Multiple LUT size declarations", ln + 1);
      kind = key === "LUT_1D_SIZE" ? "1D" : "3D";
      size = Number(parts[1]);
      const max = kind === "1D" ? 65536 : 256;
      if (!Number.isInteger(size) || size < 2 || size > max) throw new LutParseError(`Invalid LUT size ${parts[1]}`, ln + 1);
    } else if (key === "DOMAIN_MIN") domainMin = triple();
    else if (key === "DOMAIN_MAX") domainMax = triple();
    else if (key === "LUT_1D_INPUT_RANGE" || key === "LUT_3D_INPUT_RANGE") {
      const lo = Number(parts[1]);
      const hi = Number(parts[2]);
      domainMin = [lo, lo, lo];
      domainMax = [hi, hi, hi];
    } else if (/^[-+.\d]/.test(key)) {
      if (parts.length < 3) throw new LutParseError("Expected 3 values", ln + 1);
      for (let k = 0; k < 3; k++) {
        const n = Number(parts[k]);
        if (!Number.isFinite(n)) throw new LutParseError(`Invalid number "${parts[k]}"`, ln + 1);
        values.push(n);
      }
    }
    // Unknown keywords are ignored per spec.
  }
  if (!kind) throw new LutParseError("Missing LUT_1D_SIZE or LUT_3D_SIZE");
  const expected = (kind === "1D" ? size : size ** 3) * 3;
  if (values.length !== expected)
    throw new LutParseError(`Expected ${expected / 3} entries, found ${values.length / 3}`);
  for (let c = 0; c < 3; c++)
    if (!(domainMax[c]! > domainMin[c]!)) throw new LutParseError("DOMAIN_MAX must exceed DOMAIN_MIN");
  return { title, kind, size, domainMin, domainMax, data: new Float32Array(values) };
}

/** Applies a LUT in place to an RGB triplet stored at px[i..i+2]. */
export function applyLut(lut: Lut, px: Float32Array, i: number): void {
  const n = lut.size - 1;
  const norm = (v: number, c: number) => {
    const t = (v - lut.domainMin[c]!) / (lut.domainMax[c]! - lut.domainMin[c]!);
    return (t < 0 ? 0 : t > 1 ? 1 : t) * n;
  };
  const d = lut.data;
  if (lut.kind === "1D") {
    for (let c = 0; c < 3; c++) {
      const p = norm(px[i + c]!, c);
      const i0 = Math.floor(p);
      const i1 = Math.min(n, i0 + 1);
      const f = p - i0;
      px[i + c] = d[i0 * 3 + c]! * (1 - f) + d[i1 * 3 + c]! * f;
    }
    return;
  }
  const r = norm(px[i]!, 0), g = norm(px[i + 1]!, 1), b = norm(px[i + 2]!, 2);
  const r0 = Math.floor(r), g0 = Math.floor(g), b0 = Math.floor(b);
  const r1 = Math.min(n, r0 + 1), g1 = Math.min(n, g0 + 1), b1 = Math.min(n, b0 + 1);
  const fr = r - r0, fg = g - g0, fb = b - b0;
  const s = lut.size;
  const idx = (ri: number, gi: number, bi: number) => (ri + gi * s + bi * s * s) * 3;
  for (let c = 0; c < 3; c++) {
    const c000 = d[idx(r0, g0, b0) + c]!, c100 = d[idx(r1, g0, b0) + c]!;
    const c010 = d[idx(r0, g1, b0) + c]!, c110 = d[idx(r1, g1, b0) + c]!;
    const c001 = d[idx(r0, g0, b1) + c]!, c101 = d[idx(r1, g0, b1) + c]!;
    const c011 = d[idx(r0, g1, b1) + c]!, c111 = d[idx(r1, g1, b1) + c]!;
    const c00 = c000 + (c100 - c000) * fr, c10 = c010 + (c110 - c010) * fr;
    const c01 = c001 + (c101 - c001) * fr, c11 = c011 + (c111 - c011) * fr;
    const c0 = c00 + (c10 - c00) * fg, c1 = c01 + (c11 - c01) * fg;
    px[i + c] = c0 + (c1 - c0) * fb;
  }
}

/** Builds an identity 3D LUT (useful for tests and as a base for generated looks). */
export function identityLut3D(size = 17): Lut {
  const data = new Float32Array(size ** 3 * 3);
  let k = 0;
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++) {
        data[k++] = r / (size - 1);
        data[k++] = g / (size - 1);
        data[k++] = b / (size - 1);
      }
  return { title: "Identity", kind: "3D", size, domainMin: [0, 0, 0], domainMax: [1, 1, 1], data };
}

/** Serialises a LUT back to `.cube` text. */
export function formatCube(lut: Lut): string {
  const out = [
    `TITLE "${lut.title}"`,
    `LUT_${lut.kind}_SIZE ${lut.size}`,
    `DOMAIN_MIN ${lut.domainMin.join(" ")}`,
    `DOMAIN_MAX ${lut.domainMax.join(" ")}`,
  ];
  for (let i = 0; i < lut.data.length; i += 3)
    out.push(`${lut.data[i]!.toFixed(6)} ${lut.data[i + 1]!.toFixed(6)} ${lut.data[i + 2]!.toFixed(6)}`);
  return out.join("\n") + "\n";
}

/**
 * Bakes any per-pixel colour transform into a 3D LUT (red fastest). Used to
 * carry a grade into FFmpeg (`lut3d`) and GPU previews, so renders and
 * previews evaluate the same function the editor uses.
 */
export function bakeLut3D(transform: (rgb: Float32Array, i: number) => void, size = 33, title = "FORMA grade"): Lut {
  const data = new Float32Array(size ** 3 * 3);
  const px = new Float32Array(3);
  let k = 0;
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++) {
        px[0] = r / (size - 1);
        px[1] = g / (size - 1);
        px[2] = b / (size - 1);
        transform(px, 0);
        data[k++] = Math.min(1, Math.max(0, px[0]!));
        data[k++] = Math.min(1, Math.max(0, px[1]!));
        data[k++] = Math.min(1, Math.max(0, px[2]!));
      }
  return { title, kind: "3D", size, domainMin: [0, 0, 0], domainMax: [1, 1, 1], data };
}
