/**
 * Snapshot-based undo/redo history for immutable editor documents.
 *
 * Documents are immutable values (edits return new objects), so each entry
 * stores a reference rather than a deep copy — cheap even for large timelines
 * because unchanged branches are structurally shared.
 *
 * Consecutive commits with the same `coalesceKey` inside `coalesceWindowMs`
 * are merged into one undo step (e.g. dragging an exposure slider).
 */
export interface HistoryEntry<T> {
  state: T;
  label: string;
  at: number;
  coalesceKey?: string;
}

export interface HistoryOptions {
  limit?: number;
  coalesceWindowMs?: number;
  now?: () => number;
}

export class History<T> {
  private past: HistoryEntry<T>[] = [];
  private future: HistoryEntry<T>[] = [];
  private current: HistoryEntry<T>;
  private readonly limit: number;
  private readonly window: number;
  private readonly now: () => number;
  private listeners = new Set<() => void>();
  /** Increments on every change; lets UIs detect "dirty since save". */
  private revision = 0;
  private savedRevision = 0;

  constructor(initial: T, opts: HistoryOptions = {}) {
    this.limit = opts.limit ?? 200;
    this.window = opts.coalesceWindowMs ?? 800;
    this.now = opts.now ?? (() => Date.now());
    this.current = { state: initial, label: "Open", at: this.now() };
  }

  get state(): T {
    return this.current.state;
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
  get undoLabel(): string | null {
    return this.past.length ? this.current.label : null;
  }
  get redoLabel(): string | null {
    return this.future.at(-1)?.label ?? null;
  }
  get entries(): readonly HistoryEntry<T>[] {
    return [...this.past, this.current];
  }
  get dirty(): boolean {
    return this.revision !== this.savedRevision;
  }

  commit(state: T, label: string, coalesceKey?: string): void {
    if (Object.is(state, this.current.state)) return;
    const t = this.now();
    const mergeable =
      coalesceKey !== undefined &&
      this.current.coalesceKey === coalesceKey &&
      this.future.length === 0 &&
      t - this.current.at <= this.window;
    if (mergeable) {
      this.current = { ...this.current, state, at: t };
    } else {
      this.past.push(this.current);
      if (this.past.length > this.limit) this.past.shift();
      this.current = { state, label, at: t, coalesceKey };
    }
    this.future = [];
    this.bump();
  }

  undo(): T {
    const prev = this.past.pop();
    if (!prev) return this.current.state;
    this.future.push({ ...this.current, coalesceKey: undefined });
    this.current = { ...prev, coalesceKey: undefined };
    this.bump();
    return this.current.state;
  }

  redo(): T {
    const next = this.future.pop();
    if (!next) return this.current.state;
    this.past.push(this.current);
    this.current = next;
    this.bump();
    return this.current.state;
  }

  /** Replace the whole history (e.g. after loading a different document). */
  reset(state: T, label = "Open"): void {
    this.past = [];
    this.future = [];
    this.current = { state, label, at: this.now() };
    this.revision = 0;
    this.savedRevision = 0;
    this.emit();
  }

  markSaved(): void {
    this.savedRevision = this.revision;
    this.emit();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private bump() {
    this.revision++;
    this.emit();
  }
  private emit() {
    for (const l of this.listeners) l();
  }
}
