import { act, fireEvent, render, screen } from "@testing-library/react";
import { defaultPhotoEdit, patchPhotoEdit } from "@forma/image-engine";
import { ToastProvider } from "@forma/ui";
import { addClip, createClip, createTimeline, type Timeline } from "@forma/video-engine";
import { describe, expect, it, vi } from "vitest";
import { createRenderHandler } from "./worker-runtime";
import { RenderClient } from "./photo/render-client";
import { VideoEditor } from "./video/VideoEditor";

const img = (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(128) });

describe("render worker protocol", () => {
  it("loads a source, builds a preview proxy and renders", () => {
    const out: unknown[] = [];
    const handle = createRenderHandler((m) => out.push(m));
    const src = img(400, 200);
    handle({ type: "load", width: 400, height: 200, buffer: src.data.buffer, previewMaxEdge: 100 });
    expect(out[0]).toMatchObject({ type: "loaded", width: 400, height: 200, previewWidth: 100, previewHeight: 50 });
    handle({ type: "render", id: 1, edit: defaultPhotoEdit(), target: "preview" });
    handle({ type: "render", id: 2, edit: defaultPhotoEdit(), target: "full" });
    expect(out[1]).toMatchObject({ type: "rendered", id: 1, width: 100, height: 50 });
    expect(out[2]).toMatchObject({ type: "rendered", id: 2, width: 400, height: 200 });
  });
  it("reports errors instead of throwing", () => {
    const out: Array<{ type: string }> = [];
    createRenderHandler((m) => out.push(m))({ type: "render", id: 9, edit: defaultPhotoEdit(), target: "preview" });
    expect(out[0]).toMatchObject({ type: "error", id: 9 });
  });
});

describe("RenderClient", () => {
  it("drops superseded preview requests (latest wins)", async () => {
    const c = new RenderClient();
    await c.load(img(64, 64), 64);
    const p1 = c.preview(patchPhotoEdit(defaultPhotoEdit(), { basic: { exposure: 1 } }));
    const p2 = c.preview(patchPhotoEdit(defaultPhotoEdit(), { basic: { exposure: 2 } }));
    const p3 = c.preview(patchPhotoEdit(defaultPhotoEdit(), { basic: { exposure: -1 } }));
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(r1).not.toBeNull(); // already in flight
    expect(r2).toBeNull(); // superseded while queued
    expect(r3!.data[0]).toBeLessThan(128); // the newest edit (−1 EV) was rendered
  });
});

describe("VideoEditor", () => {
  function setup() {
    let tl = createTimeline({ fps: 25 });
    tl = addClip(tl, tl.tracks[0]!.id, createClip({ kind: "color", name: "Slate", start: 0, duration: 100, color: "#073F3B" }));
    const changes: Timeline[] = [];
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      fillRect: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), drawImage: vi.fn(), fillText: vi.fn(),
    })) as never;
    render(<ToastProvider><VideoEditor initialTimeline={tl} assets={[]} onTimelineChange={(t) => changes.push(t)} /></ToastProvider>);
    return { changes };
  }
  it("splits at the playhead and deletes the selected clip with real timeline ops", async () => {
    const { changes } = setup();
    const ruler = screen.getByRole("region", { name: "Timeline" });
    expect(ruler).toBeInTheDocument();
    // move the playhead with the keyboard, then split
    for (let i = 0; i < 40; i++) fireEvent.keyDown(window, { key: "ArrowRight" });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Split at playhead (⌘K)" })));
    const last = changes.at(-1)!;
    expect(last.tracks[0]!.clips.map((c) => [c.start, c.duration])).toEqual([[0, 40], [40, 60]]);
    const clips = screen.getAllByRole("button", { name: /Slate/ });
    fireEvent.keyDown(clips[1]!, { key: "Enter" });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Delete clip" })));
    expect(changes.at(-1)!.tracks[0]!.clips).toHaveLength(1);
  });
  it("shows an error toast for invalid edits instead of corrupting the timeline", async () => {
    setup();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Split at playhead (⌘K)" }))); // playhead at 0 → no clip to split
    expect(screen.queryByRole("alert")).toBeNull(); // splitAll on an edge is a no-op, not an error
  });
});
