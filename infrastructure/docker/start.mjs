// Starts the FORMA server processes in one container.
//   FORMA_ROLE=all    API + media worker + AI worker (default; one machine, one disk)
//   FORMA_ROLE=api    API only (runs database migrations first)
//   FORMA_ROLE=media  media worker only
//   FORMA_ROLE=ai     AI worker only
// If any process exits, the others are stopped and the container exits so the
// host restarts it.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const env = { ...process.env };
const role = env.FORMA_ROLE || "all";
const roles = role === "all" ? ["api", "media", "ai"] : role.split(",").map((r) => r.trim());
for (const r of roles) if (!["api", "media", "ai"].includes(r)) { console.error(`Unknown FORMA_ROLE "${r}"`); process.exit(1); }

// Render (and similar hosts) tell the service its own public address.
const external = env.RENDER_EXTERNAL_URL;
if (external) {
  env.FILES_PUBLIC_URL ||= `${external.replace(/\/$/, "")}/files`;
  env.REALTIME_PUBLIC_URL ||= `${external.replace(/^http/, "ws").replace(/\/$/, "")}/realtime`;
}
if ((env.STORAGE_DRIVER || "filesystem") === "filesystem") mkdirSync(env.STORAGE_ROOT || "/data/storage", { recursive: true });

if (roles.includes("api")) {
  console.log("[start] applying database migrations");
  const m = spawnSync(join(root, "node_modules/.bin/prisma"), ["migrate", "deploy", "--schema", join(root, "packages/database/prisma/schema.prisma")], { stdio: "inherit", env });
  if (m.status !== 0) { console.error("[start] migrations failed"); process.exit(m.status ?? 1); }
}

const commands = {
  api: { cwd: "apps/api", args: ["-r", "./scripts/env.cjs", "dist/main.js"] },
  media: { cwd: "apps/media-worker", args: ["dist/main.js"] },
  ai: { cwd: "apps/ai-worker", args: ["dist/main.js"] },
};
const children = new Map();
let exitCode = null;
const stopAll = (code) => {
  if (exitCode !== null) return;
  exitCode = code;
  for (const c of children.values()) c.kill("SIGTERM");
  if (!children.size) process.exit(code);
  setTimeout(() => process.exit(code), 10_000).unref(); // give workers time to finish cleanly
};
for (const r of roles) {
  const { cwd, args } = commands[r];
  const child = spawn(process.execPath, args, { cwd: join(root, cwd), env, stdio: "inherit" });
  children.set(r, child);
  child.on("exit", (code, signal) => {
    children.delete(r);
    if (exitCode === null) console.error(`[start] ${r} exited (${signal ?? code}); stopping the others`);
    stopAll(code || 1);
    if (!children.size) process.exit(exitCode);
  });
}
console.log(`[start] running: ${roles.join(", ")}`);
for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => stopAll(0));
