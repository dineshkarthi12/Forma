# Capability matrix

The honest source of truth for what works. Legend: ✅ implemented & tested ·
🟡 partial (limits noted) · 🧪 demo-only (labelled in UI) · ⬜ planned ·
⛔ not possible on this platform. "Evidence" names the test that proves it.

Platforms: **W** web · **D** desktop · **M** mobile · **S** server/workers.

## FORMA Photo

| Capability | W | D | M | Evidence / notes |
| --- | --- | --- | --- | --- |
| Import JPEG/PNG/WebP/TIFF/AVIF | ✅ | ✅ | ✅ upload | api `uploads…sniffs the real type`; desktop E2E |
| EXIF metadata (camera, lens, ISO, aperture, shutter, date), orientation | ✅ (S) | ⬜ | ✅ (S) | media-worker `extracts EXIF, honours orientation` |
| Camera RAW development | ✅ (S) | ✅ | ✅ (S) | LibRaw on the media worker (AHD demosaic, camera WB, sRGB, linear 16-bit → our sRGB encode): previews from the real development; full-res export developed from the RAW. Verified with a real Bayer DNG (scene reproduced within 1%) + web E2E. Editing in the browser uses a 2560 px developed preview. Falls back to the embedded JPEG (labelled) if LibRaw is absent. **Desktop develops RAW offline** with LibRaw compiled to WebAssembly (libraw-wasm 1.6.0, same settings; its fixed BT.709 output curve is inverted exactly to linear) — desktop E2E exports the DNG and matches the known scene within ±4/255. Desktop exports are 8-bit |
| HEIC | ⛔ server decode | ⬜ | upload only | sharp prebuilt lacks HEVC; asset marked FAILED with reason |
| White balance, exposure (+ highlight shoulder), contrast, highlights, shadows, whites, blacks | ✅ | ✅ | 🟡 | image-engine tests; web/desktop E2E; mobile: same engine on a 720 px proxy, bundled — not run on a device |
| Tone curves RGB/R/G/B (monotone) | ✅ | ✅ | ⬜ | color-engine `curves`; image-engine |
| HSL 8-band mixer, vibrance, saturation | ✅ | ✅ | ⬜ | image-engine `HSL red saturation…` |
| Sharpening, luminance + colour NR, vignette | ✅ | ✅ | ⬜ | image-engine `detail` |
| Crop (aspect lock), straighten with auto-fit, rotate, flip | ✅ | ✅ | ⬜ | image-engine `geometry` |
| Presets, auto tone, before/after, undo/redo | ✅ | ✅ | ⬜ | editor-core History; web E2E undo/redo |
| Live histogram from rendered pixels | ✅ | ✅ | ⬜ | color-engine `scopes` |
| Non-destructive edits saved to project versions | ✅ | ✅ (.forma) | ⬜ | web E2E reload persists; desktop E2E save |
| Full-res export JPEG/PNG/WebP (8-bit sRGB) | ✅ | ✅ | 🟡 server | web E2E checks SOF dimensions; desktop E2E; server photo-export job (worker test: orientation + exposure verified) used by mobile |
| Layers with masks and blend modes | ✅ | ✅ | 🟡 (S) | Masked **adjustment layers** (exposure, contrast, highlights, shadows, temperature, tint, saturation) and **colour-fill layers**; masks: whole image, linear gradient, radial (feather, angle), brush paint/erase (size, feather, flow) on any mask, invert, luminance range; 7 W3C blend modes (normal, multiply, screen, overlay, soft light, colour, luminosity); opacity, visibility, reorder; up to 16 layers. Masks live in source coordinates so they stay on the content through crop/rotate/flip. image-engine layer tests (coordinate mapping vs renderGeometry, masks, brush order, range, blend formulas, proxy vs full-res agreement, 16-bit, validation); web E2E (radial + invert + handle drag + painted brush + overlay, persisted across reload, full-res export decoded with FFmpeg); worker test (server PNG and 16-bit TIFF exports apply layers). Limits: layers render on the CPU (GPU live preview steps aside; live drags render at half resolution); brush masks rasterise at half output resolution; 20 000 brush points per mask; mobile renders layers made elsewhere but has no layer UI |
| Spot healing & cloning | ✅ | ✅ | 🟡 (S) | Circular heal/clone spots (size, feather, opacity), click to place with an **automatically chosen sample area** (border-matching search), both circles draggable/keyboard-nudgeable, Delete removes. Heal = sampled texture + membrane (Laplace) correction solved on a coarse grid so tone matches the surroundings; clone = feathered copy. Applied to source pixels before everything else, so spots follow crop/rotate/flip; the GPU live preview uses the retouched proxy. Engine tests: heal removes a blemish on a lighting gradient within 3 levels while clone from the same sample is off by > 30; texture kept; feather/opacity; geometry; 16-bit; auto-source; cache; validation. Web E2E (click → healed, Delete/Undo, reload, full-res export checked with FFmpeg); worker test (server export). Perf: 20 spots on 24 MP ≈ 0.3 s, cached across renders. Limits: circular spots only (no brush-shaped heal), no content-aware fill; up to 200 spots; mobile renders spots made elsewhere but has no heal UI |
| Text & shapes | ✅ | ✅ | 🟡 (S) | Text (4 bundled OFL fonts: Inter, Inter Bold, Playfair Display, JetBrains Mono; size, colour, opacity, alignment, letter spacing, line height, multi-line, rotation, kerning, soft drop shadow) and shapes (rectangle with corner radius, ellipse, line, arrow; fill and/or stroke). Rendered by FORMA's own TrueType parser + exact-area anti-aliasing rasterizer, so web, desktop, server and mobile exports are identical; positioned in the output frame (short-edge units) so previews match full resolution. On-canvas select, drag, resize/scale, rotate, endpoint handles, arrow keys, Delete; drawn over the GPU live preview. Engine tests (rasterizer areas vs exact geometry, font parsing/composites/kerning, glyph holes, alignment, shadow, crop/resolution independence, 16-bit, validation); web E2E (add/edit/move/resize, GPU mid-drag, reload, full-res export via FFmpeg); worker test (server export). Perf: 4 items ≈ 11 ms at 1600 px, 133 ms at 24 MP. Limits: Latin script only (no shaping engine, so Tamil/Devanagari/Arabic aren't supported yet); no custom font upload; no text outline; mobile renders but has no editing UI |
| Image layers (place another photo) | ✅ | ✅ | 🟡 (S) | Image layers place another project photo (web: other project photos; desktop: other imported photos, RAW developed locally) with position, size, rotation, opacity, blend modes and the full mask system (e.g. brush-erase part of it); placed in source coordinates so it follows crop/rotate/flip; the picture's own alpha is respected. Server exports load the referenced assets (≤ 4096 px). Engine tests (placement, rotation, alpha, flip, multiply, erase mask, missing picture skipped, proxy vs full-res); worker test; web E2E (add, drag, reload, full-res export). Limits: pictures are used at ≤ 2048 px in the editor and ≤ 4096 px in exports; no free-form warp; mobile renders without the picture |
| Tamil text (complex-script shaping) | ✅ | ✅ | 🟡 | Text overlays fall back per character to bundled Noto Sans Tamil (regular/bold, OFL) and Tamil runs are shaped with HarfBuzz (harfbuzzjs WebAssembly, MIT): conjuncts, pulli and pre-base vowel signs (e.g. கொ → ெ க ா) render correctly; Latin keeps Inter with kerning. Shaping is a separate entry (`@forma/image-engine/shaping`) enabled in the web render worker + editor, desktop and server exports. Engine tests (fallback, reordering, pulli merging); worker test (server export equals shaped render, differs from unshaped); web and desktop E2E compare the exported PNG with the engine's own shaped render (mean difference < 0.5). Mobile has no WebAssembly (Hermes), so Tamil there renders unshaped (legible, without conjunct forms) |
| Custom font upload; other complex scripts (Devanagari, Arabic…) | ⬜ | ⬜ | ⬜ | Shaping engine is in place; needs their fonts bundled |
| 16-bit export (PNG · TIFF) | ✅ (S) | ⬜ | ✅ (S) | Engine renders 16-bit end to end (identity round-trip ≤ 24/65535; > 5000 distinct levels through an edit); exact encoders verified by FFmpeg; RAW exports keep the 16-bit development (grey patch exact to 16-bit); web E2E |
| Print colour profiles (CMYK/ICC soft-proofing), 16-bit TIFF/PNG *sources* | ⬜ | ⬜ | ⬜ | 16-bit sources are decoded at 8 bits today |
| GPU (WebGL2) live preview | ✅ | ✅ | ⬜ | Pipeline baked into two 3D LUTs around the vignette + per-pixel geometry; golden test vs CPU (mean ≤ 0.5, p99 ≤ 4 codes, identity exact); E2E drag test. CPU worker stays authoritative (detail, scopes, export) |
| Batch export & sync edits | ✅ | ⬜ | ⬜ | Web: select photos in a project → export them together on the server (JPEG/PNG/WebP/PNG 16/TIFF 16, quality, long-edge limit; one job each, live progress) and **Download all photos (ZIP)** (built in the browser, stored entries); **Sync edits** copies chosen setting groups (light, colour, curve, detail, effects, grade, crop, layers, text, spots) from one photo to the others in a single saved version, retrying on version conflicts. Engine tests (group copying, fresh ids, source untouched), ZIP tests (validated by Python zipfile), web E2E (edit → sync → batch export → ZIP contents → synced exposure persisted). Desktop/mobile batch: not yet |

