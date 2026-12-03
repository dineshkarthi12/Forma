# FORMA server image: REST API + media worker + AI worker.
# Build from the repository root:  docker build -f infrastructure/docker/server.Dockerfile -t forma-server .
# FORMA_ROLE picks what runs: all (default) | api | media | ai — see start.mjs.
FROM node:22-bookworm-slim AS node

FROM ubuntu:24.04
# Node.js 22 from the official image (same binary, glibc-compatible with Ubuntu 24.04).
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/corepack/dist/corepack.js /usr/local/bin/corepack \
  && ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm

# FFmpeg 6.1 with vid.stab (stabilisation) for previews and renders, LibRaw's
# dcraw_emu for camera RAW, OpenSSL for Prisma, tini to reap processes.
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ffmpeg libraw-bin openssl ca-certificates tini \
  && rm -rf /var/lib/apt/lists/*

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    ELECTRON_SKIP_BINARY_DOWNLOAD=1 \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    CI=1
RUN corepack enable
WORKDIR /app

COPY . .
# Only the server apps and the packages they use (not web, desktop or mobile).
RUN pnpm install --frozen-lockfile \
      --filter forma --filter "@forma/api..." --filter "@forma/media-worker..." --filter "@forma/ai-worker..." \
  && pnpm turbo run build --filter=@forma/api --filter=@forma/media-worker --filter=@forma/ai-worker \
  && pnpm store prune

ENV NODE_ENV=production \
    PORT=4000 \
    STORAGE_ROOT=/data/storage \
    FFMPEG_PATH=ffmpeg \
    FFPROBE_PATH=ffprobe \
    DCRAW_EMU_PATH=dcraw_emu
EXPOSE 4000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "infrastructure/docker/start.mjs"]
