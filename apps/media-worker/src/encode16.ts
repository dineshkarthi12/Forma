import type { RgbaImage16 } from "@forma/image-engine";
import { deflateSync } from "node:zlib";

/**
 * Exact 16-bit encoders (sharp's raw 16-bit input is not reliable here).
 * Both write RGB (alpha dropped), sRGB-encoded samples.
 */

const CRC = Array.from({ length: 256 }, (_, k) => {
  let c = k;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** 16-bit RGB PNG with an sRGB chunk (rows use the Up filter for better compression). */
export function encodePng16(img: RgbaImage16): Buffer {
  const { width: w, height: h, data } = img;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 16; // bit depth
  ihdr[9] = 2; // RGB
  const stride = w * 6;
  const raw = Buffer.alloc((stride + 1) * h);
  const row = Buffer.alloc(stride);
  const prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) row.writeUInt16BE(data[(y * w + x) * 4 + c]!, (x * 3 + c) * 2);
    const o = y * (stride + 1);
    raw[o] = 2; // Up filter
    for (let i = 0; i < stride; i++) raw[o + 1 + i] = (row[i]! - prev[i]!) & 0xff;
    row.copy(prev);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("sRGB", Buffer.from([0])), // perceptual intent
    chunk("IDAT", deflateSync(raw, { level: 6 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Baseline uncompressed 16-bit RGB TIFF (little-endian). */
export function encodeTiff16(img: RgbaImage16): Buffer {
  const { width: w, height: h, data } = img;
  const pixelBytes = w * h * 6;
  const entries: Array<[number, number, number, number]> = [
    // tag, type (3=SHORT,4=LONG), count, value/offset
    [256, 4, 1, w],
    [257, 4, 1, h],
    [258, 3, 3, 0], // BitsPerSample → offset patched below
    [259, 3, 1, 1], // no compression
    [262, 3, 1, 2], // RGB
    [273, 4, 1, 0], // StripOffsets → patched
    [277, 3, 1, 3], // SamplesPerPixel
    [278, 4, 1, h], // RowsPerStrip
    [279, 4, 1, pixelBytes], // StripByteCounts
    [284, 3, 1, 1], // chunky
  ];
  const ifdOffset = 8;
  const ifdSize = 2 + entries.length * 12 + 4;
  const bpsOffset = ifdOffset + ifdSize;
  const dataOffset = bpsOffset + 6;
  entries[2]![3] = bpsOffset;
  entries[5]![3] = dataOffset;
  const buf = Buffer.alloc(dataOffset + pixelBytes);
  buf.write("II", 0, "ascii");
  buf.writeUInt16LE(42, 2);
  buf.writeUInt32LE(ifdOffset, 4);
  buf.writeUInt16LE(entries.length, ifdOffset);
  entries.forEach(([tag, type, count, value], i) => {
    const o = ifdOffset + 2 + i * 12;
    buf.writeUInt16LE(tag, o);
    buf.writeUInt16LE(type, o + 2);
    buf.writeUInt32LE(count, o + 4);
    if (type === 3 && count === 1) buf.writeUInt16LE(value, o + 8);
    else buf.writeUInt32LE(value, o + 8);
  });
  buf.writeUInt32LE(0, ifdOffset + 2 + entries.length * 12); // no next IFD
  for (let i = 0; i < 3; i++) buf.writeUInt16LE(16, bpsOffset + i * 2);
  let o = dataOffset;
  for (let p = 0; p < w * h; p++)
    for (let c = 0; c < 3; c++, o += 2) buf.writeUInt16LE(data[p * 4 + c]!, o);
  return buf;
}
