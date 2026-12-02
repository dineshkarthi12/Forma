# FORMA REST API

Base URL: `http://localhost:4000` (web uses the same-origin proxy `/api`).
Auth: `Authorization: Bearer <token>` (mobile/desktop) or the `forma_session`
HttpOnly cookie (web; state-changing requests must send `X-Forma-Client`).
Errors: `{ "error": { "code", "message", "details?", "requestId" } }`.
Request/response types: `packages/shared/src/schemas.ts`; typed client: `@forma/api-client`.

| Area | Endpoints |
| --- | --- |
| Health | `GET /health` |
| Auth | `POST /auth/signup` · `POST /auth/signin` · `POST /auth/signout` · `GET /auth/me` · `GET /auth/sessions` · `DELETE /auth/sessions/:id` |
| Workspaces | `GET/POST /workspaces` · `GET/PATCH /workspaces/:wid` · `GET /workspaces/:wid/members` · `PATCH/DELETE /workspaces/:wid/members/:uid` · `GET/POST /workspaces/:wid/invites` · `DELETE /workspaces/:wid/invites/:id` · `GET /invites/:token` · `POST /invites/:token/accept` · `GET /workspaces/:wid/activity` |
| Projects | `GET/POST /workspaces/:wid/projects` · `GET/PATCH/DELETE /projects/:pid` · `GET/POST /projects/:pid/versions` (409 `VERSION_CONFLICT` with head) · `GET /projects/:pid/versions/:n\|head` |
| Media | `GET /workspaces/:wid/media` · `GET/PATCH/DELETE /media/:id` · `GET /media/:id/download` · `GET /media/:id/waveform` · `GET/POST /workspaces/:wid/folders` · `GET/POST /workspaces/:wid/collections` · `POST /collections/:cid/items` |
| Uploads | `POST /workspaces/:wid/uploads` · `GET /uploads/:id` · `PUT /uploads/:id/parts/:n` (octet-stream) · `POST /uploads/:id/complete` · `DELETE /uploads/:id` |
| Files | `GET /files/*key?exp&sig[&dl]` (signed, Range-capable) |
| Exports | `POST/GET /projects/:pid/exports` · `POST /projects/:pid/photo-exports` (full-res render of a photo's saved edit) · `GET /exports/:id` · `POST /exports/:id/cancel` |
| AI | `GET /ai/providers` · `GET /workspaces/:wid/ai/usage` · `GET/POST /workspaces/:wid/ai/jobs` · `GET /ai/jobs/:id` · `POST /ai/jobs/:id/decision` · `POST /ai/jobs/:id/retry` |
| Collaboration | `GET/POST /projects/:pid/comments` · `PATCH/DELETE /comments/:id` · `GET/POST /projects/:pid/approvals` · `POST /projects/:pid/review-links` · `DELETE /review-links/:id` · `GET /review/:token` (public) |
| Notifications | `GET /notifications` · `POST /notifications/:id/read` · `POST /notifications/read-all` |
| Realtime | `POST /realtime/ticket` → `{ ticket, url }`; then WebSocket `url?ticket=…` (single use, 60 s). Client messages: `subscribe`/`unsubscribe {workspaceId}`, `ping`. Server: `ready`, `subscribed`, `event {event}`. Events: `media.updated`, `export.updated`, `ai.updated`, `comment.created`, `project.saved`, `notification` (types in `packages/shared/src/realtime.ts`) |
| Billing | `GET /billing/plans` · `GET /workspaces/:wid/subscription` · `POST /workspaces/:wid/checkout` (503 until payments are configured) |

Rate limits: 600 req/min/IP globally; 10/min on sign-in and sign-up.