## FORMA Video

| Capability | W | D | M | Evidence / notes |
| --- | --- | --- | --- | --- |
| Import MP4/MOV/MKV/WebM, probe metadata | ✅ (S) | ✅ | ✅ upload | media-worker test; desktop E2E (ffprobe) |
| 720p H.264 proxies, thumbnails, waveforms | ✅ (S) | ⬜ | (S) | media-worker `probes video, generates…` |
| Multitrack timeline, linked A/V | ✅ | ✅ | ⬜ | video-engine `moves linked A/V` |
| Overwrite/insert, trim, ripple, roll, slip, slide, split, snapping, markers | ✅ | ✅ | ⬜ | video-engine ops tests (25) |
| Speed, reverse, fades, cross-dissolves, titles | ✅ | ✅ | ⬜ | render integration tests |
| Transform keyframes with bezier easing | ✅ | ✅ | ⬜ | keyframes + graph tests; **all five properties render per frame**: x/y in overlay, rotation on the clip's own clock, scale (per-frame scale padded to a constant box), opacity (per-frame alpha). Render test measures width and brightness at several frames against `evaluateProperty` (±4 px, ±10/255) and rotation on a clip starting mid-timeline |
| Preview playback | 🟡 | 🟡 | ⬜ | Canvas compositor over proxies; reversed clips preview as stills while playing |
| Render H.264 720p/1080p/2160p, ProRes 422, WAV | ✅ cloud | ✅ local | ⬜ | render tests validate with ffprobe + pixel/audio sampling; web E2E cloud render |
| Render cancellation | ✅ | ✅ | — | worker `skips jobs cancelled`; API cancel |
| Captions / subtitles track | ✅ | ✅ | ⬜ | Caption cues on the timeline (CC lane: click to seek, drag to move), cue editor (text, in/out from the playhead, delete), SRT and WebVTT import/export (round-trips to the frame; tags/BOM/CRLF handled), language tag, style (size, top/bottom, box), shown in the preview and **burned into renders** by FFmpeg/libass with the bundled Inter Bold (cloud and desktop). video-engine caption tests + real FFmpeg burn-in render test (text present only while each cue is on screen); web E2E (add/type → preview, import SRT, edit, export .srt exact, reload, cloud render checked frame by frame). Tamil and other complex scripts burn in correctly via libass shaping when a font covering them is installed on the render machine (fonts-noto-core in CI/setup); verified on Linux |
| Automatic captions (speech → text) | ⬜ | ⬜ | ⬜ | Planned with self-hosted Whisper (whisper.cpp, free). **Blocked here:** the official model download host (us.aws.cdn.hf.co) is not allowed in this environment |
| Video stabilisation | ✅ cloud | ✅ local | ⬜ | Per-clip “Stabilise on export” with smoothness. Two-pass FFmpeg vidstab: an analysis pass over exactly the frames the clip uses (same seek, speed and reverse chain), then vidstabtransform with a static optimal zoom so no edges show; render progress covers both passes. Render test on synthetic shaky footage: marker shake 17.8 px → 0.3 px. Web E2E enables it before a cloud render. Limit: the editor preview shows the original motion |
| Speed ramps (time remapping) | ✅ | ✅ | ⬜ | Keyframed, eased speed per video clip in the graph editor's Speed tab; the clip keeps its length and plays as much source as the ramp consumes (validated against the media). Split/trim keep every frame's source time exactly. Render: exact setpts time remap; ramped clips' audio is muted (preview too) with a visible note. Tests: ramp unit tests; real FFmpeg render where every output frame is within one source frame of the editor's mapping; web E2E (build ramp → cloud render). Limits: no pitch-preserving variable-speed audio; not combinable with reverse |
| Multicam, nested sequences | ⬜ | ⬜ | ⬜ | |
| Browser-side encode (WebCodecs) | ⬜ | — | — | |

