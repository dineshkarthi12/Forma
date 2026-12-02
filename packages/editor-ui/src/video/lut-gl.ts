import type { Lut } from "@forma/color-engine";

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler2D src; uniform sampler3D lut; uniform float n;
in vec2 uv; out vec4 o;
void main() {
  vec4 c = texture(src, uv);
  vec3 coord = clamp(c.rgb, 0.0, 1.0) * ((n - 1.0) / n) + 0.5 / n;
  o = vec4(texture(lut, coord).rgb, c.a);
}`;

/**
 * GPU LUT pass for the video preview: draws a media frame through a baked 3D
 * LUT into an offscreen WebGL2 canvas that the 2D compositor then draws.
 * Returns null when WebGL2 is unavailable (callers fall back to ungraded preview).
 */
export class LutGL {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private srcTex: WebGLTexture;
  private lutTex: WebGLTexture;
  private nLoc: WebGLUniformLocation | null;
  private lutKey: string | null = null;
  private lutSize = 2;

  static create(): LutGL | null {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    try {
      return new LutGL(canvas, gl);
    } catch {
      return null;
    }
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link");
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.srcTex = gl.createTexture()!;
    this.lutTex = gl.createTexture()!;
    gl.uniform1i(gl.getUniformLocation(prog, "src"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "lut"), 1);
    this.nLoc = gl.getUniformLocation(prog, "n");
    for (const [unit, tex, target] of [[0, this.srcTex, gl.TEXTURE_2D], [1, this.lutTex, gl.TEXTURE_3D]] as const) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, tex);
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    }
  }

  /** Uploads a LUT (cached by key). RGBA16F 3D texture: linear filtering is core in WebGL2. */
  setLut(key: string, lut: Lut) {
    if (key === this.lutKey) return;
    const gl = this.gl;
    const n = lut.size;
    const rgba = new Float32Array(n * n * n * 4);
    for (let i = 0, j = 0; i < lut.data.length; i += 3, j += 4) {
      rgba[j] = lut.data[i]!;
      rgba[j + 1] = lut.data[i + 1]!;
      rgba[j + 2] = lut.data[i + 2]!;
      rgba[j + 3] = 1;
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, n, n, n, 0, gl.RGBA, gl.FLOAT, rgba);
    this.lutKey = key;
    this.lutSize = n;
  }

  draw(source: TexImageSource, width: number, height: number): HTMLCanvasElement {
    const gl = this.gl;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.uniform1f(this.nLoc, this.lutSize);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }
}
