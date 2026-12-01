import { emptyDocument } from "@forma/project-core";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parsePayload } from "../../src/main/ipc-schema";
import { MediaRegistry, RecoveryStore, loadProject, saveProject } from "../../src/main/project-store";

const dir = () => mkdtempSync(join(tmpdir(), "forma-desktop-"));

describe("project files", () => {
  it("round-trips .forma files and rejects foreign JSON", async () => {
    const d = dir();
    const path = join(d, "cut.forma");
    await saveProject(path, "Cut", emptyDocument("VIDEO"));
    const loaded = await loadProject(path);
    expect(loaded.name).toBe("Cut");
    expect(loaded.document.timeline?.tracks).toHaveLength(4);
    writeFileSync(join(d, "x.forma"), JSON.stringify({ hello: 1 }));
    await expect(loadProject(join(d, "x.forma"))).rejects.toThrow(/not a FORMA project/);
  });
  it("never writes invalid documents", async () => {
    await expect(saveProject(join(dir(), "bad.forma"), "Bad", { schema: 9 })).rejects.toThrow();
  });
});

describe("crash recovery", () => {
  it("offers snapshots from other (crashed) sessions only, and clears its own on clean exit", async () => {
    const d = dir();
    const crashed = new RecoveryStore(d, "session-a");
    await crashed.write("Lost work", emptyDocument("PHOTO"));
    const now = new RecoveryStore(d, "session-b");
    await now.write("Current", emptyDocument("PHOTO"));
    const list = await now.list();
    expect(list.map((r) => r.name)).toEqual(["Lost work"]);
    expect((await now.restore("session-a")).name).toBe("Lost work");
    await now.clearOwn();
    expect((await crashed.list()).length).toBe(0); // session-b's snapshot is gone
    await now.discard("session-a");
    expect(await now.list()).toEqual([]);
  });
  it("skips corrupt snapshots", async () => {
    const d = dir();
    writeFileSync(join(d, "broken.json"), "{not json");
    expect(await new RecoveryStore(d, "s").list()).toEqual([]);
  });
});

describe("IPC boundary", () => {
  it("validates payloads and rejects unknown shapes", () => {
    expect(parsePayload("render:start", { timeline: {}, preset: "h264-720p" }).preset).toBe("h264-720p");
    expect(() => parsePayload("render:start", { timeline: {}, preset: "rm -rf" })).toThrow(/Invalid/);
    expect(() => parsePayload("recovery:restore", { id: "../../etc/passwd" })).toThrow();
    expect(() => parsePayload("media:read", { id: "" })).toThrow();
    expect(() => parsePayload("nope" as never, {})).toThrow(/Unknown/);
  });
  it("only exposes registered media ids", () => {
    const r = new MediaRegistry();
    const a = r.add("/Users/me/a.jpg", "image", 10);
    expect(r.get(a.id)?.path).toBe("/Users/me/a.jpg");
    expect(r.add("/Users/me/a.jpg", "image", 10).id).toBe(a.id);
    expect(r.get("m999")).toBeUndefined();
  });
});
