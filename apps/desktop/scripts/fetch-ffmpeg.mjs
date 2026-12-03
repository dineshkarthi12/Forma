#!/usr/bin/env node
/**
 * Downloads the FFmpeg + ffprobe builds bundled with FORMA Desktop installers
 * into vendor/ffmpeg/<os>-<arch>/ (electron-builder copies them to
 * resources/ffmpeg). Run in CI on the matching OS:
 *   node scripts/fetch-ffmpeg.mjs linux-x64 | win-x64 | mac-arm64 | mac-x64
 *
 * Every build is checked for the features FORMA uses (x264, ProRes, AAC,
 * libass captions, vidstab stabilisation, 3D LUTs, drawtext) and the build
 * fails otherwise. Checksums are verified when the publisher provides them.
 * These are GPL builds of FFmpeg, run as a separate program; a notice with
 * the source links is written next to the binaries.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BTBN = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest";
const RIEDL = "https://ffmpeg.martin-riedl.de/redirect/latest/macos";
const TARGETS = {
  "linux-x64": { archives: [`${BTBN}/ffmpeg-n7.1-latest-linux64-gpl-7.1.tar.xz`], checksums: `${BTBN}/checksums.sha256`, exe: "" },
  "win-x64": { archives: [`${BTBN}/ffmpeg-n7.1-latest-win64-gpl-7.1.zip`], checksums: `${BTBN}/checksums.sha256`, exe: ".exe" },
  "mac-arm64": { archives: [`${RIEDL}/arm64/release/ffmpeg.zip`, `${RIEDL}/arm64/release/ffprobe.zip`], checksums: null, exe: "", runPrefix: [] },
  "mac-x64": { archives: [`${RIEDL}/amd64/release/ffmpeg.zip`, `${RIEDL}/amd64/release/ffprobe.zip`], checksums: null, exe: "", runPrefix: ["arch", "-x86_64"] },
};
const REQUIRED = {
  filters: ["vidstabdetect", "vidstabtransform", "subtitles", "lut3d", "drawtext", "rotate", "overlay", "geq"],
  encoders: ["libx264", "prores_ks", "aac", "pcm_s16le"],
};

const target = process.argv[2];
const spec = TARGETS[target];
if (!spec) { console.error(`usage: fetch-ffmpeg.mjs ${Object.keys(TARGETS).join("|")}`); process.exit(2); }
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "vendor", "ffmpeg", target);
const work = join(tmpdir(), `forma-ffmpeg-${target}-${Date.now()}`);
mkdirSync(work, { recursive: true });

async function download(url) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const file = join(work, basename(new URL(res.url).pathname) || "download");
  writeFileSync(file, buf);
  return { file, sha256: createHash("sha256").update(buf).digest("hex"), url: res.url };
}

const findFile = (dir, name) => {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) { const r = findFile(p, name); if (r) return r; }
    else if (e === name) return p;
  }
  return null;
};

const sums = spec.checksums ? (await (await fetch(spec.checksums, { redirect: "follow" })).text()) : "";
const provenance = [];
for (const url of spec.archives) {
  const d = await download(url);
  const expected = sums.split("\n").map((l) => l.trim().split(/\s+/)).find(([, n]) => n && basename(n) === basename(url))?.[0];
  if (spec.checksums && !expected) throw new Error(`No published checksum for ${basename(url)}`);
  if (expected && expected !== d.sha256) throw new Error(`Checksum mismatch for ${basename(url)}`);
  provenance.push(`${d.url}\n  sha256 ${d.sha256}${expected ? " (matches published checksum)" : " (publisher has no checksum file; recorded here)"}`);
  execFileSync("tar", ["-xf", d.file, "-C", work]);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const name of ["ffmpeg", "ffprobe"]) {
  const src = findFile(work, name + spec.exe);
  if (!src) throw new Error(`${name}${spec.exe} not found in the downloaded archive`);
  copyFileSync(src, join(out, name + spec.exe));
  if (!spec.exe) chmodSync(join(out, name), 0o755);
}
const license = findFile(work, "LICENSE.txt");
if (license) copyFileSync(license, join(out, "LICENSE-FFMPEG.txt"));

// Feature check: run the binaries (Intel macOS builds run under Rosetta on Apple Silicon runners).
const run = (bin, args) => {
  const pre = spec.runPrefix ?? [];
  const cmd = pre.length ? pre[0] : join(out, bin + spec.exe);
  return execFileSync(cmd, [...pre.slice(1), ...(pre.length ? [join(out, bin)] : []), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
};
const version = run("ffmpeg", ["-hide_banner", "-version"]).split("\n")[0];
const filters = run("ffmpeg", ["-hide_banner", "-filters"]), encoders = run("ffmpeg", ["-hide_banner", "-encoders"]);
run("ffprobe", ["-hide_banner", "-version"]);
const missing = [
  ...REQUIRED.filters.filter((f) => !new RegExp(`\\s${f}\\s`).test(filters)).map((f) => `filter ${f}`),
  ...REQUIRED.encoders.filter((e) => !new RegExp(`\\s${e}\\s`).test(encoders)).map((e) => `encoder ${e}`),
];
if (missing.length) throw new Error(`${target} FFmpeg build lacks: ${missing.join(", ")}`);

writeFileSync(join(out, "README-FFMPEG.txt"), `FORMA Desktop bundles FFmpeg (https://ffmpeg.org), licensed under the GNU GPL v3
(this build includes GPL components such as x264 and vid.stab). FORMA runs it as a separate
program for media probing and rendering.

Build: ${version}
Downloaded from:
${provenance.join("\n")}

Corresponding source: FFmpeg ${version.split(" ")[2] ?? ""} at https://ffmpeg.org/download.html and
https://github.com/FFmpeg/FFmpeg; build scripts at https://github.com/BtbN/FFmpeg-Builds (Windows/Linux)
and https://ffmpeg.martin-riedl.de (macOS).
`);
rmSync(work, { recursive: true, force: true });
console.log(`${target}: ${version}\n${provenance.join("\n")}\nfeatures OK: ${[...REQUIRED.filters, ...REQUIRED.encoders].join(", ")}`);
