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

**RAW:** browsers cannot decode camera RAW. Current support is the embedded
JPEG preview inside TIFF-based RAW files (CR2, NEF, ARW, DNG). Real demosaic
needs a native LibRaw adapter on desktop/server (`RawDecoder` interface,
not yet implemented). The UI must label RAW files as "embedded preview".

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
