import { parseDocument, type ProjectDocument } from "@forma/project-core";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";

/** `.forma` project files and crash-recovery snapshots. Plain Node: unit-testable. */
export interface ProjectFile {
  format: "forma-project";
  version: 1;
  name: string;
  savedAt: string;
  document: ProjectDocument;
}

/** Atomic write: temp file + rename, so a crash never leaves a half-written project. */
async function atomicWrite(path: string, data: string) {
  const tmp = `${path}.tmp-${process.pid}`;
  await writeFile(tmp, data, "utf8");
  await rename(tmp, path);
}

export async function saveProject(path: string, name: string, document: unknown): Promise<ProjectFile> {
  const file: ProjectFile = { format: "forma-project", version: 1, name, savedAt: new Date().toISOString(), document: parseDocument(document) };
  await atomicWrite(path, JSON.stringify(file));
  return file;
}

export async function loadProject(path: string): Promise<ProjectFile> {
  const raw = JSON.parse(await readFile(path, "utf8")) as Partial<ProjectFile>;
  if (raw.format !== "forma-project" || raw.version !== 1) throw new Error("This is not a FORMA project file");
  return { format: "forma-project", version: 1, name: String(raw.name ?? basename(path, extname(path))), savedAt: String(raw.savedAt), document: parseDocument(raw.document) };
}

export interface RecoveryEntry {
  id: string;
  name: string;
  savedAt: string;
  sizeBytes: number;
}

/**
 * Autosave snapshots live in <userData>/recovery/<sessionId>.json. A clean
 * quit deletes the session's snapshot; anything left at launch is offered for recovery.
 */
export class RecoveryStore {
  constructor(private dir: string, readonly sessionId: string) {}

  async write(name: string, document: unknown): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await atomicWrite(join(this.dir, `${this.sessionId}.json`), JSON.stringify({ name, savedAt: new Date().toISOString(), document: parseDocument(document) }));
  }

  async list(): Promise<RecoveryEntry[]> {
    let files: string[] = [];
    try {
      files = (await readdir(this.dir)).filter((f) => f.endsWith(".json") && f !== `${this.sessionId}.json`);
    } catch {
      return [];
    }
    const out: RecoveryEntry[] = [];
    for (const f of files) {
      try {
        const p = join(this.dir, f);
        const j = JSON.parse(await readFile(p, "utf8")) as { name: string; savedAt: string };
        out.push({ id: f.replace(/\.json$/, ""), name: j.name, savedAt: j.savedAt, sizeBytes: (await stat(p)).size });
      } catch {
        /* corrupt snapshot: skip */
      }
    }
    return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  async restore(id: string): Promise<{ name: string; document: ProjectDocument }> {
    const j = JSON.parse(await readFile(join(this.dir, `${id}.json`), "utf8")) as { name: string; document: unknown };
    return { name: j.name, document: parseDocument(j.document) };
  }

  async discard(id: string): Promise<void> {
    await rm(join(this.dir, `${id}.json`), { force: true });
  }

  /** Called on clean shutdown. */
  async clearOwn(): Promise<void> {
    await this.discard(this.sessionId);
  }
}

/**
 * Files the user explicitly picked. The renderer can only read media through
 * ids from this registry — never arbitrary paths.
 */
export class MediaRegistry {
  private byId = new Map<string, { path: string; name: string; kind: "image" | "video" | "audio"; size: number }>();
  private seq = 0;

  add(path: string, kind: "image" | "video" | "audio", size: number) {
    const existing = [...this.byId.entries()].find(([, v]) => v.path === path);
    if (existing) return { id: existing[0], ...existing[1] };
    const id = `m${++this.seq}-${Math.random().toString(36).slice(2, 8)}`;
    const entry = { path, name: basename(path), kind, size };
    this.byId.set(id, entry);
    return { id, ...entry };
  }

  get(id: string) {
    return this.byId.get(id);
  }
}

export const KIND_BY_EXT: Record<string, "image" | "video" | "audio"> = {
  jpg: "image", jpeg: "image", png: "image", webp: "image", tif: "image", tiff: "image", avif: "image",
  // Camera RAW: developed in the renderer with LibRaw (WebAssembly).
  dng: "image", cr2: "image", cr3: "image", nef: "image", arw: "image", raf: "image", orf: "image", rw2: "image", pef: "image", srw: "image",
  mp4: "video", mov: "video", m4v: "video", mkv: "video", webm: "video",
  wav: "audio", mp3: "audio", m4a: "audio", aac: "audio", flac: "audio", ogg: "audio",
};
