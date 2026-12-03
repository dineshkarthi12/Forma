import { describe, expect, it } from "vitest";
import {
  addCue, captionsToAss, createCaptionTrack, createTimeline, cuesAt, formatSrt, formatVtt, normalizeCaptions, parseSubtitles, removeCue, setCaptions, updateCue,
} from "./index";

const SRT = "﻿1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i> there\r\n\r\n2\r\n00:00:03,040 --> 00:00:04,000\r\nSecond {\\an8}line\r\nwrapped\r\n";

describe("captions", () => {
  it("parses SRT (BOM, CRLF, tags) into frames and formats it back", () => {
    const cues = parseSubtitles(SRT, 25);
    expect(cues.map((c) => [c.start, c.end, c.text])).toEqual([[25, 63, "Hello there"], [76, 100, "Second line\nwrapped"]]);
    const tl = setCaptions(createTimeline({ fps: 25 }), { ...createCaptionTrack(), cues });
    const srt = formatSrt(tl.captions!, 25);
    expect(srt).toBe("1\n00:00:01,000 --> 00:00:02,520\nHello there\n\n2\n00:00:03,040 --> 00:00:04,000\nSecond line\nwrapped\n");
    expect(parseSubtitles(srt, 25).map((c) => [c.start, c.end])).toEqual([[25, 63], [76, 100]]); // round-trips to the frame
  });

  it("parses and writes WebVTT", () => {
    const vtt = "WEBVTT\n\nNOTE comment\n\nintro\n00:01.000 --> 00:02.000 align:center\nShort stamps\n";
    const cues = parseSubtitles(vtt, 30);
    expect(cues.map((c) => [c.start, c.end, c.text])).toEqual([[30, 60, "Short stamps"]]);
    const out = formatVtt({ ...createCaptionTrack("ta"), cues }, 30);
    expect(out).toBe("WEBVTT\nLanguage: ta\n\n00:00:01.000 --> 00:00:02.000\nShort stamps\n");
    expect(() => parseSubtitles("not subtitles", 25)).toThrow(/No captions/);
  });

  it("adds, edits and removes cues; a new cue stops at the next one", () => {
    let tl = createTimeline({ fps: 25 });
    const a = addCue(tl, 100, "later");
    tl = a.timeline;
    const b = addCue(tl, 80, "earlier");
    tl = b.timeline;
    expect(tl.captions!.cues.map((c) => [c.start, c.end, c.text])).toEqual([[80, 100, "earlier"], [100, 150, "later"]]);
    tl = updateCue(tl, a.cue.id, { start: 10, end: 5 }); // invalid end is clamped
    expect(tl.captions!.cues[0]).toMatchObject({ id: a.cue.id, start: 10, end: 11 });
    expect(cuesAt(tl.captions, 85).map((c) => c.text)).toEqual(["earlier"]);
    expect(cuesAt(tl.captions, 100)).toEqual([]); // end-exclusive
    tl = removeCue(tl, b.cue.id);
    expect(tl.captions!.cues).toHaveLength(1);
    expect(() => updateCue(tl, "nope", { text: "x" })).toThrow(/not found/);
  });

  it("writes an ASS script timed from the render in-point, escaped and styled", () => {
    let tl = createTimeline({ fps: 25, width: 1280, height: 720 });
    tl = setCaptions(tl, { ...createCaptionTrack(), cues: parseSubtitles("1\n00:00:02,000 --> 00:00:04,000\nA {b} \\ c\nnext\n", 25) });
    const ass = captionsToAss(tl, 25, 200)!;
    expect(ass).toContain("PlayResX: 1280");
    expect(ass).toContain("Style: Default,Inter,36,"); // 5% of 720
    expect(ass).toContain("Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,A b \\\\ c\\Nnext");
    expect(captionsToAss(tl, 200, 300)).toBeNull(); // no cue in range
    expect(captionsToAss({ ...tl, captions: { ...tl.captions!, burnIn: false } }, 0, 200)).toBeNull();
  });

  it("validates untrusted caption data", () => {
    const n = normalizeCaptions({ cues: [{ id: "a", start: 50, end: 40, text: "x".repeat(900) }, { start: "?" }, null], style: { size: 9, position: "side", color: "red" }, language: "<script>" })!;
    expect(n.cues).toEqual([{ id: "a", start: 50, end: 51, text: "x".repeat(500) }]);
    expect(n.style).toEqual({ size: 0.2, position: "bottom", color: "#FFFFFF", box: true });
    expect(n.language).toBe("en");
    expect(normalizeCaptions(null)).toBeNull();
  });
});
