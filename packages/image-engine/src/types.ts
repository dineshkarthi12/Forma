import type { ColorGrade, CurvePoint } from "@forma/color-engine";

/** 16-bit sRGB RGBA (0–65535), row-major. Used for high-bit-depth export. */
export interface RgbaImage16 {
  width: number;
  height: number;
  data: Uint16Array;
}

export interface RgbaImage {
  width: number;
  height: number;
  /** 8-bit sRGB RGBA, row-major. */
  data: Uint8ClampedArray;
}

export const HSL_BANDS = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"] as const;
export type HslBand = (typeof HSL_BANDS)[number];
/** Band centre hues in degrees. These name image hues, not UI colours. */
export const HSL_BAND_HUES: Record<HslBand, number> = {
  red: 0, orange: 30, yellow: 60, green: 120, aqua: 180, blue: 225, purple: 270, magenta: 315,
};

export interface HslAdjust {
  hue: number; // −100…100 → ±30°
  saturation: number; // −100…100
  luminance: number; // −100…100
}

/** Normalised crop rectangle in the straightened, oriented frame (0–1). */
export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PhotoEdit {
  version: 1;
  geometry: {
    crop: CropRect;
    /** Fine straighten angle, degrees, −45…45. */
    straighten: number;
    /** Quarter-turn rotation, clockwise. */
    orientation: 0 | 90 | 180 | 270;
    flipH: boolean;
    flipV: boolean;
  };
  basic: {
    exposure: number; // EV −5…5
    contrast: number; // −100…100
    highlights: number;
    shadows: number;
    whites: number;
    blacks: number;
    temperature: number;
    tint: number;
    vibrance: number;
    saturation: number;
  };
  toneCurve: { master: CurvePoint[]; r: CurvePoint[]; g: CurvePoint[]; b: CurvePoint[] };
  hsl: Record<HslBand, HslAdjust>;
  detail: {
    sharpenAmount: number; // 0…150
    sharpenRadius: number; // 0.5…3 px
    denoise: number; // 0…100 luminance NR
    colorDenoise: number; // 0…100 chroma NR
  };
  effects: {
    vignette: number; // −100 (dark)…100 (light)
    vignetteMidpoint: number; // 0…100
  };
  /** Optional colour-grading stage (FORMA Color), applied after basic tone. */
  grade: ColorGrade | null;
  /** Workspace asset id of a LUT used by `grade`. Resolved by the host app. */
  lutAssetId: string | null;
  /** Masked adjustment / fill layers, bottom to top, applied after the global pipeline. */
  layers: PhotoLayer[];
  /** Spot healing / cloning, applied to source pixels before everything else. */
  retouch: RetouchSpot[];
  /** Text and shapes drawn on top of the finished photo (output-frame coordinates). */
  overlays: OverlayItem[];
}

export const OVERLAY_FONTS = ["inter", "inter-bold", "playfair", "mono", "tamil", "tamil-bold"] as const;
export type OverlayFont = (typeof OVERLAY_FONTS)[number];

interface OverlayBase {
  id: string;
  visible: boolean;
  opacity: number; // 0–1
  /** Degrees, clockwise, about the item's anchor/centre. */
  rotation: number;
}

/**
 * Positions are fractions of the output (cropped) frame; sizes are in units of
 * the output's short edge, so previews and full-resolution exports match.
 */
export interface TextOverlay extends OverlayBase {
  type: "text";
  text: string;
  font: OverlayFont;
  /** Em size, short-edge units. */
  size: number;
  color: string;
  align: "left" | "center" | "right";
  /** Anchor: left/centre/right edge (by align) and vertical centre of the text box. */
  x: number;
  y: number;
  /** Extra spacing between letters, in em. */
  letterSpacing: number;
  /** Line advance as a multiple of the size. */
  lineHeight: number;
  shadow: { enabled: boolean; color: string; opacity: number; blur: number; dx: number; dy: number };
}

export interface ShapeOverlay extends OverlayBase {
  type: "rect" | "ellipse" | "line" | "arrow";
  /** Centre (rect/ellipse) or start point (line/arrow). */
  x: number;
  y: number;
  /** Size (rect/ellipse), short-edge units. */
  w: number;
  h: number;
  /** End point (line/arrow). */
  x2: number;
  y2: number;
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  /** Corner radius (rect), short-edge units. */
  radius: number;
}

export type OverlayItem = TextOverlay | ShapeOverlay;

/** A circular heal or clone spot. Positions in source coordinates (0–1), radius in short-edge units. */
export interface RetouchSpot {
  id: string;
  mode: "heal" | "clone";
  /** Target centre (the area being fixed). */
  x: number;
  y: number;
  /** Sample centre (where pixels are taken from). */
  sx: number;
  sy: number;
  radius: number;
  /** 0 = hard edge … 1 = fully soft. */
  feather: number;
  opacity: number;
}

export const BLEND_MODES = ["normal", "multiply", "screen", "overlay", "softLight", "color", "luminosity"] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

/**
 * Mask geometry lives in SOURCE coordinates (u, v ∈ 0–1 of the original image),
 * so masks stay on the content when the photo is cropped, rotated or flipped.
 * Lengths (radii, brush size) are in units of the source's short edge.
 */
export interface BrushStroke {
  erase: boolean;
  /** Radius, short-edge units. */
  size: number;
  /** 0 = hard edge … 1 = fully soft. */
  feather: number;
  /** Opacity of one stroke, 0–1. */
  flow: number;
  /** Flat [u0, v0, u1, v1, …]. */
  points: number[];
}

export interface LayerMask {
  kind: "full" | "linear" | "radial" | "brush";
  /** Gradient from fully applied at (x0, y0) to none at (x1, y1). */
  linear: { x0: number; y0: number; x1: number; y1: number };
  /** Ellipse centre (source coords), radii in short-edge units, rotation in degrees. */
  radial: { cx: number; cy: number; rx: number; ry: number; angle: number; feather: number };
  /** Painted on top of the base shape, in order (add or erase). */
  strokes: BrushStroke[];
  invert: boolean;
  /** Optional luminance range (0–1) limiting where the mask applies. */
  range: { enabled: boolean; min: number; max: number; feather: number };
}

export interface LayerAdjust {
  exposure: number; // EV −4…4
  contrast: number; // −100…100
  highlights: number;
  shadows: number;
  temperature: number;
  tint: number;
  saturation: number;
}

export interface PhotoLayer {
  id: string;
  name: string;
  kind: "adjust" | "fill" | "image";
  visible: boolean;
  opacity: number; // 0–1
  blend: BlendMode;
  adjust: LayerAdjust;
  /** Fill colour (#RRGGBB) for fill layers. */
  color: string;
  /**
   * Placed picture for image layers: another asset, centred at (x, y) in source
   * coordinates, `width` in short-edge units (height follows its aspect), rotated in degrees.
   */
  image?: { assetId: string; name: string; x: number; y: number; width: number; rotation: number } | null;
  mask: LayerMask;
}

export type PhotoEditPatch = {
  [K in keyof PhotoEdit]?: PhotoEdit[K] extends object ? Partial<PhotoEdit[K]> : PhotoEdit[K];
};
