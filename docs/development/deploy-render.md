# Deploying the backend to Render

The website runs on Vercel (see [deploy-vercel.md](deploy-vercel.md)). The
backend — the NestJS API, the media worker (FFmpeg, LibRaw), the AI worker,
PostgreSQL and Redis — runs on Render from the Blueprint in
[`render.yaml`](../../render.yaml).

## What the Blueprint creates

| Resource | Type | Plan in `render.yaml` | Notes |
|---|---|---|---|
| `forma-api` | Docker web service | `standard` (2 GB) | API + media worker + AI worker in one container (`FORMA_ROLE=all`), 10 GB persistent disk at `/data` for uploads and exports |
| `forma-db` | PostgreSQL 16 | `basic-256mb` | Migrations run automatically at each start |
| `forma-redis` | Key Value (Redis) | `free` | Job queues and live updates; `noeviction` |

Why one container: the API and the workers must see the same files. With
filesystem storage on one disk there is no S3/R2 account to set up. To split
them later, switch to `STORAGE_DRIVER=s3` (S3, R2, MinIO…) and run separate
services with `FORMA_ROLE=api`, `media` and `ai`. The S3 adapter has not
been tested against a real bucket yet.

Why `standard`: in a local run of the image, memory peaked at about 625 MB
while rendering short 720p clips. Render's 512 MB instance would be killed
during renders. Longer or 4K renders need more. Check current prices on
Render's pricing page before you create the Blueprint.

The free Key Value plan does not persist data: if Redis restarts, queued or
running jobs are lost and have to be retried from the app. Accounts,
projects and files are not affected, because they live in PostgreSQL and on
the disk.

## Steps

1. Push this repository to GitHub (already done if you are reading it there).
2. In Render: **New → Blueprint**, connect the GitHub repository and choose the
   branch to deploy. Render reads `render.yaml`.
3. When asked for values, set:
   - `CORS_ORIGINS`: your website address, e.g. `https://forma-videos.vercel.app`
     (comma-separate several; no trailing slash).
   - `OPENAI_API_KEY` / `STABILITY_API_KEY`: leave empty unless you have keys.
4. Apply. The first build takes several minutes, because the image installs
   FFmpeg and builds the server packages. When it is live,
   `https://<your-service>.onrender.com/health` returns `{"status":"ok","db":"ok",…}`.
5. In Vercel: **Settings → Environment Variables**, set
   `FORMA_API_ORIGIN` to `https://<your-service>.onrender.com` (no trailing
   slash), then **Redeploy**. The value is read at build time.
6. Open the website and create an account.

## Environment the server sets for itself

`infrastructure/docker/start.mjs` reads Render's `RENDER_EXTERNAL_URL` and
defaults:

- `FILES_PUBLIC_URL` to `https://<service>.onrender.com/files` (signed
  download links);
- `REALTIME_PUBLIC_URL` to `wss://<service>.onrender.com/realtime` (live
  updates).

Set either one explicitly if you put a custom domain in front.

## Notes

- **Uploads through Vercel:** the website sends uploads in 4 MB parts through
  its `/api` proxy, because Vercel caps request bodies at about 4.5 MB.
  Downloads and previews go straight to Render through signed URLs.
- **Rate limits:** `TRUST_PROXY=2` trusts Render's load balancer and Vercel's
  proxy for the client IP. Someone calling the Render URL directly can forge
  that header and get around per-IP limits. Accounts are still protected by
  password hashing (argon2) and the throttler.
- **Image size:** the image is large (~3.7 GB), because the hoisted pnpm
  layout installs the whole workspace's dependencies. It works, but builds
  are slow; trimming it is a later optimisation.
- **Not verified on Render itself:** the image was built and run locally
  (Ubuntu 24.04, FFmpeg 6.1 with vid.stab, LibRaw) with PostgreSQL 16 and
  Redis 7. Web E2E specs for sign-up, uploads, photo/RAW/16-bit export,
  video render, grading, captions, speed ramps and live updates passed
  against it. The `render.yaml` field names and plan names could not be
  checked against Render's live schema from the build environment. If Render
  rejects a field, create the three resources by hand with the same settings:
  a Docker web service using `infrastructure/docker/server.Dockerfile` with
  the repository root as context, a disk at `/data`, and the env vars above.

## Running the image anywhere else

```sh
docker build -f infrastructure/docker/server.Dockerfile -t forma-server .
docker run -p 4000:4000 -v forma-data:/data \
  -e DATABASE_URL=postgresql://… -e REDIS_URL=redis://… \
  -e FILE_SIGNING_SECRET=<32+ random chars> -e CORS_ORIGINS=https://your-site \
  -e FILES_PUBLIC_URL=https://api.your-site/files -e REALTIME_PUBLIC_URL=wss://api.your-site/realtime \
  -e COOKIE_SECURE=true forma-server
```

This works on any VM with Docker (often cheaper than a 2 GB managed instance).
