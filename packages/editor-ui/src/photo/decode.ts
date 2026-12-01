import type { RgbaImage } from "@forma/image-engine";

/** Decodes an image file/URL to RGBA, applying EXIF orientation. Browser-only. */
export async function decodeImage(input: Blob | string, maxPixels = 120_000_000): Promise<RgbaImage> {
  const blob = typeof input === "string" ? await (await fetch(input)).blob() : input;
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
  if (bmp.width * bmp.height > maxPixels) throw new Error(`Image is too large to edit in the browser (${Math.round((bmp.width * bmp.height) / 1e6)} MP). Use FORMA Desktop.`);
  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement("canvas"), { width: bmp.width, height: bmp.height });
  const ctx = (canvas as HTMLCanvasElement).getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const id = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: id.width, height: id.height, data: id.data };
}

/** Encodes RGBA to an image Blob via canvas. */
export async function encodeImage(img: RgbaImage, type: "image/jpeg" | "image/png" | "image/webp", quality = 0.92): Promise<Blob> {
  const canvas = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
  canvas.getContext("2d")!.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Encoding failed"))), type, quality));
}
