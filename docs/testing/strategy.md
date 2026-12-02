# Testing strategy

| Layer | Tool | What | Command |
| --- | --- | --- | --- |
| GPU golden | Playwright (real Chromium, WebGL2) | GPU preview vs CPU engine, pixel statistics | `pnpm --filter @forma/editor-ui test:gpu` |
| Unit (engines, packages) | Vitest | Pure logic with golden values; FFmpeg renders validated by ffprobe and pixel/audio sampling | `pnpm test` |
| UI components | Vitest + Testing Library (jsdom) | ARIA semantics, keyboard, focus trap, editor ops | `pnpm --filter @forma/ui test` |
| API integration | Vitest + Supertest + real Postgres (`forma_test`) | Auth, RBAC, uploads, versions, jobs | `pnpm --filter @forma/api test` |
| Workers | Vitest + real Postgres (`forma_worker_test`), FFmpeg, sharp | Media processing, renders, AI jobs | `pnpm --filter @forma/media-worker test` |
| Web E2E | Playwright + axe | Real stack: web + API + media worker | `pnpm --filter @forma/web e2e` |
| Desktop E2E | Playwright `_electron` under Xvfb | Built app, dialogs mocked in main process | `pnpm --filter @forma/desktop build && xvfb-run -a pnpm --filter @forma/desktop e2e` |
| Mobile | tsc, Vitest, `expo export` | Type safety, codecs, full Metro/Hermes bundle | `pnpm --filter @forma/mobile bundle:android` |

Test databases are truncated (never reset/dropped) by the suites, which refuse
to run against any database whose name lacks `test`.

Web E2E prerequisites: Postgres, Redis, `apps/api` and `apps/media-worker`
running, web on :3000. If Playwright's browser build differs from a
pre-installed one, set `PW_CHROMIUM_PATH`.

Not yet automated: device tests for mobile (Detox/Maestro planned), visual
regression, load tests.
