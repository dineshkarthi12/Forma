import { describe, expect, it } from "vitest";
import {
  EditError, addClip, addMarker, appendClip, createClip, createTimeline, findClip, moveClip, removeClip, resolveVideoFrame,
  rippleTrimEnd, rippleTrimStart, rollEdit, setSpeed, slideEdit, slipEdit, snapFrame, sourceTimeAt, splitAll, splitClip,
  timelineDuration, trimEnd, trimStart, updateClip, updateTrack, validateTimeline, evaluateKeyframes, cubicBezier,
  setKeyframe, staticProp, atempoChain, keyframeExpr, parseProgress, type Timeline,
} from "./index";

const FPS = 25;
function setup() {
  let tl = createTimeline({ fps: FPS });
  const v1 = tl.tracks[0]!.id;
  // three 4s clips from 10s sources, each starting 2s into its source (2s handles)
  for (const name of ["A", "B", "C"]) {
    tl = appendClip(tl, v1, createClip({ kind: "video", name, assetId: name, start: 0, duration: 100, sourceIn: 2, sourceDuration: 10 }));
  }
  const id = (n: string) => tl.tracks[0]!.clips.find((c) => c.name === n)!.id;
  return { tl, v1, a: id("A"), b: id("B"), c: id("C") };
}
const clips = (tl: Timeline, ti = 0) => tl.tracks[ti]!.clips.map((c) => [c.name, c.start, c.duration, +c.sourceIn.toFixed(4)]);

describe("placement", () => {
  it("appends clips back to back", () => {
    const { tl } = setup();
    expect(clips(tl)).toEqual([["A", 0, 100, 2], ["B", 100, 100, 2], ["C", 200, 100, 2]]);
    expect(timelineDuration(tl)).toBe(300);
    expect(validateTimeline(tl)).toEqual([]);
  });
  it("overwrite carves existing clips, splitting when needed", () => {
    const { tl, v1 } = setup();
    const out = addClip(tl, v1, createClip({ kind: "color", name: "X", start: 150, duration: 20 }));
    expect(clips(out)).toEqual([["A", 0, 100, 2], ["B", 100, 50, 2], ["X", 150, 20, 0], ["B", 170, 30, 4.8], ["C", 200, 100, 2]]);
    expect(validateTimeline(out)).toEqual([]);
  });
  it("insert ripples later clips", () => {
    const { tl, v1 } = setup();
    const out = addClip(tl, v1, createClip({ kind: "color", name: "X", start: 100, duration: 25 }), "insert");
    expect(clips(out).map((c) => [c[0], c[1]])).toEqual([["A", 0], ["X", 100], ["B", 125], ["C", 225]]);
  });
  it("rejects audio clips on video tracks and edits on locked tracks", () => {
    const { tl, v1 } = setup();
    expect(() => addClip(tl, v1, createClip({ kind: "audio", name: "s", start: 0, duration: 5 }))).toThrow(EditError);
    const locked = updateTrack(tl, v1, { locked: true });
    expect(() => trimEnd(locked, locked.tracks[0]!.clips[0]!.id, 50)).toThrow(/locked/);
  });
});

