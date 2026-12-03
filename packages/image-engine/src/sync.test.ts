import { describe, expect, it } from "vitest";
import { copyEditGroups, createLayer, createTextOverlay, defaultPhotoEdit, DEFAULT_SYNC_GROUPS, EDIT_GROUPS, patchPhotoEdit } from "./index";

describe("sync settings (copy edit groups)", () => {
  const source = patchPhotoEdit(defaultPhotoEdit(), {
    basic: { exposure: 0.7, contrast: 20, temperature: 15, vibrance: 30 },
    hsl: { blue: { hue: 10, saturation: -20, luminance: 5 } } as never,
    detail: { sharpenAmount: 60 },
    effects: { vignette: -30 },
    geometry: { crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } },
    layers: [createLayer("adjust", "radial")],
    overlays: [createTextOverlay("©")],
  });
  const target = patchPhotoEdit(defaultPhotoEdit(), { basic: { exposure: -1, whites: 12, tint: 7 }, geometry: { orientation: 90 } });

  it("copies only the chosen groups and keeps the target's other settings", () => {
    const light = copyEditGroups(source, target, ["light"]);
    expect(light.basic).toMatchObject({ exposure: 0.7, contrast: 20, whites: 0, temperature: 0, tint: 7, vibrance: 0 });
    expect(light.geometry.orientation).toBe(90);
    const color = copyEditGroups(source, target, ["color"]);
    expect(color.basic).toMatchObject({ exposure: -1, temperature: 15, vibrance: 30, tint: 0 });
    expect(color.hsl.blue).toEqual({ hue: 10, saturation: -20, luminance: 5 });
  });

  it("default groups leave crop, layers and spot fixes alone but bring text", () => {
    const out = copyEditGroups(source, target, DEFAULT_SYNC_GROUPS);
    expect(out.geometry.orientation).toBe(90);
    expect(out.geometry.crop).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(out.layers).toEqual([]);
    expect(out.overlays).toHaveLength(1);
    expect(out.detail.sharpenAmount).toBe(60);
    expect(out.effects.vignette).toBe(-30);
  });

  it("copied layers and overlays get new ids; the source is not modified", () => {
    const before = JSON.stringify(source);
    const out = copyEditGroups(source, target, EDIT_GROUPS);
    expect(out.layers[0]!.id).not.toBe(source.layers[0]!.id);
    expect(out.overlays[0]!.id).not.toBe(source.overlays[0]!.id);
    expect(out.geometry.crop).toEqual(source.geometry.crop);
    expect(JSON.stringify(source)).toBe(before);
  });
});
