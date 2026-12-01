import { describe, expect, it } from "vitest";
import { History, DEFAULT_SHORTCUTS, findConflicts, matchShortcut } from "./index";

describe("History", () => {
  it("undoes and redoes", () => {
    const h = new History({ v: 0 });
    h.commit({ v: 1 }, "one");
    h.commit({ v: 2 }, "two");
    expect(h.undoLabel).toBe("two");
    expect(h.undo()).toEqual({ v: 1 });
    expect(h.undo()).toEqual({ v: 0 });
    expect(h.canUndo).toBe(false);
    expect(h.redo()).toEqual({ v: 1 });
    expect(h.redoLabel).toBe("two");
  });

  it("drops redo stack after a new commit", () => {
    const h = new History(0);
    h.commit(1, "a");
    h.undo();
    h.commit(2, "b");
    expect(h.canRedo).toBe(false);
    expect(h.state).toBe(2);
  });

  it("coalesces slider drags within the window", () => {
    let t = 0;
    const h = new History(0, { now: () => t, coalesceWindowMs: 500 });
    for (let i = 1; i <= 10; i++) {
      t += 50;
      h.commit(i, "Exposure", "exposure");
    }
    expect(h.entries.length).toBe(2);
    expect(h.undo()).toBe(0);
    t += 1000;
    h.commit(5, "Exposure", "exposure");
    t += 1000; // outside window → new step
    h.commit(6, "Exposure", "exposure");
    expect(h.entries.length).toBe(3);
  });

  it("does not coalesce across an undo", () => {
    let t = 0;
    const h = new History(0, { now: () => t });
    h.commit(1, "x", "k");
    h.undo();
    t += 10;
    h.commit(2, "x", "k");
    expect(h.undo()).toBe(0);
  });

  it("respects the limit and tracks dirty state", () => {
    const h = new History(0, { limit: 3 });
    expect(h.dirty).toBe(false);
    for (let i = 1; i <= 10; i++) h.commit(i, String(i));
    expect(h.entries.length).toBe(4);
    expect(h.dirty).toBe(true);
    h.markSaved();
    expect(h.dirty).toBe(false);
    h.undo();
    expect(h.dirty).toBe(true);
  });

  it("notifies subscribers", () => {
    const h = new History(0);
    let calls = 0;
    const off = h.subscribe(() => calls++);
    h.commit(1, "a");
    h.undo();
    off();
    h.redo();
    expect(calls).toBe(2);
  });
});

describe("shortcuts", () => {
  it("default map has no conflicts", () => {
    expect(findConflicts(DEFAULT_SHORTCUTS)).toEqual([]);
  });
  it("maps platform modifiers", () => {
    const e = { key: "z", metaKey: true, ctrlKey: false, shiftKey: true, altKey: false };
    expect(matchShortcut(e, "photo", true)?.id).toBe("edit.redo");
    expect(matchShortcut(e, "photo", false)).toBeUndefined();
    expect(matchShortcut({ key: " ", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }, "video", false)?.id).toBe("video.playPause");
  });
});