describe("trim / ripple / roll / slip / slide", () => {
  it("trims within source handles and neighbours", () => {
    const { tl, a, b } = setup();
    const t1 = trimEnd(tl, a, 60);
    expect(findClip(t1, a).clip.duration).toBe(60);
    expect(() => trimEnd(t1, a, 120)).toThrow(/overlap/);
    const t2 = trimStart(t1, b, 110);
    expect(findClip(t2, b).clip.sourceIn).toBeCloseTo(2.4);
    expect(() => trimStart(t2, b, 50)).toThrow(/before the in-point|overlap/);
  });
  it("cannot extend past the end of the source", () => {
    const { tl, c } = setup();
    expect(trimEnd(tl, c, 400).tracks[0]!.clips.at(-1)!.duration).toBe(200); // 2s+8s = 10s source
    expect(() => trimEnd(tl, c, 402)).toThrow(/after the out-point/);
  });
  it("ripple trim end shifts later clips", () => {
    const { tl, a } = setup();
    const out = rippleTrimEnd(tl, a, 80);
    expect(clips(out).map((c) => c[1])).toEqual([0, 80, 180]);
  });
  it("ripple trim start keeps position and closes the gap", () => {
    const { tl, b } = setup();
    const out = rippleTrimStart(tl, b, 25);
    expect(clips(out)).toEqual([["A", 0, 100, 2], ["B", 100, 75, 3], ["C", 175, 100, 2]]);
  });
  it("roll moves the cut without changing total length", () => {
    const { tl, a } = setup();
    const out = rollEdit(tl, a, 20);
    expect(clips(out)).toEqual([["A", 0, 120, 2], ["B", 120, 80, 2.8], ["C", 200, 100, 2]]);
    expect(timelineDuration(out)).toBe(300);
    expect(() => rollEdit(tl, a, -60)).toThrow(/before the in-point/);
  });
  it("slip changes the source window only", () => {
    const { tl, b } = setup();
    const out = slipEdit(tl, b, -25);
    expect(clips(out)[1]).toEqual(["B", 100, 100, 1]);
    expect(() => slipEdit(tl, b, -60)).toThrow();
  });
  it("slide moves a clip between neighbours that compensate", () => {
    const { tl, b } = setup();
    const out = slideEdit(tl, b, 10);
    expect(clips(out)).toEqual([["A", 0, 110, 2], ["B", 110, 100, 2], ["C", 210, 90, 2.4]]);
    expect(timelineDuration(out)).toBe(300);
  });
});

describe("split / move / delete / speed", () => {
  it("splits at a frame with continuous source time", () => {
    const { tl, b } = setup();
    const out = splitClip(tl, b, 140);
    expect(clips(out)).toEqual([["A", 0, 100, 2], ["B", 100, 40, 2], ["B", 140, 60, 3.6], ["C", 200, 100, 2]]);
    expect(() => splitClip(tl, b, 100)).toThrow(/inside/);
  });
  it("split preserves what is shown on every frame", () => {
    const { tl, b } = setup();
    const out = splitClip(tl, b, 133);
    for (const f of [100, 132, 133, 199]) {
      const before = resolveVideoFrame(tl, f)[0]!.sourceTime;
      const after = resolveVideoFrame(out, f)[0]!.sourceTime;
      expect(after).toBeCloseTo(before, 9);
    }
  });
  it("splitAll cuts every unlocked track under the playhead", () => {
    const { tl } = setup();
    const a1 = tl.tracks[2]!.id;
    let t = appendClip(tl, a1, createClip({ kind: "audio", name: "music", assetId: "m", start: 0, duration: 300, sourceDuration: 60 }));
    t = splitAll(t, 150);
    expect(t.tracks[0]!.clips.length).toBe(4);
    expect(t.tracks[2]!.clips.length).toBe(2);
  });
  it("moves linked A/V clips together", () => {
    let tl = createTimeline({ fps: FPS });
    const [v1, , a1] = tl.tracks.map((t) => t.id);
    tl = addClip(tl, v1!, createClip({ kind: "video", name: "v", assetId: "x", start: 0, duration: 50, sourceDuration: 10, linkId: "L" }));
    tl = addClip(tl, a1!, createClip({ kind: "audio", name: "a", assetId: "x", start: 0, duration: 50, sourceDuration: 10, linkId: "L" }));
    const vid = tl.tracks[0]!.clips[0]!.id;
    const moved = moveClip(tl, vid, { start: 30 });
    expect(moved.tracks[0]!.clips[0]!.start).toBe(30);
    expect(moved.tracks[2]!.clips[0]!.start).toBe(30);
    const del = removeClip(moved, vid);
    expect(del.tracks[2]!.clips.length).toBe(0);
  });
  it("ripple delete closes the gap", () => {
    const { tl, b } = setup();
    expect(clips(removeClip(tl, b, { ripple: true })).map((c) => c[1])).toEqual([0, 100]);
  });
  it("speed change keeps the source span and respects neighbours", () => {
    const { tl, c, a } = setup();
    const fast = setSpeed(tl, c, 2);
    expect(findClip(fast, c).clip.duration).toBe(50);
    expect(() => setSpeed(tl, a, 0.5)).toThrow(/room/);
    const rippled = setSpeed(tl, a, 0.5, { ripple: true });
    expect(clips(rippled).map((x) => x[1])).toEqual([0, 200, 300]);
    expect(sourceTimeAt(findClip(fast, c).clip, 225, FPS)).toBeCloseTo(4);
  });
  it("reverse playback maps time backwards", () => {
    const { tl, a } = setup();
    const r = updateClip(tl, a, { reverse: true });
    expect(resolveVideoFrame(r, 0)[0]!.sourceTime).toBeCloseTo(6);
    expect(resolveVideoFrame(r, 99)[0]!.sourceTime).toBeCloseTo(2.04);
  });
  it("validates crossfade handles and fades", () => {
    const { tl, b } = setup();
    expect(() => updateClip(tl, b, { crossfadeIn: 60 })).toThrow(/handle/);
    const ok = updateClip(tl, b, { crossfadeIn: 25 });
    const layers = resolveVideoFrame(ok, 90); // 10 frames before cut, inside crossfade
    expect(layers.map((l) => l.clip.name)).toEqual(["A", "B"]);
    expect(layers[1]!.opacity).toBeCloseTo(15 / 25);
    expect(() => updateClip(tl, b, { fadeIn: 80, fadeOut: 30 })).toThrow(/Fades/);
  });
});

