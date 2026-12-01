import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

/**
 * The only surface the renderer sees. No Node, no raw ipcRenderer: a fixed
 * set of calls, each validated again in the main process.
 */
const invoke = (channel: string, payload?: unknown) => ipcRenderer.invoke(channel, payload);
const on = (channel: string, cb: (data: unknown) => void) => {
  const l = (_: IpcRendererEvent, data: unknown) => cb(data);
  ipcRenderer.on(channel, l);
  return () => {
    ipcRenderer.removeListener(channel, l);
  };
};

const api = {
  info: () => invoke("app:info"),
  importMedia: (kinds?: Array<"image" | "video" | "audio">) => invoke("media:import", { kinds: kinds ?? ["image", "video", "audio"] }),
  readMedia: (id: string) => invoke("media:read", { id }) as Promise<Uint8Array>,
  saveProject: (document: unknown, name: string, saveAs = false) => invoke("project:save", { document, name, saveAs }),
  openProject: () => invoke("project:open"),
  autosave: (document: unknown, name: string) => invoke("project:autosave", { document, name }),
  listRecovery: () => invoke("recovery:list"),
  restoreRecovery: (id: string) => invoke("recovery:restore", { id }),
  discardRecovery: (id: string) => invoke("recovery:discard", { id }),
  startRender: (timeline: unknown, preset: string) => invoke("render:start", { timeline, preset }),
  cancelRender: (id: string) => invoke("render:cancel", { id }),
  exportImage: (bytes: Uint8Array, suggestedName: string) => invoke("export:image", { bytes, suggestedName }),
  onMenu: (cb: (command: string) => void) => on("menu:command", (d) => cb(String(d))),
  onRenderProgress: (cb: (d: { id: string; progress: number }) => void) => on("render:progress", (d) => cb(d as never)),
  onRenderDone: (cb: (d: { id: string; path: string; durationSec: number; warnings: string[] }) => void) => on("render:done", (d) => cb(d as never)),
  onRenderError: (cb: (d: { id: string; message: string }) => void) => on("render:error", (d) => cb(d as never)),
};

contextBridge.exposeInMainWorld("forma", api);
export type FormaDesktopApi = typeof api;
