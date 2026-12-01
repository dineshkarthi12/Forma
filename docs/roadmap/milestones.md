# Milestone tracker

Status legend: ✅ done (with evidence) · 🟡 in progress / partial · ⬜ not started

| # | Milestone | Status | Evidence / notes |
| --- | --- | --- | --- |
| 0 | Repository audit & planning | ✅ | Repo was empty. Architecture, risk register, capability matrix written. |
| 1 | Brand & design system | ⬜ | |
| 2 | Web application foundation | ⬜ | |
| 3 | Mobile application foundation | ⬜ | |
| 4 | Desktop application foundation | ⬜ | |
| 5 | Backend & cloud foundation | ⬜ | |
| 6 | Photo editing MVP | ⬜ | |
| 7 | Video editing MVP | ⬜ | |
| 8 | Advanced media engine | ⬜ | |
| 9 | Colour & motion | ⬜ | |
| 10 | AI Studio | ⬜ | |
| 11 | Collaboration & sync | ⬜ | |
| 12 | Mobile creative workflows | ⬜ | |
| 13 | Release readiness | ⬜ | |

## Ordering decision

Milestone 5 (backend) is built **before** the authenticated parts of
Milestones 2–4. Sign-in, projects and media screens must talk to a real API;
building them first would mean shipping fake flows, which the project rules forbid.
The engines needed by Milestones 6, 7 and 9 (`image-engine`, `color-engine`,
`video-engine`) are pure TypeScript with no UI dependency, so they are built
early and tested in isolation.

## First implementation tasks

1. Workspace tooling (pnpm, Turborepo, TypeScript base config).
2. `@forma/design-system` tokens → CSS variables, Tailwind preset, RN theme.
3. `@forma/shared` schemas and permission matrix.
4. Engines with unit tests: image, colour, video (+ FFmpeg-validated render).
5. Database schema + NestJS API with auth, workspaces, projects, uploads.
6. Web marketing site + app shell + photo editor wired to the engines.
7. Electron shell with secure IPC, local import, autosave/recovery.
8. Expo app: auth, projects, media picker + upload.
