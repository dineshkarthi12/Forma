# Projects, media and synchronisation

## What lives where

| Kind | Stored in | Uploaded by default? |
| --- | --- | --- |
| Project document (edit stack, timeline JSON) | Postgres `ProjectVersion.document` (JSONB) | Yes — small |
| Project metadata (name, owner, status) | Postgres `Project` | Yes |
| Original media (camera files, RAW, video) | Object storage `originals/` | **Opt-in on desktop**; yes on web/mobile (they have no other copy) |
| Thumbnails / previews | Object storage `derived/` | Generated server-side by media-worker |
| Proxies (720p H.264) | Object storage `derived/` | Generated server-side, or locally by desktop |
| Exports / renders | Object storage `exports/` | Yes |
| AI results | Object storage `ai/` + `AIJob` row | Yes |

Desktop projects reference local files by absolute path **and** a content
hash. A file can be "local-only", "uploading", "synced" or "missing". Mobile
and web only see assets that have reached the cloud; local-only desktop media
shows as an offline placeholder with its metadata.

## Versioning and conflict detection

Each save creates a `ProjectVersion` with a monotonically increasing
`number` and records the `baseVersion` it was derived from. Saving with a
stale `baseVersion` returns **409 Conflict** with the current head; the
client then keeps both (the user's copy becomes a new branch version marked
`conflict`) — no silent last-writer-wins. Implemented in
`@forma/project-core` (`detectConflict`) and enforced in the API.

## Uploads

Resumable chunked upload sessions:

1. `POST /uploads` — declare file name, size, MIME, part size → session id.
2. `PUT /uploads/:id/parts/:n` — raw bytes of part *n* (idempotent; can be retried).
3. `GET /uploads/:id` — which parts the server already has (resume after a drop).
4. `POST /uploads/:id/complete` — server assembles, **sniffs magic bytes**,
   enforces size limits, creates `MediaAsset`, enqueues processing.

Clients upload parts with bounded concurrency and retry with backoff.
Offline mobile/desktop changes are queued locally and replayed in order.
