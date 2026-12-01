import type { PhotoEditPatch } from "./types";

export interface PhotoPreset {
  id: string;
  name: string;
  group: "Essentials" | "Film" | "B&W" | "Cinematic";
  patch: PhotoEditPatch;
}

/** Built-in presets. They only set edit parameters; they are not images. */
export const BUILT_IN_PRESETS: PhotoPreset[] = [
  { id: "clean", name: "Clean", group: "Essentials", patch: { basic: { contrast: 10, vibrance: 15, shadows: 10, highlights: -15 } } },
  { id: "bright-airy", name: "Bright & Airy", group: "Essentials", patch: { basic: { exposure: 0.4, contrast: -15, shadows: 30, highlights: -30, vibrance: 10, temperature: 6 } } },
  { id: "punchy", name: "Punchy", group: "Essentials", patch: { basic: { contrast: 35, vibrance: 30, blacks: -10, whites: 10 }, detail: { sharpenAmount: 40, sharpenRadius: 1, denoise: 0, colorDenoise: 0 } } },
  {
    id: "warm-film", name: "Warm Film", group: "Film",
    patch: {
      basic: { temperature: 18, contrast: -10, saturation: -10 },
      toneCurve: { master: [{ x: 0, y: 0.06 }, { x: 0.25, y: 0.24 }, { x: 0.75, y: 0.78 }, { x: 1, y: 0.95 }] },
      effects: { vignette: -18, vignetteMidpoint: 45 },
    },
  },
  {
    id: "cool-fade", name: "Cool Fade", group: "Film",
    patch: { basic: { temperature: -15, tint: -4, saturation: -15 }, toneCurve: { master: [{ x: 0, y: 0.1 }, { x: 0.5, y: 0.5 }, { x: 1, y: 0.92 }] } },
  },
  { id: "mono-classic", name: "Mono Classic", group: "B&W", patch: { basic: { saturation: -100, contrast: 25, blacks: -10 } } },
  { id: "mono-soft", name: "Mono Soft", group: "B&W", patch: { basic: { saturation: -100, contrast: -10, shadows: 25 } } },
  {
    id: "teal-orange", name: "Teal & Orange", group: "Cinematic",
    patch: {
      basic: { contrast: 20, vibrance: 10 },
      hsl: {
        orange: { hue: 0, saturation: 20, luminance: 5 },
        aqua: { hue: -10, saturation: 25, luminance: -5 },
        blue: { hue: -25, saturation: 10, luminance: -10 },
      },
    },
  },
];
