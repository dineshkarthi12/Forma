import { describe, expect, it } from "vitest";
import { clampBezier, curveRange, dragHandle, easingToBezier, evaluateProperty, moveKeyframe, segmentHandles, setKeyframe, setSegmentEasing, staticProp } from "./index";

const anim = () => setKeyframe(setKeyframe(setKeyframe(staticProp(0), 0, 0), 20, 100), 40, 50);

describe("graph editor helpers", () => {
  it("moves a keyframe without crossing its neighbours or leaving the clip", () => {
    expect(moveKeyframe(anim(), 1, 70, 80, 50).keyframes.map((k) => [k.frame, k.value])).toEqual([[0, 0], [20 + 19, 80], [40, 50]]);
    expect(moveKeyframe(anim(), 1, -5, 10, 50).keyframes[1]!.frame).toBe(1);
    expect(moveKeyframe(anim(), 2, 90, 50, 50).keyframes[2]!.frame).toBe(49);
    expect(moveKeyframe(anim(), 0, 12.6, 5, 50).keyframes[0]).toMatchObject({ frame: 13, value: 5 });
  });

  it("converts easings to equivalent bezier control points", () => {
    expect(easingToBezier({ type: "hold" })).toBeNull();
    const p = setSegmentEasing(anim(), 0, { type: "easeInOut" });
    const asBezier = setSegmentEasing(anim(), 0, { type: "bezier", bezier: easingToBezier({ type: "easeInOut" })! });
    const lin = setSegmentEasing(anim(), 0, { type: "bezier", bezier: easingToBezier({ type: "linear" })! });
    for (let f = 0; f <= 20; f++) {
      expect(evaluateProperty(asBezier, f)).toBeCloseTo(evaluateProperty(p, f), 4);
      expect(evaluateProperty(lin, f)).toBeCloseTo(f * 5, 3);
    }
  });

  it("drags handles into a custom curve that the evaluator follows", () => {
    // Handle 1 to (frame 0, value 100): steep start; handle 2 to (frame 20, value 100): flat landing.
    let p = dragHandle(anim(), 0, 1, 0, 100);
    p = dragHandle(p, 0, 2, 20, 100);
    expect(p.keyframes[0]!.easing).toEqual({ type: "bezier", bezier: [0, 1, 1, 1] });
    expect(evaluateProperty(p, 5)).toBeGreaterThan(60); // ease-out shape: most of the change early
    const h = segmentHandles(p, 0)!;
    expect(h.h1).toEqual([0, 100]);
    expect(h.h2).toEqual([20, 100]);
  });

  it("keeps handles monotone in time and bounds overshoot", () => {
    expect(clampBezier([-0.5, 5, 1.5, -3])).toEqual([0, 2, 1, -1]);
    const p = dragHandle(anim(), 0, 1, -10, 1000);
    expect(p.keyframes[0]!.easing.bezier).toEqual([0, 2, 2 / 3, 2 / 3]);
  });

  it("only changes handle timing on a flat segment", () => {
    const flat = setKeyframe(setKeyframe(staticProp(0), 0, 10), 10, 10);
    const p = dragHandle(flat, 0, 1, 5, 999);
    expect(p.keyframes[0]!.easing.bezier).toEqual([0.5, 1 / 3, 2 / 3, 2 / 3]);
  });

  it("frames the curve's value range, including overshoot", () => {
    const p = setSegmentEasing(anim(), 0, { type: "bezier", bezier: [0.3, 2, 0.7, 1] });
    const r = curveRange(p, 50);
    expect(r.max).toBeGreaterThan(100);
    expect(r.min).toBeLessThan(0);
    expect(curveRange(staticProp(1), 10).min).toBeLessThan(1);
  });
});
