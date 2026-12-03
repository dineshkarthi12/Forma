import { describe, expect, it } from "vitest";
import { createTextOverlay, defaultPhotoEdit, layoutText, overlayFont, patchPhotoEdit, renderPhoto, setTextShaper, textShapingAvailable } from "./index";

const t = (text: string) => ({ ...createTextOverlay(text), font: "inter-bold" as const, size: 0.2, shadow: { ...createTextOverlay().shadow, enabled: false } });

describe("Tamil text", () => {
  it("falls back to Noto Sans Tamil for characters Inter lacks (no shaper)", () => {
    setTextShaper(null);
    const l = layoutText(t("தமிழ் FORMA"), 500);
    const tamil = overlayFont("tamil-bold"), inter = overlayFont("inter-bold");
    expect(l.glyphs[0]!.font).toBe(tamil);
    expect(l.glyphs[0]!.glyph).toBe(tamil.glyphIndex(0x0ba4)); // த
    expect(l.glyphs.at(-1)!.font).toBe(inter); // "A" stays in Inter
    expect(l.glyphs.every((g) => g.glyph > 0)).toBe(true); // no .notdef boxes
    const black = { width: 400, height: 200, data: new Uint8ClampedArray(400 * 200 * 4).fill(0) };
    const out = renderPhoto(black, patchPhotoEdit(defaultPhotoEdit(), { overlays: [t("தமிழ்")] }));
    let ink = 0;
    for (let i = 0; i < out.data.length; i += 4) if (out.data[i]! > 200) ink++;
    expect(ink).toBeGreaterThan(500);
  });

  it("shapes with HarfBuzz: pre-base vowel signs move before the consonant, pulli combines", async () => {
    const { enableTextShaping } = await import("./shaping");
    expect(await enableTextShaping()).toBe(true);
    expect(textShapingAvailable()).toBe(true);
    const tamil = overlayFont("tamil-bold");
    const ko = layoutText(t("கொ"), 500).glyphs; // க + ொ (= ெ … ா around the consonant)
    expect(ko.map((g) => g.glyph)).toEqual([tamil.glyphIndex(0x0bc6), tamil.glyphIndex(0x0b95), tamil.glyphIndex(0x0bbe)]);
    expect(ko[0]!.x).toBeLessThan(ko[1]!.x); // ெ drawn left of க
    expect(layoutText(t("வணக்கம்"), 500).glyphs.length).toBeLessThan(Array.from("வணக்கம்").length); // pulli forms merge
    // Mixed text keeps Latin in Inter with its kerning.
    const mixed = layoutText(t("AV கொ"), 500);
    expect(mixed.glyphs[0]!.font).toBe(overlayFont("inter-bold"));
    setTextShaper(null);
  });
});
