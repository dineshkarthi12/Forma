# Risk register

| ID | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| R1 | Scope: a Photoshop+Premiere+Resolve-class suite is years of work for a large team. | Certain | High | Strict milestones, capability matrix separating implemented / partial / planned; no feature claimed without tests. |
| R2 | Camera RAW decode is unavailable in browsers/JS. | Certain | High | Embedded-preview extraction now; native LibRaw adapter on desktop/server (Milestone 8). Label RAW honestly in UI. |
| R3 | Pro codecs (ProRes, DNxHR, MKV) unsupported by browser `<video>`. | Certain | High | Server/desktop FFmpeg proxies (H.264) for browser preview; originals kept untouched. |
| R4 | JS pixel processing too slow for large images. | High | Medium | Worker threads + proxy-resolution previews now; WebGL/WebGPU shader path in Milestone 8; Skia shaders on mobile. |
| R5 | React Native in a pnpm monorepo (module resolution, duplicate React). | Medium | Medium | `node-linker=hoisted`; single React 19.0.x across workspace; Metro `watchFolders`. |
| R6 | Mobile cannot be run on a physical device in the CI/cloud container. | Certain | Medium | Type-check + unit tests + `expo export` bundle build as evidence; device testing is a documented manual step. |
| R7 | Electron security (IPC abuse, remote code). | Medium | High | Context isolation, sandbox, Zod-validated IPC, CSP, no remote URLs. |
| R8 | AI provider credentials unavailable. | High | Medium | Provider-agnostic adapters; `unavailable` status surfaced in UI; demo mode clearly labelled and never presented as real output. |
| R9 | Large uploads failing on mobile networks. | High | Medium | Chunked resumable uploads with per-part retry. |
| R10 | Colour accuracy across platforms. | Medium | High | One shared TS colour pipeline; golden-value tests; documented working space (sRGB/Rec.709). |
| R11 | Dependency major-version churn (TS 7, Prisma 7, Nest 12 released). | Medium | Low | Pinned to the newest stable line of well-understood majors; upgrade path tracked here. |
| R12 | Electron/Prisma binary downloads blocked in restricted networks. | Low | Medium | Verified GitHub releases reachable; Docker images for API/workers as fallback. |
