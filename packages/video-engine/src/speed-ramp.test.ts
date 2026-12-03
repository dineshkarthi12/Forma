import { describe, expect, it } from "vitest";
import {
  addClip, createClip, createTimeline, maxDuration, setKeyframe, setSpeed, setSpeedRamp, sourceOffset, sourceTimeAt, splitClip, staticProp, trimStart, updateClip,
  type Timeline,
} from "./index";

const ramp = (a: number, b: number, frames: number) => setKeyframe(setKeyframe(staticProp(1), 0, a, { type: "linear" }), frames, b);
function base(sourceDuration = 20): { tl: Timeline; id: string } {
  let tl = createTimeline({ fps: 25 });
  tl = addClip(tl, tl.tracks[0]!.id, createClip({ kind: "video", name: "v", assetId: "a", start: 10, duration: 100, sourceIn: 1, sourceDuration }));
  return { tl, id: tl.tracks[0]!.clips[0]!.id };
}

describe("speed ramps", () => {
  it("integrates speed per frame (preview, render and edits share it)", () => {
    const { tl, id } = base();
    const out = setSpeedRamp(tl, id, ramp(1, 2, 50));
    const c = out.tracks[0]!.clips[0]!;
    let s = 0;
    for (let i = 0; i < 50; i++) s += 1 + i / 50;
    expect(sourceOffset(c, 50, 25)).toBeCloseTo(s / 25, 9);
    expect(sourceOffset(c, 100, 25)).toBeCloseTo((s + 50 * 2) / 25, 9); // holds 2× after the last key
    expect(sourceTimeAt(c, 10 + 50, 25)).toBeCloseTo(1 + s / 25, 9);
    expect(c.duration).toBe(100); // the clip keeps its length
  });

  it("rejects ramps that need more source, reverse clips, and constant-speed changes while ramped", () => {
    const { tl, id } = base(5.1); // 4.1 s after the 1 s in-point: enough for 100 frames at 1×, not at 2×
    expect(() => setSpeedRamp(tl, id, ramp(2, 2, 10))).toThrow(/Not enough source media/);
    const b = base();
    const rev = updateClip(b.tl, b.id, { reverse: true });
    expect(() => setSpeedRamp(rev, b.id, ramp(0.5, 1, 10))).toThrow(/reverse/);
    const b2 = base();
    const r = setSpeedRamp(b2.tl, b2.id, ramp(0.5, 1, 10));
    expect(() => setSpeed(r, r.tracks[0]!.clips[0]!.id, 2)).toThrow(/speed ramp/);
    expect(() => updateClip(r, r.tracks[0]!.clips[0]!.id, { reverse: true })).toThrow(/reverse/);
    expect(setSpeedRamp(r, r.tracks[0]!.clips[0]!.id, null).tracks[0]!.clips[0]!.speedRamp).toBeNull();
  });

  it("keeps every frame's source time when a ramped clip is split or trimmed", () => {
    const { tl, id } = base();
    const r = setSpeedRamp(tl, id, setKeyframe(setKeyframe(staticProp(1), 0, 0.5, { type: "easeInOut" }), 80, 3));
    const before = r.tracks[0]!.clips[0]!;
    const times = Array.from({ length: 100 }, (_, i) => sourceTimeAt(before, 10 + i, 25));
    const split = splitClip(r, id, 10 + 37);
    const [left, right] = split.tracks[0]!.clips;
    for (let i = 0; i < 100; i++) {
      const c = 10 + i < right!.start ? left! : right!;
      expect(sourceTimeAt(c, 10 + i, 25), `frame ${i}`).toBeCloseTo(times[i]!, 6);
    }
    const trimmed = trimStart(r, id, 10 + 20).tracks[0]!.clips[0]!;
    for (let i = 20; i < 100; i++) expect(sourceTimeAt(trimmed, 10 + i, 25)).toBeCloseTo(times[i]!, 6);
    expect(maxDuration(right!, 25)).toBeGreaterThan(right!.duration);
  });
});
