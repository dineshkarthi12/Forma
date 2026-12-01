// Loads ../../.env (repo root) and ./.env into process.env for local runs, without overriding real env vars.
const fs = require("node:fs");
const path = require("node:path");
for (const file of [path.join(__dirname, "..", ".env"), path.join(__dirname, "..", "..", "..", ".env")]) {
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
