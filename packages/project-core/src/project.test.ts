import { describe, expect, it } from "vitest";
import { defaultPhotoEdit, patchPhotoEdit } from "@forma/image-engine";
import { createClip, addClip } from "@forma/video-engine";
import { DocumentError, PermanentError, SyncQueue, detectConflict, emptyDocument, memoryStore, mergeDocuments, parseDocument, setPhotoEdit } from "./index";

const edit = (exposure: number) => patchPhotoEdit(defaultPhotoEdit(), { basic: { exposure } });

describe("documents", () => {
  it("round-trips through JSON and clamps untrusted edits", () => {
    let d = setPhotoEdit(emptyDocument("PHOTO"), "a1", edit(1), 5);
    d = { ...d, photos: { a1: { ...d.photos.a1!, edit: { ...d.photos.a1!.edit, basic: { ...d.photos.a1!.edit.basic, exposure: 99 } } } } };
    const parsed = parseDocument(JSON.parse(JSON.stringify(d)));
    expect(parsed.photos.a1!.edit.basic.exposure).toBe(5);
  });
  it("rejects invalid timelines and schemas", () => {
    const d = emptyDocument("VIDEO");
    const tl = d.timeline!;
    const v1 = tl.tracks[0]!.id;
    const t2 = addClip(tl, v1, createClip({ kind: "color", name: "a", start: 0, duration: 10 }));
    const broken = { ...t2, tracks: t2.tracks.map((t, i) => (i === 0 ? { ...t, clips: [...t.clips, { ...t.clips[0]!, id: "dup", start: 5 }] } : t)) };
    expect(() => parseDocument({ ...d, timeline: broken })).toThrow(DocumentError);
    expect(() => parseDocument({ schema: 2 })).toThrow(/schema/);
  });
});

describe("merge", () => {
  const base = setPhotoEdit(setPhotoEdit(emptyDocument(), "a", edit(0), 1), "b", edit(0), 1);
  it("merges edits to different photos", () => {
    const ours = setPhotoEdit(base, "a", edit(1), 2);
    const theirs = setPhotoEdit(base, "b", edit(-1), 2);
    const { merged, conflicts } = mergeDocuments(base, ours, theirs);
    expect(conflicts).toEqual([]);
    expect(merged.photos.a!.edit.basic.exposure).toBe(1);
    expect(merged.photos.b!.edit.basic.exposure).toBe(-1);
  });
  it("reports same-photo conflicts", () => {
    const { conflicts, merged } = mergeDocuments(base, setPhotoEdit(base, "a", edit(1), 2), setPhotoEdit(base, "a", edit(2), 3));
    expect(conflicts).toEqual(["photo:a"]);
    expect(merged.photos.a!.edit.basic.exposure).toBe(1);
  });
  it("detects stale bases", () => {
    expect(detectConflict(3, 3)).toBe(false);
    expect(detectConflict(2, 3)).toBe(true);
  });
});

describe("sync queue", () => {
  it("sends in order, backs off on transient errors, parks permanent ones", async () => {
    let t = 0;
    const sent: string[] = [];
    let failNext = 1;
    const q = new SyncQueue(memoryStore(), async (op) => {
      if (op.kind === "bad") throw new PermanentError("403");
      if (failNext-- > 0) throw new Error("offline");
      sent.push(op.id);
    }, { now: () => t, baseDelayMs: 100 });
    await q.enqueue("save", 1, "one");
    await q.enqueue("save", 2, "two");
    expect(await q.flush()).toEqual({ sent: 0, remaining: 2 });
    expect(q.pending[0]!.attempts).toBe(1);
    expect(await q.flush()).toEqual({ sent: 0, remaining: 2 }); // still backing off
    t = 150;
    expect(await q.flush()).toEqual({ sent: 2, remaining: 0 });
    expect(sent).toEqual(["one", "two"]);
    await q.enqueue("bad", null, "bad");
    await q.flush();
    expect(q.pending[0]!.state).toBe("failed");
  });
  it("persists across restarts", async () => {
    const store = memoryStore();
    const q1 = new SyncQueue(store, async () => { throw new Error("offline"); });
    await q1.enqueue("save", { x: 1 }, "k");
    const q2 = new SyncQueue(store, async () => {});
    await q2.init();
    expect(q2.pending.map((o) => o.id)).toEqual(["k"]);
  });
});

describe("captions in documents", () => {
  it("validates caption tracks when a document is parsed", async () => {
    const { parseDocument, emptyDocument } = await import("./index");
    const doc = emptyDocument("VIDEO");
    const raw = JSON.parse(JSON.stringify({ ...doc, timeline: { ...doc.timeline, captions: { cues: [{ id: "c", start: 5, end: 2, text: "Hi" }], style: { size: 99 } } } }));
    const parsed = parseDocument(raw);
    expect(parsed.timeline!.captions).toMatchObject({ cues: [{ id: "c", start: 5, end: 6, text: "Hi" }], style: { size: 0.2 }, burnIn: true });
  });
});
