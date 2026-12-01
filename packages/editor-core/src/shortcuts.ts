/**
 * Keyboard shortcut registry shared by the web workspace and the desktop app.
 * `Mod` means ⌘ on macOS and Ctrl elsewhere.
 */
export interface ShortcutDef {
  id: string;
  keys: string; // e.g. "Mod+Shift+Z"
  label: string;
  scope: "global" | "photo" | "video" | "color" | "motion";
}

export const DEFAULT_SHORTCUTS: ShortcutDef[] = [
  { id: "file.save", keys: "Mod+S", label: "Save", scope: "global" },
  { id: "file.import", keys: "Mod+I", label: "Import media", scope: "global" },
  { id: "file.export", keys: "Mod+E", label: "Export", scope: "global" },
  { id: "edit.undo", keys: "Mod+Z", label: "Undo", scope: "global" },
  { id: "edit.redo", keys: "Mod+Shift+Z", label: "Redo", scope: "global" },
  { id: "view.togglePanels", keys: "Tab", label: "Toggle panels", scope: "global" },
  { id: "view.fit", keys: "Mod+0", label: "Fit canvas", scope: "photo" },
  { id: "view.zoomIn", keys: "Mod+=", label: "Zoom in", scope: "photo" },
  { id: "view.zoomOut", keys: "Mod+-", label: "Zoom out", scope: "photo" },
  { id: "photo.compare", keys: "\\", label: "Before / after", scope: "photo" },
  { id: "photo.crop", keys: "C", label: "Crop tool", scope: "photo" },
  { id: "video.playPause", keys: "Space", label: "Play / pause", scope: "video" },
  { id: "video.split", keys: "Mod+K", label: "Split clip at playhead", scope: "video" },
  { id: "video.rippleDelete", keys: "Shift+Delete", label: "Ripple delete", scope: "video" },
  { id: "video.delete", keys: "Delete", label: "Delete clip", scope: "video" },
  { id: "video.zoomIn", keys: "=", label: "Zoom timeline in", scope: "video" },
  { id: "video.zoomOut", keys: "-", label: "Zoom timeline out", scope: "video" },
  { id: "video.marker", keys: "M", label: "Add marker", scope: "video" },
  { id: "video.prevFrame", keys: "ArrowLeft", label: "Previous frame", scope: "video" },
  { id: "video.nextFrame", keys: "ArrowRight", label: "Next frame", scope: "video" },
  { id: "video.snap", keys: "S", label: "Toggle snapping", scope: "video" },
];

export interface KeyEventLike {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

const normaliseKey = (k: string) => (k === " " ? "Space" : k.length === 1 ? k.toUpperCase() : k);

export function eventToCombo(e: KeyEventLike, isMac: boolean): string {
  const parts: string[] = [];
  if (isMac ? e.metaKey : e.ctrlKey) parts.push("Mod");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  parts.push(normaliseKey(e.key));
  return parts.join("+");
}

/** Returns shortcut definitions whose combos collide within overlapping scopes. */
export function findConflicts(defs: ShortcutDef[]): Array<[ShortcutDef, ShortcutDef]> {
  const conflicts: Array<[ShortcutDef, ShortcutDef]> = [];
  for (let i = 0; i < defs.length; i++)
    for (let j = i + 1; j < defs.length; j++) {
      const a = defs[i]!, b = defs[j]!;
      const overlap = a.scope === b.scope || a.scope === "global" || b.scope === "global";
      if (overlap && a.keys.toUpperCase() === b.keys.toUpperCase()) conflicts.push([a, b]);
    }
  return conflicts;
}

export function matchShortcut(
  e: KeyEventLike,
  scope: ShortcutDef["scope"],
  isMac: boolean,
  defs: ShortcutDef[] = DEFAULT_SHORTCUTS,
): ShortcutDef | undefined {
  const combo = eventToCombo(e, isMac).toUpperCase();
  return defs.find((d) => (d.scope === scope || d.scope === "global") && d.keys.toUpperCase() === combo);
}
