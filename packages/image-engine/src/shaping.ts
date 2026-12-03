/**
 * Complex-script text shaping for overlays (Tamil today) with HarfBuzz
 * (harfbuzzjs, WebAssembly). Separate entry point so the core engine stays
 * synchronous and WebAssembly-free (React Native/Hermes cannot load it):
 *
 *   import { enableTextShaping } from "@forma/image-engine/shaping";
 *   await enableTextShaping();
 */
// Imported by package name (external in the build) so fonts ship once, in the core bundle.
import { embeddedFontBytes, setTextShaper, type OverlayFont, type ShapedRun } from "@forma/image-engine";

let ready: Promise<boolean> | null = null;

export function enableTextShaping(): Promise<boolean> {
  ready ??= (async () => {
    try {
      const hb = await import("harfbuzzjs");
      const fonts = new Map<OverlayFont, InstanceType<typeof hb.Font>>();
      const fontFor = (key: OverlayFont) => {
        let f = fonts.get(key);
        if (!f) {
          const bytes = embeddedFontBytes(key);
          f = new hb.Font(new hb.Face(new hb.Blob(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)));
          fonts.set(key, f);
        }
        return f;
      };
      setTextShaper((key, text): ShapedRun => {
        const buffer = new hb.Buffer();
        buffer.addText(text);
        buffer.guessSegmentProperties();
        hb.shape(fontFor(key), buffer);
        const infos = buffer.getGlyphInfos(), pos = buffer.getGlyphPositions();
        const glyphs: ShapedRun["glyphs"] = [];
        let pen = 0;
        for (let i = 0; i < infos.length; i++) {
          glyphs.push({ glyph: infos[i]!.codepoint, x: pen + pos[i]!.xOffset, y: pos[i]!.yOffset });
          pen += pos[i]!.xAdvance;
        }
        return { glyphs, advance: pen };
      });
      return true;
    } catch {
      return false; // no WebAssembly / wasm not reachable: glyph-by-glyph fallback stays in place
    }
  })();
  return ready;
}
