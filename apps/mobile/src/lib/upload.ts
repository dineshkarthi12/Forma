import { uploadFile, type UploadOptions, type UploadSource } from "@forma/api-client";
import * as FileSystem from "expo-file-system";
import type { ImagePickerAsset } from "expo-image-picker";
import { api } from "./api";

import { base64ToBytes } from "./upload-codec";

export { base64ToBytes };

/** Reads a picked file in byte ranges, so large videos never load fully into memory. */
export function pickerSource(asset: ImagePickerAsset): UploadSource {
  const name = asset.fileName ?? asset.uri.split("/").pop() ?? "media";
  return {
    name,
    size: asset.fileSize ?? 0,
    type: asset.mimeType ?? (asset.type === "video" ? "video/mp4" : "image/jpeg"),
    readPart: async (start, end) => {
      const b64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64, position: start, length: end - start });
      return base64ToBytes(b64).buffer as ArrayBuffer;
    },
  };
}

export async function uploadPicked(asset: ImagePickerAsset, opts: Omit<UploadOptions, "partSizeBytes">) {
  let src = pickerSource(asset);
  if (!src.size) {
    const info = await FileSystem.getInfoAsync(asset.uri);
    src = { ...src, size: info.exists ? info.size : 0 };
  }
  // 2 MB parts: small enough to retry cheaply on mobile networks.
  return uploadFile(api, src, { ...opts, partSizeBytes: 2 * 1024 * 1024, concurrency: 2 });
}
