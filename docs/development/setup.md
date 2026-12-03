# Development setup

Requirements: Node 22+, pnpm 10, PostgreSQL 16, Redis 7, FFmpeg/ffprobe and
LibRaw's `dcraw_emu` on PATH (Debian/Ubuntu: `apt-get install ffmpeg libraw-bin fonts-noto-core` — Noto supplies glyphs for non-Latin burned-in captions such as Tamil;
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

## Desktop installers

```bash
pnpm turbo run build --filter=@forma/desktop^...   # workspace packages
pnpm --filter @forma/desktop package:linux        # AppImage + .deb  (Linux)
pnpm --filter @forma/desktop package:win          # NSIS .exe        (Windows; needs Wine on Linux)
pnpm --filter @forma/desktop package:mac          # DMG + ZIP        (macOS only)
FORMA_DESKTOP_EXECUTABLE=$PWD/apps/desktop/release/linux-unpacked/forma \
  xvfb-run -a pnpm --filter @forma/desktop e2e     # E2E against the packaged app
```

Output goes to `apps/desktop/release/`. Everything the app needs is bundled
by electron-vite into `out/` (all libraries are devDependencies), so the
installers ship no `node_modules`. The icon is generated from the brand mark:
`pnpm --filter @forma/desktop icon`. `.github/workflows/desktop.yml` builds all
three platforms natively and tests each packaged app. Signing happens only when
`CSC_LINK` / `CSC_KEY_PASSWORD` secrets are set; otherwise installers are unsigned
(Windows SmartScreen and macOS Gatekeeper will warn).
