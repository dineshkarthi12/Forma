import { BLEND_MODES, createImageLayer, createLayer, MAX_LAYERS, type BlendMode, type LayerAdjust, type PhotoLayer } from "@forma/image-engine";
import { Button, IconButton, Input, PanelSection, Select, Slider, Switch, Tabs, cn } from "@forma/ui";
import { ChevronDown, ChevronUp, Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { BrushSettings } from "./MaskOverlay";

const BLEND_LABEL: Record<BlendMode, string> = {
  normal: "Normal", multiply: "Multiply", screen: "Screen", overlay: "Overlay", softLight: "Soft light", color: "Colour", luminosity: "Luminosity",
};
const ADD: Array<{ id: string; label: string; make: () => PhotoLayer }> = [
  { id: "brush", label: "Brush adjustment", make: () => createLayer("adjust", "brush") },
  { id: "linear", label: "Linear gradient", make: () => createLayer("adjust", "linear") },
  { id: "radial", label: "Radial gradient", make: () => createLayer("adjust", "radial") },
  { id: "full", label: "Whole-image adjustment", make: () => createLayer("adjust", "full") },
  { id: "fill", label: "Colour fill", make: () => createLayer("fill", "full") },
];
const IMAGE_KIND = "image";
const ADJ: Array<{ key: keyof LayerAdjust; label: string; min: number; max: number; step: number }> = [
  { key: "exposure", label: "Exposure", min: -4, max: 4, step: 0.05 },
  { key: "contrast", label: "Contrast", min: -100, max: 100, step: 1 },
  { key: "highlights", label: "Highlights", min: -100, max: 100, step: 1 },
  { key: "shadows", label: "Shadows", min: -100, max: 100, step: 1 },
  { key: "temperature", label: "Temperature", min: -100, max: 100, step: 1 },
  { key: "tint", label: "Tint", min: -100, max: 100, step: 1 },
  { key: "saturation", label: "Saturation", min: -100, max: 100, step: 1 },
];
const MASK_LABEL = { full: "Whole image", linear: "Linear gradient", radial: "Radial gradient", brush: "Brush" } as const;
const kindLabel = (l: PhotoLayer) => (l.kind === "fill" ? "Fill" : l.kind === "image" ? "Image" : "Adjust");

/**
 * Layer stack for masked local adjustments and colour fills. Layers are listed
 * top first (they apply bottom to top).
 */
export function LayersPanel({ layers, selectedId, onSelect, onLive, onCommit, brush, onBrush, showMask, onShowMask, pictures = [], missingPictures = [] }: {
  layers: PhotoLayer[];
  /** Other photos that can be placed as image layers. */
  pictures?: Array<{ id: string; name: string }>;
  /** Asset ids of image layers whose picture couldn't be loaded. */
  missingPictures?: string[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onLive: (layers: PhotoLayer[]) => void;
  onCommit: (label: string, layers: PhotoLayer[], key?: string) => void;
  brush: BrushSettings;
  onBrush: (b: BrushSettings) => void;
  showMask: boolean;
  onShowMask: (v: boolean) => void;
}) {
  const [addKind, setAddKind] = useState("brush");
  const [picture, setPicture] = useState<string>("");
  const sel = layers.find((l) => l.id === selectedId) ?? null;
  const idx = sel ? layers.indexOf(sel) : -1;
  const replace = (l: PhotoLayer) => layers.map((x) => (x.id === l.id ? l : x));
  const liveL = (l: PhotoLayer) => onLive(replace(l));
  const commitL = (label: string, l: PhotoLayer, key?: string) => onCommit(label, replace(l), key);

  const add = () => {
    const pic = pictures.find((p) => p.id === (picture || pictures[0]?.id));
    if (addKind === IMAGE_KIND && !pic) return;
    const l = addKind === IMAGE_KIND ? createImageLayer(pic!.id, pic!.name) : ADD.find((a) => a.id === addKind)!.make();
    onCommit(`Add ${l.name}`, [...layers, l]);
    onSelect(l.id);
    if (l.mask.kind === "brush") onBrush({ ...brush, mode: "paint" });
  };
  const moveBy = (d: number) => {
    if (!sel) return;
    const j = idx + d;
    if (j < 0 || j >= layers.length) return;
    const next = [...layers];
    [next[idx], next[j]] = [next[j]!, next[idx]!];
    onCommit(d > 0 ? "Move layer up" : "Move layer down", next);
  };

  return (
    <>
      <PanelSection title="Layers">
        <div className="flex gap-1">
          <Select aria-label="New layer type" value={addKind} onChange={(e) => setAddKind(e.target.value)} className="min-w-0 flex-1">
            {ADD.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            <option value={IMAGE_KIND} disabled={!pictures.length}>Image from project{pictures.length ? "" : " (no other photos)"}</option>
          </Select>
          <Button size="sm" icon={<Plus size={14} />} onClick={add} disabled={layers.length >= MAX_LAYERS || (addKind === IMAGE_KIND && !pictures.length)}>Add</Button>
        </div>
        {addKind === IMAGE_KIND && pictures.length > 0 && (
          <Select aria-label="Picture to place" className="mt-1" value={picture || pictures[0]!.id} onChange={(e) => setPicture(e.target.value)}>
            {pictures.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        )}
        {layers.length === 0 ? (
          <p className="mt-3 text-body-sm text-text-secondary">No layers yet. Add a brush, gradient or fill to adjust part of the photo.</p>
        ) : (
          <ul className="mt-2 space-y-1" aria-label="Layer stack">
            {[...layers].reverse().map((l) => (
              <li key={l.id} className={cn("flex items-center gap-1 rounded-md border px-1 py-1", l.id === selectedId ? "border-brand bg-accent-soft" : "border-border")}>
                <IconButton size="xs" label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`} onClick={() => onCommit(l.visible ? "Hide layer" : "Show layer", replace({ ...l, visible: !l.visible }))}>
                  {l.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                </IconButton>
                <button type="button" aria-pressed={l.id === selectedId} onClick={() => onSelect(l.id === selectedId ? null : l.id)}
                  className="min-w-0 flex-1 truncate rounded-sm px-1 text-left text-body-sm text-text focus-visible:outline-none focus-visible:shadow-focus">
                  {l.name}
                  <span className="block text-caption text-text-muted">{kindLabel(l)} · {MASK_LABEL[l.mask.kind]}{l.mask.strokes.length ? ` + ${l.mask.strokes.length} stroke${l.mask.strokes.length > 1 ? "s" : ""}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {sel && (
          <div className="mt-2 flex gap-1">
            <IconButton size="xs" label="Move layer up" onClick={() => moveBy(1)} disabled={idx >= layers.length - 1}><ChevronUp size={13} /></IconButton>
            <IconButton size="xs" label="Move layer down" onClick={() => moveBy(-1)} disabled={idx <= 0}><ChevronDown size={13} /></IconButton>
            <div className="flex-1" />
            <IconButton size="xs" label="Delete layer" onClick={() => { onCommit("Delete layer", layers.filter((x) => x.id !== sel.id)); onSelect(null); }}><Trash2 size={13} /></IconButton>
          </div>
        )}
      </PanelSection>

      {sel && (
        <>
          <PanelSection title="Layer">
            <div className="space-y-2">
              <Input aria-label="Layer name" defaultValue={sel.name} key={sel.id} maxLength={60}
                onBlur={(e) => e.target.value.trim() && e.target.value !== sel.name && commitL("Rename layer", { ...sel, name: e.target.value.trim() })} />
              <Select aria-label="Blend mode" value={sel.blend} onChange={(e) => commitL("Blend mode", { ...sel, blend: e.target.value as BlendMode })}>
                {BLEND_MODES.map((b) => <option key={b} value={b}>{BLEND_LABEL[b]}</option>)}
              </Select>
              <Slider label="Opacity" min={0} max={100} step={1} value={Math.round(sel.opacity * 100)} format={(v) => `${v}%`}
                onChange={(v) => liveL({ ...sel, opacity: v / 100 })} onCommit={(v) => commitL("Layer opacity", { ...sel, opacity: v / 100 }, `${sel.id}.opacity`)} />
              {sel.kind === "image" && sel.image && (
                <>
                  {missingPictures.includes(sel.image.assetId) && <p role="alert" className="text-caption text-danger">“{sel.image.name}” isn’t available, so this layer is skipped.</p>}
                  {pictures.length > 0 && (
                    <Select aria-label="Picture" value={sel.image.assetId} onChange={(e) => { const p = pictures.find((x) => x.id === e.target.value)!; commitL("Replace picture", { ...sel, name: p.name, image: { ...sel.image!, assetId: p.id, name: p.name } }); }}>
                      {pictures.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </Select>
                  )}
                  <Slider label="Picture size" min={2} max={300} step={1} value={Math.round(sel.image.width * 100)} format={(v) => `${v}%`}
                    onChange={(v) => liveL({ ...sel, image: { ...sel.image!, width: v / 100 } })} onCommit={(v) => commitL("Picture size", { ...sel, image: { ...sel.image!, width: v / 100 } }, `${sel.id}.w`)} />
                  <Slider label="Picture rotation" min={-180} max={180} step={1} value={Math.round(sel.image.rotation)} format={(v) => `${v}°`}
                    onChange={(v) => liveL({ ...sel, image: { ...sel.image!, rotation: v } })} onCommit={(v) => commitL("Picture rotation", { ...sel, image: { ...sel.image!, rotation: v } }, `${sel.id}.r`)} />
                </>
              )}
              {sel.kind === "fill" && (
                <label className="flex items-center justify-between text-panel text-text-secondary">Fill colour
                  <input type="color" aria-label="Fill colour" value={sel.color} onChange={(e) => commitL("Fill colour", { ...sel, color: e.target.value.toUpperCase() }, `${sel.id}.color`)} className="h-6 w-10" />
                </label>
              )}
            </div>
          </PanelSection>

          <PanelSection title={`Mask · ${MASK_LABEL[sel.mask.kind]}`}>
            <div className="space-y-2">
              <Tabs label="Brush" size="sm" value={brush.mode} onChange={(mode) => onBrush({ ...brush, mode })}
                items={[{ id: "off", label: "Handles" }, { id: "paint", label: "Paint" }, { id: "erase", label: "Erase" }]} />
              {brush.mode !== "off" && (
                <>
                  <Slider label="Brush size" min={0.5} max={40} step={0.5} value={+(brush.size * 100).toFixed(1)} format={(v) => `${v}%`}
                    onChange={(v) => onBrush({ ...brush, size: v / 100 })} onCommit={(v) => onBrush({ ...brush, size: v / 100 })} />
                  <Slider label="Feather" min={0} max={100} step={1} value={Math.round(brush.feather * 100)} format={(v) => `${v}%`}
                    onChange={(v) => onBrush({ ...brush, feather: v / 100 })} onCommit={(v) => onBrush({ ...brush, feather: v / 100 })} />
                  <Slider label="Flow" min={5} max={100} step={1} value={Math.round(brush.flow * 100)} format={(v) => `${v}%`}
                    onChange={(v) => onBrush({ ...brush, flow: v / 100 })} onCommit={(v) => onBrush({ ...brush, flow: v / 100 })} />
                </>
              )}
              {sel.mask.kind === "radial" && (
                <>
                  <Slider label="Mask feather" min={0} max={100} step={1} value={Math.round(sel.mask.radial.feather * 100)} format={(v) => `${v}%`}
                    onChange={(v) => liveL({ ...sel, mask: { ...sel.mask, radial: { ...sel.mask.radial, feather: v / 100 } } })}
                    onCommit={(v) => commitL("Mask feather", { ...sel, mask: { ...sel.mask, radial: { ...sel.mask.radial, feather: v / 100 } } }, `${sel.id}.feather`)} />
                  <Slider label="Mask angle" min={-90} max={90} step={1} value={Math.round(sel.mask.radial.angle)} format={(v) => `${v}°`}
                    onChange={(v) => liveL({ ...sel, mask: { ...sel.mask, radial: { ...sel.mask.radial, angle: v } } })}
                    onCommit={(v) => commitL("Mask angle", { ...sel, mask: { ...sel.mask, radial: { ...sel.mask.radial, angle: v } } }, `${sel.id}.angle`)} />
                </>
              )}
              <div className="flex items-center justify-between text-panel text-text-secondary">Invert mask
                <Switch label="Invert mask" checked={sel.mask.invert} onChange={(v) => commitL("Invert mask", { ...sel, mask: { ...sel.mask, invert: v } })} />
              </div>
              <div className="flex items-center justify-between text-panel text-text-secondary">Show mask overlay
                <Switch label="Show mask overlay" checked={showMask} onChange={onShowMask} />
              </div>
              <div className="flex items-center justify-between text-panel text-text-secondary">Luminance range
                <Switch label="Luminance range" checked={sel.mask.range.enabled} onChange={(v) => commitL("Luminance range", { ...sel, mask: { ...sel.mask, range: { ...sel.mask.range, enabled: v } } })} />
              </div>
              {sel.mask.range.enabled && (["min", "max"] as const).map((k) => (
                <Slider key={k} label={k === "min" ? "Darkest tone" : "Brightest tone"} min={0} max={100} step={1} value={Math.round(sel.mask.range[k] * 100)}
                  onChange={(v) => liveL({ ...sel, mask: { ...sel.mask, range: { ...sel.mask.range, [k]: v / 100 } } })}
                  onCommit={(v) => commitL("Luminance range", { ...sel, mask: { ...sel.mask, range: { ...sel.mask.range, [k]: v / 100 } } }, `${sel.id}.range.${k}`)} />
              ))}
              {sel.mask.strokes.length > 0 && (
                <Button size="xs" variant="ghost" onClick={() => commitL("Clear brush strokes", { ...sel, mask: { ...sel.mask, strokes: [] } })}>Clear brush strokes</Button>
              )}
            </div>
          </PanelSection>

          {sel.kind === "adjust" && (
            <PanelSection title="Adjust masked area">
              {ADJ.map((a) => (
                <Slider key={a.key} label={a.label} min={a.min} max={a.max} step={a.step} value={sel.adjust[a.key]}
                  format={a.key === "exposure" ? (v) => `${v > 0 ? "+" : ""}${v.toFixed(2)} EV` : undefined}
                  onChange={(v) => liveL({ ...sel, adjust: { ...sel.adjust, [a.key]: v } })}
                  onCommit={(v) => commitL(`Layer ${a.label.toLowerCase()}`, { ...sel, adjust: { ...sel.adjust, [a.key]: v } }, `${sel.id}.${a.key}`)} />
              ))}
            </PanelSection>
          )}
        </>
      )}
    </>
  );
}