## FORMA Color / Motion / AI

| Capability | Status | Evidence / notes |
| --- | --- | --- |
| Colour workspace: lift/gamma/gain/offset wheels, contrast/pivot/saturation, hue-vs-hue/sat/lum curves | ✅ W | web E2E `colour workspace…`; wheel maths + a11y tests |
| Clip grades on the video timeline (inspector wheels) | ✅ W/D | GPU (WebGL2 3D-LUT) preview verified by pixel E2E; render via baked 65³ LUT + FFmpeg `lut3d`, matches editor within 6 codes (render test) |
| .cube LUT parse (1D/3D) + apply with strength | ✅ W/D photo | color-engine; LUT upload validated by API test |
| Waveform, RGB parade, vectorscope (75% targets, skin line) | ✅ W | Computed from rendered pixels; shown in colour workspace |
| Shot matching against another project photo | ✅ W | color-engine test; web E2E |
| Node-based grading, ACES/wide-gamut management, LUTs on video clips | ⬜ | Photo LUTs work; clip LUT selection next |
| Motion graph editor | ✅ (W, D) | Value-over-time curves for opacity/scale/X/Y/rotation; drag keys (order-preserving) and bezier handles (monotone time, bounded overshoot); easing presets; full keyboard control; seeks the preview. Same evaluator as preview and render. Web E2E: keys, keyboard, preview brightness, handle drag → custom curve, persisted across reload |
| Shapes, masks, tracking, chroma key | ⬜ | M9 |
| AI provider adapters: OpenAI (images, Whisper captions), Stability (generate, remove bg, erase, inpaint, outpaint, upscale) | 🟡 | Request shapes tested with mocked transport; **not run against live services** (no keys in this environment) |
| AI job queue, progress, accept/reject, retry, plan limits | ✅ | API + ai-worker tests |
| Demo mode (classical Lanczos upscale / median denoise) | 🧪 | Labelled "Demo · not AI" everywhere |
| Text/image-to-video, frame interpolation | ⬜ | |

