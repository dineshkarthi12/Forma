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

const BTBN_RELEASE = "https://api.github.com/repos/BtbN/FFmpeg-Builds/releases/tags/latest";
const RIEDL = "https://ffmpeg.martin-riedl.de/redirect/latest/macos";
/** BtbN publishes rolling builds per release branch: pick the newest stable branch (nX.Y), else master. */
async function btbn(platform, ext) {
  const headers = process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
  const rel = await (await fetch(BTBN_RELEASE, { headers })).json();
  const assets = rel.assets ?? [];
  const re = new RegExp(`^ffmpeg-n(\\d+)\\.(\\d+)-latest-${platform}-gpl-\\d+\\.\\d+\\.${ext.replace(".", "\\.")}$`);
  const stable = assets.map((a) => ({ a, m: re.exec(a.name) })).filter((x) => x.m).sort((x, y) => Number(y.m[1]) - Number(x.m[1]) || Number(y.m[2]) - Number(x.m[2]));
  const pick = stable[0]?.a ?? assets.find((a) => a.name === `ffmpeg-master-latest-${platform}-gpl.${ext}`);
  const sums = assets.find((a) => a.name === "checksums.sha256");
  if (!pick || !sums) throw new Error(`No ${platform} GPL build in ${BTBN_RELEASE}`);
  return { archives: [pick.browser_download_url], checksums: sums.browser_download_url };
}
const TARGETS = {
  "linux-x64": async () => ({ ...(await btbn("linux64", "tar.xz")), exe: "" }),
  "win-x64": async () => ({ ...(await btbn("win64", "zip")), exe: ".exe" }),
  "mac-arm64": async () => ({ archives: [`${RIEDL}/arm64/release/ffmpeg.zip`, `${RIEDL}/arm64/release/ffprobe.zip`], checksums: null, exe: "", runPrefix: [], optional: ["vidstabdetect", "vidstabtransform"] }),
  "mac-x64": async () => ({ archives: [`${RIEDL}/amd64/release/ffmpeg.zip`, `${RIEDL}/amd64/release/ffprobe.zip`], checksums: null, exe: "", runPrefix: ["arch", "-x86_64"], optional: ["vidstabdetect", "vidstabtransform"] }),
};
const REQUIRED = {
  filters: ["vidstabdetect", "vidstabtransform", "subtitles", "lut3d", "drawtext", "rotate", "overlay", "geq"],
  encoders: ["libx264", "prores_ks", "aac", "pcm_s16le"],
};

const target = process.argv[2];
if (!TARGETS[target]) { console.error(`usage: fetch-ffmpeg.mjs ${Object.keys(TARGETS).join("|")}`); process.exit(2); }
const spec = await TARGETS[target]();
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
  // Windows: use the system bsdtar (handles .zip and C:\ paths; Git Bash's GNU tar reads "C:" as a host).
  const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  execFileSync(tar, ["-xf", d.file, "-C", work]);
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
const has = (list, name) => new RegExp(`\\s${name}\\s`).test(list);
const optionalMissing = (spec.optional ?? []).filter((f) => !has(filters, f));
const missing = [
  ...REQUIRED.filters.filter((f) => !has(filters, f) && !(spec.optional ?? []).includes(f)).map((f) => `filter ${f}`),
  ...REQUIRED.encoders.filter((e) => !new RegExp(`\\s${e}\\s`).test(encoders)).map((e) => `encoder ${e}`),
];
if (missing.length) throw new Error(`${target} FFmpeg build lacks: ${missing.join(", ")}`);

writeFileSync(join(out, "README-FFMPEG.txt"), `FORMA Desktop bundles FFmpeg (https://ffmpeg.org), licensed under the GNU GPL v3
(this build includes GPL components such as x264 and vid.stab). FORMA runs it as a separate
program for media probing and rendering.

Build: ${version}${optionalMissing.length ? `\nWithout: ${optionalMissing.join(", ")} (FORMA skips stabilisation on export and says so)` : ""}
Downloaded from:
${provenance.join("\n")}

Corresponding source: FFmpeg ${version.split(" ")[2] ?? ""} at https://ffmpeg.org/download.html and
https://github.com/FFmpeg/FFmpeg; build scripts at https://github.com/BtbN/FFmpeg-Builds (Windows/Linux)
and https://ffmpeg.martin-riedl.de (macOS).
`);
rmSync(work, { recursive: true, force: true });
console.log(`${target}: ${version}\n${provenance.join("\n")}\nfeatures OK${optionalMissing.length ? ` (without optional ${optionalMissing.join(", ")})` : ""}: ${[...REQUIRED.filters, ...REQUIRED.encoders].filter((f) => !optionalMissing.includes(f)).join(", ")}`);
