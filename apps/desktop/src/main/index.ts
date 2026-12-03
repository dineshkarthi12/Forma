import { compileFfmpegRender, type ExportPresetId, type SourceInfo, type Timeline } from "@forma/video-engine";
import { probe, runRender } from "@forma/video-engine/node";
import { BrowserWindow, Menu, app, dialog, ipcMain, net, protocol, shell, type MenuItemConstructorOptions } from "electron";
import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parsePayload, type Channel } from "./ipc-schema";
import { KIND_BY_EXT, MediaRegistry, RecoveryStore, loadProject, saveProject } from "./project-store";
import { embeddedFontBytes } from "@forma/image-engine";
import { resolveMediaTools } from "./media-tools";
import { execFile } from "node:child_process";

/** Burned-in captions use the editor's caption font (bundled Inter Bold, OFL). */
const CAPTION_FONT = { family: "Inter", file: "Inter-Bold.ttf", data: embeddedFontBytes("inter-bold") };

// Optional isolated profile (tests, portable installs). Must be set before any getPath call.
if (process.env.FORMA_USER_DATA) app.setPath("userData", process.env.FORMA_USER_DATA);

protocol.registerSchemesAsPrivileged([{ scheme: "forma-media", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const media = new MediaRegistry();
const recovery = new RecoveryStore(join(app.getPath("userData"), "recovery"), randomUUID());
const renders = new Map<string, AbortController>();
let win: BrowserWindow | null = null;
let currentProjectPath: string | null = null;
const tools = resolveMediaTools({ env: process.env, resourcesPath: process.resourcesPath, platform: process.platform });
const { ffmpeg, ffprobe } = tools;
/** Whether this FFmpeg build has vid.stab (some macOS builds don't): checked once, lazily. */
let vidstab: Promise<boolean> | null = null;
const hasVidstab = () => (vidstab ??= new Promise((resolve) => {
  execFile(ffmpeg, ["-hide_banner", "-filters"], { maxBuffer: 4 * 1024 * 1024 }, (err, out) => resolve(!err && /\svidstabdetect\s/.test(out)));
}));

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: "FORMA",
    backgroundColor: "#F7F9F8",
    show: false,
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  win.once("ready-to-show", () => win?.show());
  // Never navigate away or open new windows from the app; external links go to the OS browser.
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(process.env.ELECTRON_RENDERER_URL ?? "file://")) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(__dirname, "../renderer/index.html"));
}

/** Menu commands are forwarded to the renderer, which owns editor state. */
function send(command: string) {
  win?.webContents.send("menu:command", command);
}