## FORMA Studio & platform

| Capability | Status | Evidence |
| --- | --- | --- |
| Auth (Argon2id, hashed opaque sessions, cookie/bearer, CSRF header, rate limit) | ✅ | api auth tests, rate-limit test |
| Workspaces, 8 roles, server-side RBAC, invites | ✅ | api RBAC test |
| Projects, versions, optimistic concurrency, 3-way merge | ✅ | api parallel-save test; project-core merge tests |
| Resumable chunked uploads, signature sniffing, quotas | ✅ | api uploads tests; api-client uploader tests |
| Signed private downloads with Range | ✅ | api signed files test |
| Comments (time-coded), approvals, review links, notifications, activity log | ✅ | api RBAC test; review link test |
| Folders, collections, tags, ratings, flags, favourites | ✅ | api media test |
| Storage: filesystem | ✅ | storage tests |
| Storage: S3-compatible | 🟡 | Implemented with AWS SDK; not exercised against S3/MinIO here |
| Real-time updates (WebSockets) | ✅ W/M · ⬜ D | Single-use tickets, origin check, membership-checked subscriptions, Redis pub/sub across API instances and workers; API realtime tests; web E2E (comment from another session appears live); mobile bundled. Missed events are not replayed — clients refetch, and slow polling remains as fallback. Desktop is local-first (no cloud session yet) |
| Email delivery (invites) | ⬜ | Invite link shown to inviter |
| Payments | ⬜ | Plans exist; checkout returns PROVIDER_UNAVAILABLE |
| Malware scanning | ⬜ | Hook point in upload completion |

