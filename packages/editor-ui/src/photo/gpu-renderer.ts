import { srgbToLinear, type Lut } from "@forma/color-engine";
import { compileTone, orientedSize, outputSize, type PhotoEdit, type RgbaImage } from "@forma/image-engine";

const VS = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

/**
 * Mirrors image-engine's renderGeometry + compileTone(run), minus spatial
 * detail (sharpening/NR), which only the CPU path applies.
 */
const FS = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler2D src; uniform sampler3D lutA; uniform sampler3D lutB;
uniform float nA; uniform float nB;
uniform vec2 outSize; uniform vec2 oriented; uniform vec2 srcSize; uniform vec4 crop;
uniform float theta; uniform int orientation; uniform bool flipH; uniform bool flipV;
uniform float vigAmount; uniform float vigMid;
out vec4 o;

vec3 encode(vec3 v) {
  v = clamp(v, 0.0, 1.0);
  return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), v));
}

void main() {
  float ox = gl_FragCoord.x, oy = outSize.y - gl_FragCoord.y;
  vec2 s = crop.zw * oriented / outSize;
  float px = crop.x * oriented.x + ox * s.x;
  float py = crop.y * oriented.y + oy * s.y;
  vec2 c = oriented * 0.5;
  float dx = px - c.x, dy = py - c.y, cs = cos(-theta), sn = sin(-theta);
  px = c.x + dx * cs - dy * sn;
  py = c.y + dx * sn + dy * cs;
  if (flipH) px = oriented.x - px;
  if (flipV) py = oriented.y - py;
  float qx = px, qy = py;
  if (orientation == 90) { qx = py; qy = srcSize.y - px; }
  else if (orientation == 180) { qx = srcSize.x - px; qy = srcSize.y - py; }
  else if (orientation == 270) { qx = srcSize.x - py; qy = px; }
  if (qx < 0.0 || qy < 0.0 || qx > srcSize.x || qy > srcSize.y) { o = vec4(0.0); return; }
  vec4 t = texture(src, vec2(qx, qy) / srcSize);
  vec3 lin = texture(lutA, t.rgb * ((nA - 1.0) / nA) + 0.5 / nA).rgb;
  if (vigAmount != 0.0) {
    vec2 h = outSize * 0.5;
    float d = length(vec2(floor(ox), floor(oy)) - h) / length(h);
    float tt = d <= vigMid ? 0.0 : min(1.0, (d - vigMid) / (1.0 - vigMid));
    float f = tt * tt * (3.0 - 2.0 * tt);
    lin *= vigAmount < 0.0 ? 1.0 + vigAmount * f : 1.0 + vigAmount * f * 1.5;
  }
  vec3 outc = texture(lutB, encode(lin) * ((nB - 1.0) / nB) + 0.5 / nB).rgb;
  o = vec4(outc, t.a);
}`;

const LUT_N = 33;

/** Bakes f over an N³ lattice into RGBA16F-ready floats (red fastest). */
function bake(f: (px: Float32Array, i: number) => void, decode: boolean): Float32Array {
  const out = new Float32Array(LUT_N ** 3 * 4);
  const px = new Float32Array(3);
  let k = 0;
  for (let b = 0; b < LUT_N; b++)
    for (let g = 0; g < LUT_N; g++)
      for (let r = 0; r < LUT_N; r++) {
        const v = [r / (LUT_N - 1), g / (LUT_N - 1), b / (LUT_N - 1)];
        px[0] = decode ? srgbToLinear(v[0]!) : v[0]!;
        px[1] = decode ? srgbToLinear(v[1]!) : v[1]!;
        px[2] = decode ? srgbToLinear(v[2]!) : v[2]!;
        f(px, 0);
        out[k++] = px[0]!;
        out[k++] = px[1]!;
        out[k++] = px[2]!;
        out[k++] = 1;
      }
  return out;
}

/**
 * Real-time photo preview on the GPU (WebGL2). The colour pipeline is the
 * CPU engine's own code, baked into two 3D LUTs around the vignette; geometry
 * runs per pixel. Used for instant feedback while dragging; the CPU worker
 * remains authoritative (detail, scopes, export).
 */
export class GpuPhotoRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private tex: { src: WebGLTexture; a: WebGLTexture; b: WebGLTexture };
  private size = { w: 1, h: 1 };

  static create(): GpuPhotoRenderer | null {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
    if (!gl) return null;
    try {
      return new GpuPhotoRenderer(canvas, gl);
    } catch {
      return null;
    }
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const x = gl.createShader(type)!;
      gl.shaderSource(x, src);
      gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) ?? "shader");
      return x;
    };
    this.prog = gl.createProgram()!;
    gl.attachShader(this.prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(this.prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(this.prog);
    if (!gl.getProgramParameter(this.prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(this.prog) ?? "link");
    gl.useProgram(this.prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const mk = (unit: number, target: number) => {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, t);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(target, k, v);
      if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.tex = { src: mk(0, gl.TEXTURE_2D), a: mk(1, gl.TEXTURE_3D), b: mk(2, gl.TEXTURE_3D) };
    gl.uniform1i(gl.getUniformLocation(this.prog, "src"), 0);
    gl.uniform1i(gl.getUniformLocation(this.prog, "lutA"), 1);
    gl.uniform1i(gl.getUniformLocation(this.prog, "lutB"), 2);
  }

  setSource(img: RgbaImage) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.src);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, img.width, img.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength));
    this.size = { w: img.width, h: img.height };
  }

  /** Renders the edit (without detail) and returns the canvas; ~1–3 ms of GPU work plus ~10 ms of LUT baking. */
  render(edit: PhotoEdit, opts: { lut?: Lut | null; ignoreCrop?: boolean } = {}): HTMLCanvasElement {
    const gl = this.gl;
    const geometry = opts.ignoreCrop ? { ...edit.geometry, crop: { x: 0, y: 0, w: 1, h: 1 } } : edit.geometry;
    const out = outputSize(this.size.w, this.size.h, geometry);
    const oriented = orientedSize(this.size.w, this.size.h, geometry.orientation);
    const tone = compileTone(edit, opts.lut);
    const lutA = bake(tone.stages.pre, true);
    const lutB = bake(tone.stages.post, false);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.tex.a);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, LUT_N, LUT_N, LUT_N, 0, gl.RGBA, gl.FLOAT, lutA);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, this.tex.b);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, LUT_N, LUT_N, LUT_N, 0, gl.RGBA, gl.FLOAT, lutB);
    this.canvas.width = out.width;
    this.canvas.height = out.height;
    gl.viewport(0, 0, out.width, out.height);
    const u = (n: string) => gl.getUniformLocation(this.prog, n);
    gl.uniform1f(u("nA"), LUT_N);
    gl.uniform1f(u("nB"), LUT_N);
    gl.uniform2f(u("outSize"), out.width, out.height);
    gl.uniform2f(u("oriented"), oriented.width, oriented.height);
    gl.uniform2f(u("srcSize"), this.size.w, this.size.h);
    gl.uniform4f(u("crop"), geometry.crop.x, geometry.crop.y, geometry.crop.w, geometry.crop.h);
    gl.uniform1f(u("theta"), (geometry.straighten * Math.PI) / 180);
    gl.uniform1i(u("orientation"), geometry.orientation);
    gl.uniform1i(u("flipH"), geometry.flipH ? 1 : 0);
    gl.uniform1i(u("flipV"), geometry.flipV ? 1 : 0);
    gl.uniform1f(u("vigAmount"), tone.stages.vignette.amount);
    gl.uniform1f(u("vigMid"), tone.stages.vignette.midpoint);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }

  /** Reads the rendered pixels back (tests, histograms). Rows are top-down. */
  readPixels(): RgbaImage {
    const gl = this.gl;
    const { width, height } = this.canvas;
    const buf = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const data = new Uint8ClampedArray(buf.length);
    const row = width * 4;
    for (let y = 0; y < height; y++) data.set(buf.subarray((height - 1 - y) * row, (height - y) * row), y * row);
    return { width, height, data };
  }
}
