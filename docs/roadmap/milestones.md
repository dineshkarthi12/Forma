# Milestone tracker

Status: ✅ done (with evidence) · 🟡 partial · ⬜ not started. Details per
capability: [capability-matrix.md](capability-matrix.md).

| # | Milestone | Status | Evidence |
| --- | --- | --- | --- |
| 0 | Repository audit & planning | ✅ | Repo was empty; architecture, risks, roadmap in `docs/` |
| 1 | Brand & design system | ✅ | `@forma/design-system` (9 tests incl. WCAG contrast), `@forma/ui` (7 tests), RN theme |
| 2 | Web application foundation | ✅ | 28 routes build; Playwright marketing + auth tests; axe |
| 3 | Mobile application foundation | 🟡 | All screens, auth, picker, uploads; tsc + Hermes bundles. Device run outstanding |
| 4 | Desktop application foundation | ✅ | Electron E2E: isolation, recovery, import, export, save, local render |
| 5 | Backend & cloud foundation | ✅ | 19 API e2e tests on Postgres; workers 9 tests; S3 adapter untested live |
| 6 | Photo editing MVP | ✅ | image-engine 21 tests; web E2E edit→persist→export |
| 7 | Video editing MVP | ✅ | video-engine 29 tests (4 real FFmpeg renders); web E2E cloud render. Captions track (SRT/VTT, burn-in) ✅ |
| 8 | Advanced media engine | 🟡 | GPU (WebGL2) live preview ✅; RAW development with LibRaw on the server ✅; 16-bit pipeline + PNG/TIFF export ✅; desktop RAW (LibRaw WebAssembly) ✅; layers + masks + blend modes ✅; heal/clone ✅; text & shapes ✅; image layers ✅; Tamil text shaping ✅. 16-bit sources, desktop 16-bit export, desktop proxies pending |
| 9 | Colour & motion | 🟡 | Colour ✅ (workspace, scopes, shot match, clip grades in preview + render). Motion: keyframes + graph editor ✅ (all transform properties render per frame); shapes, masks, tracking pending |
| 10 | AI Studio | 🟡 | Queue/UI/adapters done; live provider verification needs keys |
| 11 | Collaboration & sync | 🟡 | Teams, roles, comments, approvals, review links, versions/merge, realtime WebSockets done; invite email delivery and presence pending |
| 12 | Mobile creative workflows | 🟡 | Photo editor on device proxy + server full-res export; realtime updates. Device testing, video editing, offline queue UI pending |
| 13 | Release readiness | 🟡 | CI workflow, Docker Compose; desktop installers for Linux/Windows/macOS built in CI with E2E on each packaged app, FFmpeg bundled and verified. Code signing/notarisation (needs certificates), store builds, monitoring pending |

## Ordering decision

Milestone 5 was built before the authenticated parts of 2–4 so that no
screen shipped with a fake backend. Engines for 6/7/9 are pure TypeScript and
were built and tested first.

## Recommended next steps

1. **M12/M3 completion:** run the Expo app on an Android device and iOS
   simulator; add the mobile photo editor using Skia shaders driven by the same
   `PhotoEdit` model.
2. **M8:** WebGL2 implementation of the tone pipeline with golden-image tests
   against the CPU engine; LibRaw adapter on desktop/server.
3. **M9:** colour workspace UI (wheels + waveform/parade/vectorscope panels,
   engines already exist); apply grades/LUTs in video renders via `lut3d`.
4. **M10:** configure provider keys and add a live smoke-test job.
5. **M11:** WebSocket events for job progress, comments and presence.
