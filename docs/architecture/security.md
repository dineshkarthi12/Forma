# Security model

- **Passwords**: Argon2id (`@node-rs/argon2`), never logged.
- **Sessions**: opaque 256-bit random tokens; only the SHA-256 hash is stored.
  Web uses an `HttpOnly; SameSite=Lax; Secure (prod)` cookie via a same-origin
  proxy; mobile/desktop send `Authorization: Bearer`. Sessions expire and can be revoked.
- **Authorisation**: every workspace-scoped route resolves the caller's
  membership and checks a permission from `@forma/shared` `ROLE_PERMISSIONS`
  on the server. Hidden buttons are cosmetic only.
- **Input validation**: every request body/query is parsed by a Zod schema.
- **Uploads**: size limits, MIME allow-list, magic-byte sniffing
  (`file-type`) — the client's declared type is not trusted. Storage keys are
  server-generated (no user-controlled paths). Malware scanning hook:
  `MediaScanner` interface (ClamAV adapter planned).
- **Downloads**: private by default; access through short-lived HMAC-signed
  URLs (filesystem adapter) or presigned S3 URLs.
- **Rate limiting**: `@nestjs/throttler`, stricter on auth routes.
- **Headers**: Helmet on the API; CSP on the web app and Electron renderer.
- **Desktop**: context isolation, sandboxed renderer, no remote content,
  Zod-validated IPC, navigation/new-window blocked.
- **Secrets**: only in server env. AI provider keys never reach clients.