## Platforms

| Capability | Status | Evidence |
| --- | --- | --- |
| Web marketing site (14 routes) | ✅ | Playwright + axe (no serious violations) |
| Web app | ✅ | Playwright journeys (photo, video, auth) |
| Desktop: secure IPC, local import, .forma save/open, autosave + crash recovery, menus, local render | ✅ Linux/Xvfb | Electron E2E |
| Desktop installers | ✅ Linux · Windows · macOS (unsigned) | electron-builder: Linux AppImage + .deb, Windows NSIS (x64), macOS DMG/ZIP (arm64 + x64). `.github/workflows/desktop.yml` builds each natively and runs the **full desktop E2E against the packaged app** on all three (import, photo export, FFmpeg render, project save, crash recovery, RAW via WebAssembly from app.asar) — all passing; installers uploaded as workflow artifacts. Also verified locally against the AppImage. **Unsigned** until certificates are provided (CSC_LINK / CSC_KEY_PASSWORD; Apple notarisation not configured), so SmartScreen/Gatekeeper warn. **FFmpeg 9.1 is bundled** in every installer (fetched in CI: BtbN GPL builds for Windows/Linux with published checksums verified; Martin Riedl static builds for macOS arm64/x64), each run to verify the features FORMA uses; the packaged-app E2E runs in strict mode and asserts the bundled copy is used — passing on all three. GPL notice with source links ships beside the binaries. macOS builds lack vid.stab, so stabilisation is skipped on Mac exports with a visible note |
| Mobile: onboarding, auth, tabs, projects, media, native picker/camera, resumable upload | 🟡 | tsc + unit test + Metro/Hermes bundles for Android & iOS. **Not run on a device/simulator** in this environment |
| Mobile photo editing (light, colour, detail, crop/rotate/straighten, presets, hold-to-compare, undo, autosave with merge, server export) | 🟡 | Typecheck + Android/iOS Hermes bundles. **Not run on a device**; on-device render speed unmeasured |
| Mobile video editing, offline queue UI | ⬜ | SyncQueue engine exists and is tested |

## Performance (measured, CPU, Node 22, 4 vCPU)

`node packages/image-engine/bench/render.bench.mjs` — CPU, full edit incl. detail:
1.7 MP ≈ 480 ms, 12 MP ≈ 3.2 s; tone-only 1.7 MP ≈ 270 ms. While adjusting,
the WebGL2 path draws each change in a few milliseconds plus ~10 ms of LUT
baking; the CPU worker then replaces the frame with the full-quality render.
Export remains CPU (full resolution, with detail).
