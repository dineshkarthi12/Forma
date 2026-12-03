# Deploying the web app to Vercel

FORMA's web app (`apps/web`, Next.js) can run on Vercel. The rest of the stack
— the NestJS API (with WebSockets), the media/AI workers (FFmpeg, LibRaw),
PostgreSQL and Redis — are long-running services and must be hosted elsewhere
— see [deploy-render.md](deploy-render.md) for a ready Render Blueprint and
Docker image.

## Vercel project settings

1. **Root Directory:** `apps/web` (Settings → Build and Deployment). Keep
   "Include files outside the root directory" enabled: the app builds the
   workspace packages it uses.
2. Framework, install and build commands come from `apps/web/vercel.json`
   (install at the repository root, then `turbo build --filter=@forma/web`).
3. **Environment variable:** `FORMA_API_ORIGIN` = the public URL of your API,
   e.g. `https://api.example.com`. It is read at build time (rewrites and the
   Content-Security-Policy), so set it before deploying and redeploy after
   changing it. The API's `CORS_ORIGINS` must include your Vercel domain.
   `turbo.json` declares this variable for the build task; without that,
   Turborepo's strict env mode would hide it from `next build`.

Without a reachable API the marketing pages work, but sign-up/sign-in and the
editors fail, showing "Can't reach the FORMA server".
