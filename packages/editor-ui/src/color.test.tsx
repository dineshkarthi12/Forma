import { compileGrade, NEUTRAL_GRADE, type Wheel } from "@forma/color-engine";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ColorWheel } from "./color/ColorWheel";
import { puckToWheel, wheelToPuck } from "./color/wheel-math";

describe("wheel maths", () => {
  it("round-trips puck ↔ offsets", () => {
    for (const [x, y] of [[0, 0], [0.5, 0], [0, -0.7], [0.3, 0.4], [-0.6, -0.6]] as const) {
      const w = puckToWheel(x, y, 0.25, 0);
      const p = wheelToPuck(w, 0.25);
      expect(p.x).toBeCloseTo(x, 3);
      expect(p.y).toBeCloseTo(y, 3);
    }
  });
  it("produces luminance-neutral tints (channel offsets sum to zero)", () => {
    const w = puckToWheel(0.8, -0.3, 0.5, 0);
    expect(w.r + w.g + w.b).toBeCloseTo(0, 3);
  });
  it("pushing the gain puck toward red warms highlights in the actual grade", () => {
    const gain = puckToWheel(1, 0, 0.5, 0); // angle 0 = red
    const f = compileGrade({ ...NEUTRAL_GRADE, gain });
    const px = new Float32Array([0.8, 0.8, 0.8]);
    f(px, 0);
    expect(px[0]!).toBeGreaterThan(0.95);
    expect(px[1]!).toBeLessThan(0.7);
  });
});

describe("ColorWheel", () => {
  function H({ onCommit }: { onCommit: (w: Wheel) => void }) {
    const [w, setW] = useState<Wheel>({ r: 0, g: 0, b: 0, y: 0 });
    return <ColorWheel label="Gain" range={0.5} value={w} onChange={setW} onCommit={(x) => { setW(x); onCommit(x); }} />;
  }
  it("is keyboard operable and resets with Delete", () => {
    const commit = vi.fn();
    render(<H onCommit={commit} />);
    const puck = screen.getByRole("slider", { name: "Gain" });
    fireEvent.keyDown(puck, { key: "ArrowRight", shiftKey: true });
    const w = commit.mock.calls.at(-1)![0] as Wheel;
    expect(w.r).toBeGreaterThan(0);
    expect(puck.getAttribute("aria-valuetext")).toMatch(/^R \+0\.0/);
    fireEvent.keyDown(puck, { key: "Delete" });
    expect(commit.mock.calls.at(-1)![0]).toEqual({ r: 0, g: 0, b: 0, y: 0 });
    expect(screen.getByRole("slider", { name: "Gain master" })).toBeInTheDocument();
  });
});
