import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { crc32, createZip } from "./zip";

describe("createZip", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
  it("writes a valid archive (checked by Python's zipfile), with UTF-8 and de-duplicated names", () => {
    const a = new Uint8Array(1000).map((_, i) => i % 251), b = new TextEncoder().encode("வணக்கம்");
    const zip = createZip([{ name: "ridge-edit.jpg", data: a }, { name: "ridge-edit.jpg", data: b }, { name: "../தமிழ்.txt", data: b }]);
    const file = join(mkdtempSync(join(tmpdir(), "zip-")), "t.zip");
    writeFileSync(file, zip);
    const out = execFileSync("python3", ["-I", "-c", "import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps([[i.filename,i.file_size,len(z.read(i))] for i in z.infolist()]))", file], { encoding: "utf8" });
    expect(JSON.parse(out)).toEqual([["ridge-edit.jpg", 1000, 1000], ["ridge-edit (2).jpg", b.length, b.length], ["தமிழ்.txt", b.length, b.length]]);
  });
});
