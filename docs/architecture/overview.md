# FORMA — System Architecture

> Status: living document. Updated at the end of every milestone.

## 1. Starting point (Milestone 0 audit)

The repository was empty when work began: no commits, no source, no existing
framework, backend or design system. Nothing had to be migrated. All
architecture below is new.

Development environment at audit time: Node 22, pnpm 10, FFmpeg 6.1, PostgreSQL 16,
Redis 7, Docker, Chromium/Playwright and Xvfb (so Electron can be exercised headless).

## 2. Shape of the system

```
                ┌─────────────┐   ┌──────────────┐   ┌───────────────┐
                │ FORMA Web   │   │ FORMA Mobile │   │ FORMA Desktop │
                │ Next.js     │   │ Expo / RN    │   │ Electron      │
                └──────┬──────┘   └──────┬───────┘   └──────┬────────┘
                       │  @forma/api-client (typed, shared) │
                       └──────────────┬─────────────────────┘
                                      │ HTTPS (REST) + WebSocket (later)
                              ┌───────▼────────┐
                              │  apps/api       │  NestJS — auth, RBAC, projects,
                              │                 │  media, uploads, jobs, review
                              └──┬─────┬────┬───┘
                    Prisma       │     │    │  BullMQ (Redis)
               ┌─────────────────▼┐  ┌─▼────▼──────────┐
               │ PostgreSQL        │  │ media-worker    │ ffprobe/ffmpeg/sharp:
               │ (metadata, ACL,   │  │ ai-worker       │ metadata, thumbnails,
               │  versions, jobs)  │  └───────┬─────────┘ proxies, renders, AI jobs
               └───────────────────┘          │
                              ┌───────────────▼────────────┐
                              │ Object storage (StorageAdapter) │
                              │ local FS (dev) · S3-compatible  │
                              └────────────────────────────────┘
```

### Principles

1. **Engines are platform-independent TypeScript.** Image math, colour math,
   the timeline model and the FFmpeg render compiler live in packages with no
   DOM/Node/RN dependencies. Web, desktop, mobile and workers run *the same*
   code, so a grade looks the same everywhere and is tested once.
2. **The server is the authority.** Permissions, file-type verification,
   quotas and job state are decided server-side. Clients only render state.
3. **Heavy work is off the UI thread.** Web/desktop use Web Workers for pixel
   pipelines; long renders run in the media-worker (or the desktop main
   process via a child FFmpeg process), never in the renderer.
4. **Adapters at every external boundary.** Storage, AI providers and media
   processors are interfaces with swappable implementations. Missing
   credentials produce an explicit `unavailable` state — never fake output.
5. **Honest capability reporting.** `docs/roadmap/capability-matrix.md` is the
   source of truth for what is implemented, partial, demo-only or planned.

## 3. Monorepo layout

| Path | Purpose |
| --- | --- |
| `apps/web` | Next.js marketing site + authenticated browser workspace |
| `apps/mobile` | Expo Router app for Android/iOS |
| `apps/desktop` | Electron shell (main / preload / renderer) |
| `apps/api` | NestJS REST API |
| `apps/media-worker` | BullMQ worker: probe, thumbnail, proxy, render |
| `apps/ai-worker` | BullMQ worker: AI jobs through `@forma/ai-adapters` |
| `packages/design-system` | Design tokens → CSS variables, Tailwind preset, RN theme |
| `packages/ui` | React DOM component library (web + desktop renderer) |
| `packages/shared` | Zod schemas, DTO types, roles/permissions, error codes |
| `packages/api-client` | Typed HTTP client used by all three apps |
| `packages/database` | Prisma schema, migrations, generated client |
| `packages/editor-core` | Command/undo-redo history, document helpers |
| `packages/image-engine` | Non-destructive photo pipeline on RGBA buffers |
| `packages/color-engine` | Grading math, LUT (.cube) parsing/application, scopes |
| `packages/video-engine` | Timeline model, edit operations, FFmpeg render compiler |
| `packages/project-core` | Project document schema, versioning, sync/conflicts |
| `packages/ai-adapters` | Provider-independent AI interfaces + registry |
| `packages/storage` | StorageAdapter (filesystem, S3) + signed URLs |
| `packages/editor-ui` | Shared editor React components (photo/video/colour panels) |

**Deviation from the suggested structure (with reasons):**

- `types` is merged into `shared`: types are inferred from the Zod schemas
  that validate them, so a separate package would duplicate definitions.
- `authentication` lives in `apps/api` (server) + `api-client` (client). A
  package shared by both sides would risk shipping server secrets logic to clients.
- `utilities` is merged into `shared` to avoid a grab-bag package.
- `media-management` concerns are split between `storage` (bytes) and
  `project-core` (metadata/versions).
- `motion-engine` is not created yet; keyframe interpolation lives in
  `video-engine` (it animates clip transforms). It splits out in Milestone 9.
- `editor-ui` is added so web and the desktop renderer share editor panels
  rather than duplicating them.

Dependency direction (no cycles, enforced by review + build order):

```
design-system ← ui ← editor-ui ← apps/web, apps/desktop
shared ← api-client ← apps/*
editor-core, image-engine, color-engine ← editor-ui, apps/*
video-engine ← color-engine (grade filters in renders)
project-core ← shared, video-engine, image-engine
database ← apps/api, workers
storage ← apps/api, workers
```

## 4. Package build strategy

Library packages are compiled with `tsup` into ESM + CJS + `.d.ts` (`dist/`).
Turborepo builds dependencies first (`dependsOn: ["^build"]`). Package unit
tests run with Vitest against `src/` directly. CJS output exists because
NestJS compiles to CommonJS.

## 5. Platform notes

- **Web** — Next.js App Router. The API is reached through a same-origin
  rewrite (`/api/*` → API) so the session cookie is `HttpOnly`, `SameSite=Lax`
  and never readable by JavaScript.
- **Mobile** — Expo Router; bearer session token kept in `expo-secure-store`.
  The workspace uses `node-linker=hoisted` because Metro resolves hoisted
  `node_modules` most reliably.
- **Desktop** — Electron with `contextIsolation`, `sandbox`, no
  `nodeIntegration`; the preload exposes a small typed API, and every IPC
  payload is validated with Zod in the main process. Media processing runs in
  the main process via child FFmpeg processes, not in the renderer.

See also: `sync.md`, `media-pipeline.md`, `security.md`.