describe("snapping & markers", () => {
  it("snaps to clip edges, markers and playhead", () => {
    let { tl } = setup();
    tl = addMarker(tl, 163, "beat");
    expect(snapFrame(tl, 103, 5)).toEqual({ frame: 100, snapped: true });
    expect(snapFrame(tl, 160, 5)).toEqual({ frame: 163, snapped: true });
    expect(snapFrame(tl, 130, 5, { playhead: 128 })).toEqual({ frame: 128, snapped: true });
    expect(snapFrame(tl, 130, 5)).toEqual({ frame: 130, snapped: false });
  });
});

describe("keyframes", () => {
  it("cubic bezier matches CSS ease endpoints and midpoint symmetry", () => {
    const ease = cubicBezier(0.42, 0, 0.58, 1);
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(0.5)).toBeCloseTo(0.5, 4);
    expect(ease(0.25)).toBeLessThan(0.25);
  });
  it("interpolates with per-key easing and holds", () => {
    let p = staticProp(0);
    p = setKeyframe(p, 0, 0);
    p = setKeyframe(p, 10, 100, { type: "hold" });
    p = setKeyframe(p, 20, 50);
    expect(evaluateKeyframes(p.keyframes, 5, 0)).toBe(50);
    expect(evaluateKeyframes(p.keyframes, 15, 0)).toBe(100);
    expect(evaluateKeyframes(p.keyframes, 25, 0)).toBe(50);
  });
});

describe("ffmpeg helpers", () => {
  it("chains atempo within its 0.5–2 limits", () => {
    expect(atempoChain(1)).toEqual([]);
    expect(atempoChain(4)).toEqual(["atempo=2", "atempo=2"]);
    expect(atempoChain(0.25)).toEqual(["atempo=0.5", "atempo=0.5"]);
    expect(atempoChain(3)).toEqual(["atempo=2", "atempo=1.5"]);
  });
  it("keyframe expressions evaluate like the preview", () => {
    let p = staticProp(0);
    p = setKeyframe(p, 0, 0);
    p = setKeyframe(p, 50, 100);
    const expr = keyframeExpr(p, 2, 25).replace(/\\,/g, ",");
    const evalAt = (t: number) => Function("t", "lt", "gte", "ifn", `return ${expr.replace(/if\(/g, "ifn(")}`)(t, (a: number, b: number) => a < b, (a: number, b: number) => a >= b, (c: boolean, a: number, b: number) => (c ? a : b));
    expect(evalAt(1)).toBe(0);
    expect(evalAt(3)).toBeCloseTo(50, 5);
    expect(evalAt(9)).toBe(100);
  });
  it("parses progress lines", () => {
    expect(parseProgress("out_time_us=2500000", 10)).toBeCloseTo(0.25);
    expect(parseProgress("progress=end", 10)).toBe(1);
    expect(parseProgress("fps=30", 10)).toBeNull();
  });
});
