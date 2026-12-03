# Media pipeline

## Image (FORMA Photo)

Non-destructive: the source pixels are never modified. An edit is a JSON
`PhotoEdit` (crop, rotation, basic tone, colour, curve, detail). The
`@forma/image-engine` pipeline renders it:

```
decode → (crop/rotate/flip) → linearise sRGB → white balance → exposure
→ highlights/shadows/whites/blacks → contrast → tone curve → HSL/vibrance/saturation
→ encode sRGB → sharpen/denoise (spatial) → output
```

Tone and colour work in linear light on Float32 buffers; the result is
re-encoded to sRGB 8-bit. Previews are rendered on a down-scaled proxy in a
Web Worker; export renders full resolution.

**RAW:** the media worker develops RAW files with LibRaw (`dcraw_emu -w -o 1
-q 3 -4`: camera white balance, sRGB primaries, AHD demosaic, linear 16-bit).
The PPM output is parsed directly and encoded to sRGB in our code, so no tool
in between applies colour management. Previews come from this development;
photo exports develop the RAW again at full resolution. Editing in the
browser uses the 2560 px developed preview. If LibRaw is missing, the
embedded camera JPEG is used and labelled.

**Desktop RAW (offline):** the Electron renderer develops RAW files itself with
LibRaw compiled to WebAssembly (`libraw-wasm`, worker + 1.4 MB `.wasm`, CSP
`'wasm-unsafe-eval'`). Settings mirror the server (camera WB, sRGB primaries,
AHD, 16-bit, no auto-brightening). libraw-wasm 1.6.0 ignores the `gamm` option
and always applies LibRaw's BT.709 curve (0.45, 4.5); `apps/desktop/src/renderer/src/raw.ts`
ports dcraw's `gamma_curve` constants and inverts that curve exactly, then the
shared `linearToSrgb8` encoder (image-engine) produces the editing source — the
same encoder the server uses.

**Retouch (heal/clone):** the first stage, on source pixels
(`image-engine/src/retouch.ts`). Spots apply in order on a copy of the source
(cached per source + spot list). Clone blends the sampled patch with a feathered
edge; heal adds a smooth correction field — the target−sample difference on the
patch border, interpolated inside by solving Laplace's equation with SOR on a
≤65² grid and upsampled — so texture comes from the sample and tone from the
surroundings. Geometry, tone and layers then run on the retouched pixels.

**Layers:** after the global pipeline (tone → grade → detail), visible layers
apply bottom to top on the float RGB buffer (`image-engine/src/layers.ts`).
Each layer computes a per-pixel mask — shape (whole/linear/radial) plus ordered
brush strokes (add: m + c·(1−m); erase: m·(1−c)), optional invert and luminance
range — then blends its colour (a local adjustment of the pixel, or a fill
colour) with a W3C blend mode, weighted by mask × opacity. Mask geometry is
stored in source coordinates; output→source mapping mirrors `renderGeometry`
(affine, solved once per render), so previews from proxies, full-resolution
exports and 16-bit exports agree.

**Text & shapes (overlays):** the last stage, composited onto the output in
output-frame coordinates (`image-engine/src/overlays.ts`). Fonts are bundled
(OFL; `scripts/fonts/build_fonts.py` converts @fontsource WOFF to minimal
TrueType + ASCII kerning pairs from GPOS) and read by a small TrueType parser
(`ttf.ts`: cmap 4/12, hmtx, simple + composite glyf). Glyph and shape outlines
are flattened and filled by an exact-area anti-aliasing rasterizer
(`raster.ts`, signed-area accumulation) — no platform text APIs, so every
platform renders identical pixels. The editor draws `renderOverlays()` (a
transparent RGBA layer from the same rasterizer) over GPU preview frames.

**Bit depth:** editing previews are 8-bit. `renderPhoto16` runs the same
pipeline on 16-bit data (transfer and tone tables sized for 16-bit precision)
for PNG/TIFF 16-bit exports, which the media worker encodes with exact
in-house encoders. RAW exports feed the linear 16-bit development straight in.

## Video (FORMA Video)

The timeline is data (`@forma/video-engine` `Timeline`): tracks → clips with
source in/out, timeline start, speed, transforms, opacity and audio gain.
Edit operations (trim, split, ripple, roll, slip, slide, move, snap) are pure
functions with unit tests.

Rendering compiles a timeline into an FFmpeg `filter_complex` graph
(`compileFfmpegRender`). The same compiler runs in the media-worker (cloud
render) and the desktop main process (local render). Output is validated
with `ffprobe` in tests (duration, streams, resolution, frame rate).

Browser preview plays source clips with `<video>` elements synchronised to
the playhead. Browser-side encode (WebCodecs) is planned, not implemented.

## Colour (FORMA Color)

Lift/gamma/gain/offset, contrast, saturation, temperature/tint and LUTs
(`.cube`, 1D/3D, trilinear interpolation) are implemented in
`@forma/color-engine` and applied to stills by the image pipeline. Scopes
(histogram, waveform, RGB parade, vectorscope) are computed from the actual
rendered pixels — never decorative. Working space: sRGB / Rec.709 display
referred (documented limitation; ACES/wide-gamut is Milestone 8).
