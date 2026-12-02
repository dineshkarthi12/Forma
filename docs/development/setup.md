# Development setup

Requirements: Node 22+, pnpm 10, PostgreSQL 16, Redis 7, FFmpeg/ffprobe and
LibRaw's `dcraw_emu` on PATH (Debian/Ubuntu: `apt-get install ffmpeg libraw-bin`;
macOS: `brew install ffmpeg libraw`). Without LibRaw the worker falls back to
embedded RAW previews. `DCRAW_EMU_PATH` overrides the binary location.
`infrastructure/docker/docker-compose.yml` starts Postgres, Redis and MinIO.

```bash
pnpm install
cp .env.example .env            # set FILE_SIGNING_SECRET to a long random string
docker compose -f infrastructure/docker/docker-compose.yml up -d   # or local services
pnpm db:migrate                 # applies Prisma migrations
pnpm build                      # builds packages and apps (Turborepo)

pnpm --filter @forma/api start            # :4000
pnpm --filter @forma/media-worker start   # media + render queue
pnpm --filter @forma/ai-worker start      # AI queue
pnpm --filter @forma/web dev              # :3000
pnpm --filter @forma/desktop dev          # Electron
pnpm --filter @forma/mobile start         # Expo (set EXPO_PUBLIC_API_URL to your machine's LAN IP)
```

Package builds use tsup (ESM + CJS + d.ts). Apps consume built packages, so run
`pnpm build:packages` after changing a package (or `pnpm dev` for watch mode).

React is pinned to 19.0.0 for the whole workspace (`pnpm-workspace.yaml`
overrides) because React Native 0.79 requires that exact version.