function buildMenu() {
  const isMac = process.platform === "darwin";
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: "appMenu" as const }] : []),
    {
      label: "File",
      submenu: [
        { label: "Import Media…", accelerator: "CmdOrCtrl+I", click: () => send("file.import") },
        { label: "Open Project…", accelerator: "CmdOrCtrl+O", click: () => send("file.open") },
        { label: "Save Project", accelerator: "CmdOrCtrl+S", click: () => send("file.save") },
        { label: "Save Project As…", accelerator: "CmdOrCtrl+Shift+S", click: () => send("file.saveAs") },
        { type: "separator" },
        { label: "Export…", accelerator: "CmdOrCtrl+E", click: () => send("file.export") },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    { label: "Edit", submenu: [{ label: "Undo", accelerator: "CmdOrCtrl+Z", click: () => send("edit.undo") }, { label: "Redo", accelerator: "CmdOrCtrl+Shift+Z", click: () => send("edit.redo") }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }] },
    { label: "Workspace", submenu: [
      { label: "Media", accelerator: "CmdOrCtrl+1", click: () => send("workspace.media") },
      { label: "Photo", accelerator: "CmdOrCtrl+2", click: () => send("workspace.photo") },
      { label: "Video", accelerator: "CmdOrCtrl+3", click: () => send("workspace.video") },
    ] },
    { label: "View", submenu: [{ role: "togglefullscreen" }, { role: "resetZoom" }, ...(app.isPackaged ? [] : [{ role: "toggleDevTools" as const }])] },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** Registers a validated IPC handler. */
function handle<C extends Channel>(channel: C, fn: (payload: ReturnType<typeof parsePayload<C>>) => Promise<unknown> | unknown) {
  ipcMain.handle(channel, async (event, payload) => {
    if (event.senderFrame?.url && !event.senderFrame.url.startsWith(process.env.ELECTRON_RENDERER_URL ?? "file://")) throw new Error("Untrusted sender");
    return fn(parsePayload(channel, payload));
  });
}

function registerIpc() {
  handle("app:info", () => ({ version: app.getVersion(), platform: process.platform, ffmpeg, ffprobe, ffmpegSource: tools.source }));

  handle("media:import", async ({ kinds }) => {
    const exts = Object.entries(KIND_BY_EXT).filter(([, k]) => kinds.includes(k)).map(([e]) => e);
    const r = await dialog.showOpenDialog(win!, { properties: ["openFile", "multiSelections"], filters: [{ name: "Media", extensions: exts }] });
    if (r.canceled) return [];
    const out = [];
    for (const path of r.filePaths) {
      const kind = KIND_BY_EXT[extname(path).slice(1).toLowerCase()];
      if (!kind) continue;
      const entry = media.add(path, kind, (await stat(path)).size);
      let meta: Record<string, unknown> = {};
      if (kind !== "image") {
        try {
          const p = await probe(path, ffprobe);
          meta = { durationSec: p.durationSec, width: p.video?.width, height: p.video?.height, frameRate: p.video?.frameRate, hasAudio: !!p.audio, hasVideo: !!p.video, videoCodec: p.video?.codec };
        } catch (e) {
          meta = { probeError: (e as Error).message };
        }
      }
      out.push({ id: entry.id, name: entry.name, kind, sizeBytes: entry.size, url: `forma-media://file/${entry.id}`, ...meta });
    }
    return out;
  });

  handle("media:read", async ({ id }) => {
    const m = media.get(id);
    if (!m) throw new Error("Unknown media");
    return new Uint8Array(await readFile(m.path));
  });

  handle("project:save", async ({ document, name, saveAs }) => {
    let path = saveAs ? null : currentProjectPath;
    if (!path) {
      const r = await dialog.showSaveDialog(win!, { defaultPath: `${name || "Untitled"}.forma`, filters: [{ name: "FORMA Project", extensions: ["forma"] }] });
      if (r.canceled || !r.filePath) return null;
      path = r.filePath;
    }
    await saveProject(path, name, document);
    currentProjectPath = path;
    await recovery.clearOwn();
    return { path };
  });

  handle("project:open", async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ["openFile"], filters: [{ name: "FORMA Project", extensions: ["forma"] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const p = await loadProject(r.filePaths[0]);
    currentProjectPath = r.filePaths[0];
    return { path: currentProjectPath, name: p.name, document: p.document };
  });

  handle("project:autosave", ({ document, name }) => recovery.write(name, document));
  handle("recovery:list", () => recovery.list());
  handle("recovery:restore", ({ id }) => recovery.restore(id));
  handle("recovery:discard", ({ id }) => recovery.discard(id));

  handle("render:start", async ({ timeline, preset }) => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: `Export.${preset === "prores-422-1080p" ? "mov" : preset === "audio-wav" ? "wav" : "mp4"}` });
    if (r.canceled || !r.filePath) return null;
    const id = randomUUID();
    const ac = new AbortController();
    renders.set(id, ac);
    const tl = timeline as unknown as Timeline;
    const sources = (assetId: string): SourceInfo | undefined => {
      const m = media.get(assetId);
      return m ? { path: m.path, still: m.kind === "image", hasVideo: m.kind !== "audio", hasAudio: m.kind !== "image" } : undefined;
    };
    const workDir = join(tmpdir(), `forma-render-${id}`);
    const output = r.filePath;
    void (async () => {
      try {
        // Rendering runs in child FFmpeg processes, never on the UI thread.
        const compiled = compileFfmpegRender(tl, sources, { preset: preset as ExportPresetId, output, workDir, captionFont: CAPTION_FONT, stabilizer: (await hasVidstab()) ? "vidstab" : "none" });
        await runRender(compiled, { workDir, ffmpegPath: ffmpeg, signal: ac.signal, onProgress: (p) => win?.webContents.send("render:progress", { id, progress: p }) });
        const info = await probe(output, ffprobe);
        win?.webContents.send("render:done", { id, path: output, durationSec: info.durationSec, warnings: compiled.warnings });
      } catch (e) {
        win?.webContents.send("render:error", { id, message: (e as Error).message });
      } finally {
        renders.delete(id);
      }
    })();
    return { id, path: output };
  });
  handle("render:cancel", ({ id }) => renders.get(id)?.abort());

  handle("export:image", async ({ bytes, suggestedName }) => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: suggestedName });
    if (r.canceled || !r.filePath) return null;
    const { writeFile } = await import("node:fs/promises");
    await writeFile(r.filePath, bytes);
    return { path: r.filePath };
  });
}

app.whenReady().then(() => {
  // Only allow-listed (user-picked) files are reachable; net.fetch on file:// supports Range for video seeking.
  protocol.handle("forma-media", (req) => {
    const id = new URL(req.url).pathname.replace(/^\//, "");
    const m = media.get(id);
    if (!m) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(m.path).toString(), { headers: req.headers });
  });
  registerIpc();
  buildMenu();
  createWindow();
  app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
app.on("before-quit", () => {
  for (const r of renders.values()) r.abort();
  void recovery.clearOwn();
});
