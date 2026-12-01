import { AiProviderError } from "./types";

export async function checkResponse(provider: string, res: Response): Promise<Response> {
  if (res.ok) return res;
  let detail = "";
  try {
    detail = (await res.text()).slice(0, 500);
  } catch {
    /* ignore */
  }
  const retryable = res.status === 429 || res.status >= 500;
  throw new AiProviderError(`${provider} request failed (${res.status}): ${detail}`, provider, retryable, res.status);
}

export function blobOf(data: Uint8Array, mimeType: string): Blob {
  return new Blob([data as unknown as ArrayBuffer], { type: mimeType });
}

export function b64ToBytes(b64: string): Uint8Array {
  return Uint8Array.from(Buffer.from(b64, "base64"));
}
