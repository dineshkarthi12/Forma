import { createHmac, timingSafeEqual } from "node:crypto";

/** HMAC-SHA256 signature for `key` + expiry (+ optional download name). */
export function signKey(secret: string, key: string, expiresAt: number, downloadName = ""): string {
  return createHmac("sha256", secret).update(`${key}\n${expiresAt}\n${downloadName}`).digest("base64url");
}

export function verifySignedKey(secret: string, key: string, expiresAt: number, signature: string, downloadName = "", now = Date.now()): boolean {
  if (!Number.isFinite(expiresAt) || expiresAt * 1000 < now) return false;
  const expected = Buffer.from(signKey(secret, key, expiresAt, downloadName));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
