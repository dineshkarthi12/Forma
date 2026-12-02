import { NEUTRAL_GRADE, type ColorGrade, type CurvePoint, type Wheel } from "@forma/color-engine";
import { Button, PanelSection, Select, Slider, Tabs } from "@forma/ui";
import { useState } from "react";
import { CurveEditor } from "../photo/CurveEditor";
import { ColorWheel } from "./ColorWheel";

const FLAT_HUE: CurvePoint[] = [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1].map((x) => ({ x, y: 0.5 }));

export interface ColorPanelProps {
  grade: ColorGrade;
  onLive: (g: ColorGrade) => void;
  onCommit: (label: string, g: ColorGrade, key?: string) => void;
  luts: Array<{ id: string; name: string; text: string }>;
  lutId: string | null;
  onLut: (id: string | null) => void;
  references: Array<{ id: string; name: string }>;
  onMatch: (referenceId: string) => Promise<void>;
}

/** Primary + secondary grading controls for the colour workspace. */
export function ColorPanel({ grade, onLive, onCommit, luts, lutId, onLut, references, onMatch }: ColorPanelProps) {
  const [hueMode, setHueMode] = useState<"hueVsHue" | "hueVsSat" | "hueVsLum">("hueVsSat");
  const [ref, setRef] = useState("");
  const [matching, setMatching] = useState(false);
  const wheel = (key: "lift" | "gamma" | "gain" | "offset", label: string, range: number) => (
    <ColorWheel label={label} range={range} value={grade[key]}
      onChange={(w: Wheel) => onLive({ ...grade, [key]: w })}
      onCommit={(w: Wheel) => onCommit(label, { ...grade, [key]: w }, `grade.${key}`)} />
  );
  const huePts = grade[hueMode].length ? grade[hueMode] : FLAT_HUE;
  // Hue wraps: x=0 and x=1 are both red and must stay equal.
  const syncEnds = (pts: CurvePoint[]) => {
    const prevFirst = huePts[0]!.y;
    const first = pts[0]!, last = pts[pts.length - 1]!;
    const y = first.y !== prevFirst ? first.y : last.y;
    return pts.map((p, i) => (i === 0 || i === pts.length - 1 ? { ...p, y } : p));
  };
  return (
    <>
      <PanelSection title="Colour wheels">
        <div className="grid grid-cols-2 gap-x-2 gap-y-4">
          {wheel("lift", "Lift", 0.25)}
          {wheel("gamma", "Gamma", 0.25)}
          {wheel("gain", "Gain", 0.5)}
          {wheel("offset", "Offset", 0.25)}
        </div>
        <p className="mt-2 text-caption text-text-muted">Drag a puck (Shift = fine), arrow keys nudge, double-click resets.</p>
      </PanelSection>
      <PanelSection title="Primaries">
        <Slider label="Contrast" min={-1} max={1} step={0.01} value={grade.contrast} format={(v) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}`}
          onChange={(v) => onLive({ ...grade, contrast: v })} onCommit={(v) => onCommit("Contrast", { ...grade, contrast: v }, "grade.contrast")} />
        <Slider label="Pivot" min={0.1} max={0.9} step={0.005} defaultValue={0.435} value={grade.pivot} format={(v) => v.toFixed(3)}
          onChange={(v) => onLive({ ...grade, pivot: v })} onCommit={(v) => onCommit("Pivot", { ...grade, pivot: v }, "grade.pivot")} />
        <Slider label="Saturation" min={0} max={2} step={0.01} defaultValue={1} value={grade.saturation} format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => onLive({ ...grade, saturation: v })} onCommit={(v) => onCommit("Saturation", { ...grade, saturation: v }, "grade.saturation")} />
      </PanelSection>
      <PanelSection title="Hue curves" defaultOpen={false}>
        <Tabs label="Hue curve" size="sm" className="mb-2" value={hueMode} onChange={setHueMode}
          items={[{ id: "hueVsHue", label: "Hue vs Hue" }, { id: "hueVsSat", label: "Hue vs Sat" }, { id: "hueVsLum", label: "Hue vs Lum" }]} />
        <CurveEditor points={huePts} onChange={(p) => onLive({ ...grade, [hueMode]: syncEnds(p) })} onCommit={() => onCommit("Hue curve", grade, `grade.${hueMode}`)} />
        <div aria-hidden="true" className="mt-1 h-2 rounded-full" style={{ background: "linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)" }} />
      </PanelSection>
      <PanelSection title="Look (LUT)" defaultOpen={false}>
        {luts.length === 0 ? <p className="text-body-sm text-text-secondary">Upload a .cube file to this workspace to use it as a look.</p> : (
          <>
            <Select aria-label="LUT" value={lutId ?? ""} onChange={(e) => onLut(e.target.value || null)}>
              <option value="">None</option>
              {luts.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </Select>
            {lutId && <Slider label="Strength" min={0} max={1} step={0.01} defaultValue={1} value={grade.lutStrength} format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => onLive({ ...grade, lutStrength: v })} onCommit={(v) => onCommit("LUT strength", { ...grade, lutStrength: v }, "grade.lut")} />}
          </>
        )}
      </PanelSection>
      <PanelSection title="Shot match" defaultOpen={false}>
        {references.length === 0 ? <p className="text-body-sm text-text-secondary">Add another photo to this project to match against it.</p> : (
          <div className="space-y-2">
            <Select aria-label="Reference image" value={ref} onChange={(e) => setRef(e.target.value)}>
              <option value="">Choose a reference…</option>
              {references.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
            <Button size="sm" className="w-full" disabled={!ref} loading={matching} onClick={async () => { setMatching(true); try { await onMatch(ref); } finally { setMatching(false); } }}>
              Match to reference
            </Button>
            <p className="text-caption text-text-muted">Sets gain and offset so channel averages and contrast match the reference.</p>
          </div>
        )}
      </PanelSection>
      <div className="p-3"><Button size="sm" variant="ghost" onClick={() => onCommit("Reset grade", NEUTRAL_GRADE)}>Reset grade</Button></div>
    </>
  );
}
