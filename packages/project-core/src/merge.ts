import type { ProjectDocument } from "./document";

/** Saving against a stale base version is a conflict. */
export function detectConflict(baseVersion: number, headVersion: number): boolean {
  return baseVersion !== headVersion;
}

export interface MergeResult {
  merged: ProjectDocument;
  /** Human-readable descriptions of parts that changed on both sides. */
  conflicts: string[];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Three-way merge of project documents. Independent changes (different
 * photos; photo edits vs. timeline edits) merge automatically. When both
 * sides changed the same photo or the timeline, "ours" wins in `merged` and
 * the clash is reported so the UI can offer the other version — nothing is
 * silently discarded (the server keeps every version).
 */
export function mergeDocuments(base: ProjectDocument, ours: ProjectDocument, theirs: ProjectDocument): MergeResult {
  const conflicts: string[] = [];
  const photos: ProjectDocument["photos"] = {};
  const ids = new Set([...Object.keys(base.photos), ...Object.keys(ours.photos), ...Object.keys(theirs.photos)]);
  for (const id of ids) {
    const b = base.photos[id], o = ours.photos[id], t = theirs.photos[id];
    const oChanged = !same(b, o), tChanged = !same(b, t);
    let pick = o;
    if (!oChanged && tChanged) pick = t;
    else if (oChanged && tChanged && !same(o, t)) {
      conflicts.push(`photo:${id}`);
      pick = o;
    }
    if (pick) photos[id] = pick;
  }
  let timeline = ours.timeline;
  const tlO = !same(base.timeline, ours.timeline), tlT = !same(base.timeline, theirs.timeline);
  if (!tlO && tlT) timeline = theirs.timeline;
  else if (tlO && tlT && !same(ours.timeline, theirs.timeline)) conflicts.push("timeline");
  const activePhotoId = ours.activePhotoId && photos[ours.activePhotoId] ? ours.activePhotoId : null;
  return { merged: { ...ours, photos, timeline, activePhotoId }, conflicts };
}
