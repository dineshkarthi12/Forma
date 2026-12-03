import { formatTimecode } from "@forma/shared";
import { Button, IconButton, Select, Slider, Switch, Tabs, cn } from "@forma/ui";
import {
  addCue, createCaptionTrack, cuesAt, EditError, formatSrt, formatVtt, parseSubtitles, removeCue, setCaptions, updateCue,
  type CaptionTrack, type Timeline,
} from "@forma/video-engine";
import { Download, Plus, Trash2, Upload, X } from "lucide-react";
import { useEffect, useRef } from "react";

const LANGUAGES: Array<[string, string]> = [
  ["en", "English"], ["ta", "Tamil"], ["hi", "Hindi"], ["te", "Telugu"], ["ml", "Malayalam"], ["kn", "Kannada"],
  ["bn", "Bengali"], ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["ar", "Arabic"], ["ja", "Japanese"],
];

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Captions editor: cue list with timing from the playhead, SRT/WebVTT import
 * and export, and burn-in style. Captions show in the preview and, when
 * "Burn into exports" is on, are rendered into the video by FFmpeg.
 */
export function CaptionsPanel({ timeline, frame, selectedCue, onSelectCue, onSeek, apply, onError, onClose }: {
  timeline: Timeline;
  frame: number;
  selectedCue: string | null;
  onSelectCue: (id: string | null) => void;
  onSeek: (frame: number) => void;
  apply: (label: string, fn: (t: Timeline) => Timeline, key?: string) => void;
  onError: (message: string) => void;
  onClose?: () => void;
}) {
  const fps = timeline.fps;
  const track: CaptionTrack = timeline.captions ?? createCaptionTrack();
  const active = new Set(cuesAt(track, frame).map((c) => c.id));
  const file = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const style = (label: string, patch: Partial<CaptionTrack>) => apply(label, (t) => setCaptions(t, { ...(t.captions ?? createCaptionTrack()), ...patch }));
  const tc = (f: number) => formatTimecode(f / fps, fps);

  useEffect(() => {
    if (selectedCue) list.current?.querySelector(`[data-cue="${selectedCue}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selectedCue]);
  // Focus a newly added cue once React has rendered it.
  const focusCue = useRef<string | null>(null);
  useEffect(() => {
    const id = focusCue.current;
    if (!id) return;
    const el = document.getElementById(`cue-text-${id}`) as HTMLTextAreaElement | null;
    if (el) { el.focus(); focusCue.current = null; }
  }, [track.cues]);

  const add = () => {
    let id = "";
    apply("Add caption", (t) => { const r = addCue(t, frame); id = r.cue.id; return r.timeline; });
    onSelectCue(id || null);
    focusCue.current = id || null;
  };
  const importFile = async (f: File) => {
    try {
      const cues = parseSubtitles(await f.text(), fps);
      apply(`Import ${f.name}`, (t) => setCaptions(t, { ...(t.captions ?? createCaptionTrack()), cues }));
    } catch (e) {
      onError(e instanceof EditError ? e.message : "Couldn't read that subtitle file");
    }
  };
  const base = (timeline.name || "captions").replace(/[^\w\- ]+/g, "").trim() || "captions";

  return (
    <section className="flex max-h-[300px] min-h-0 flex-col border-t border-border bg-surface" aria-label="Captions">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-2 py-1.5">
        <Button size="xs" icon={<Plus size={12} />} onClick={add}>Caption at playhead</Button>
        <Button size="xs" variant="ghost" icon={<Upload size={12} />} onClick={() => file.current?.click()}>Import .srt / .vtt</Button>
        <input ref={file} type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" className="hidden" aria-label="Subtitle file"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ""; }} />
        <Button size="xs" variant="ghost" aria-label="Download .srt" icon={<Download size={12} />} disabled={!track.cues.length} onClick={() => download(`${base}.srt`, formatSrt(track, fps), "application/x-subrip")}>.srt</Button>
        <Button size="xs" variant="ghost" aria-label="Download .vtt" icon={<Download size={12} />} disabled={!track.cues.length} onClick={() => download(`${base}.vtt`, formatVtt(track, fps), "text/vtt")}>.vtt</Button>
        <div className="flex-1" />
        <Select aria-label="Caption language" className="w-32" value={track.language} onChange={(e) => style("Caption language", { language: e.target.value })}>
          {LANGUAGES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </Select>
        <Tabs label="Caption position" size="sm" value={track.style.position} onChange={(position) => style("Caption position", { style: { ...track.style, position } })}
          items={[{ id: "bottom", label: "Bottom" }, { id: "top", label: "Top" }]} />
        <label className="flex items-center gap-1 text-caption text-text-secondary">Box
          <Switch label="Caption box" checked={track.style.box} onChange={(box) => style("Caption box", { style: { ...track.style, box } })} />
        </label>
        <label className="flex items-center gap-1 text-caption text-text-secondary">Burn into exports
          <Switch label="Burn captions into exports" checked={track.burnIn} onChange={(burnIn) => style("Burn-in", { burnIn })} />
        </label>
        <div className="w-36">
          <Slider label="Caption size" min={2} max={12} step={0.5} value={+(track.style.size * 100).toFixed(1)} format={(v) => `${v}%`}
            onChange={() => undefined} onCommit={(v) => style("Caption size", { style: { ...track.style, size: v / 100 } })} />
        </div>
        {onClose && <IconButton size="xs" label="Close captions" onClick={onClose}><X size={13} /></IconButton>}
      </div>
      {track.cues.length === 0 ? (
        <p className="p-3 text-body-sm text-text-secondary">No captions yet. Add one at the playhead or import an .srt / .vtt file. Captions are shown in the preview and exported as subtitle files; turn on “Burn into exports” to render them into the video.</p>
      ) : (
        <ul ref={list} className="min-h-0 flex-1 overflow-y-auto" aria-label="Caption cues">
          {track.cues.map((c, i) => (
            <li key={c.id} data-cue={c.id} className={cn("flex items-start gap-2 border-b border-border px-2 py-1.5", c.id === selectedCue ? "bg-accent-soft" : active.has(c.id) && "bg-surface2")}>
              <span className="w-6 pt-1.5 text-right font-mono text-caption text-text-muted">{i + 1}</span>
              <div className="flex shrink-0 flex-col gap-0.5 pt-0.5">
                <button type="button" className="rounded-sm px-1 text-left font-mono text-caption text-text hover:bg-surface2 focus-visible:outline-none focus-visible:shadow-focus"
                  aria-label={`Go to caption ${i + 1} start ${tc(c.start)}`} onClick={() => { onSelectCue(c.id); onSeek(c.start); }}>{tc(c.start)}</button>
                <span className="px-1 font-mono text-caption text-text-muted">{tc(c.end)}</span>
              </div>
              <textarea id={`cue-text-${c.id}`} aria-label={`Caption ${i + 1} text`} rows={Math.min(3, c.text.split("\n").length || 1)} value={c.text} maxLength={500}
                onFocus={() => onSelectCue(c.id)}
                onChange={(e) => apply("Edit caption", (t) => updateCue(t, c.id, { text: e.target.value }), `cue.${c.id}`)}
                className="min-w-0 flex-1 resize-none rounded-md border border-border bg-surface px-2 py-1 text-body-sm text-text focus-visible:outline-none focus-visible:shadow-focus" />
              <div className="flex shrink-0 items-center gap-0.5 pt-0.5">
                <Button size="xs" variant="ghost" aria-label={`Set caption ${i + 1} start to playhead`} disabled={frame >= c.end}
                  onClick={() => apply("Caption start", (t) => updateCue(t, c.id, { start: frame }))}>In</Button>
                <Button size="xs" variant="ghost" aria-label={`Set caption ${i + 1} end to playhead`} disabled={frame <= c.start}
                  onClick={() => apply("Caption end", (t) => updateCue(t, c.id, { end: frame }))}>Out</Button>
                <IconButton size="xs" label={`Delete caption ${i + 1}`} onClick={() => { apply("Delete caption", (t) => removeCue(t, c.id)); if (selectedCue === c.id) onSelectCue(null); }}><Trash2 size={12} /></IconButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
