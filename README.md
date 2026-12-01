# FORMA — Professional Creative Studio

**Create Without Limits.** Photo editing, video editing, colour, motion and AI
tools for film production companies, studios and photographers — on the web,
desktop (Windows/macOS) and mobile (iOS/Android), on one shared platform.

![FORMA web](docs/screenshots/web-home.png)

| Photo editor | Video editor |
| --- | --- |
| ![Photo](docs/screenshots/web-photo-editor.png) | ![Video](docs/screenshots/web-video-editor.png) |

## What's in the box

| | |
| --- | --- |
| `apps/web` | Next.js marketing site + browser workspace (photo editor, timeline, media, AI Studio, team) |
| `apps/desktop` | Electron app: local media, `.forma` projects, autosave + crash recovery, local FFmpeg renders |
| `apps/mobile` | Expo app: auth, projects, media, native picker/camera, resumable uploads |
| `apps/api` | NestJS REST API on PostgreSQL (Prisma): auth, RBAC, projects/versions, uploads, jobs, review |
| `apps/media-worker` · `apps/ai-worker` | BullMQ workers: thumbnails, proxies, waveforms, cloud renders, AI jobs |
| `packages/*` | Shared engines (image, colour, video), design system, UI, API client, storage, AI adapters |

**Honesty policy:** capabilities are listed in
[docs/roadmap/capability-matrix.md](docs/roadmap/capability-matrix.md) as
implemented, partial, demo or planned — each with the test that proves it.
Nothing is presented in the product as working unless it is.

## Quick start

See [docs/development/setup.md](docs/development/setup.md).

```bash
pnpm install && cp .env.example .env && pnpm db:migrate && pnpm build
pnpm -r --workspace-concurrency=1 test
```

## Docs

- Architecture: [overview](docs/architecture/overview.md) · [sync](docs/architecture/sync.md) · [media pipeline](docs/architecture/media-pipeline.md) · [security](docs/architecture/security.md)
- [API reference](docs/api/README.md) · [Design tokens](docs/design-system/tokens.md) · [Testing](docs/testing/strategy.md)
- [Milestones](docs/roadmap/milestones.md) · [Risks](docs/roadmap/risk-register.md)
