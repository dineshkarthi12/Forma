import { describe, expect, it } from "vitest";
import { base64ToBytes } from "./upload-codec";

describe("base64ToBytes", () => {
  it("decodes every padding variant like Buffer", () => {
    for (const len of [0, 1, 2, 3, 4, 5, 255, 1000]) {
      const bytes = Uint8Array.from({ length: len }, (_, i) => (i * 37 + 11) & 255);
      const b64 = Buffer.from(bytes).toString("base64");
      expect(Array.from(base64ToBytes(b64))).toEqual(Array.from(bytes));
    }
  });
});
