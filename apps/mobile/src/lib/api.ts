import { FormaClient } from "@forma/api-client";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

const TOKEN_KEY = "forma.session";

/** API origin: EXPO_PUBLIC_API_URL, else app.json extra.apiUrl (Android emulator → host is 10.0.2.2). */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ?? "http://localhost:4000";

let token: string | null = null;
let onSignedOut: (() => void) | null = null;

export async function loadToken() {
  token = await SecureStore.getItemAsync(TOKEN_KEY);
  return token;
}
export async function setToken(t: string | null) {
  token = t;
  if (t) await SecureStore.setItemAsync(TOKEN_KEY, t, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}
export function setSignedOutHandler(fn: () => void) {
  onSignedOut = fn;
}

/** Bearer-token client; the token lives in the iOS Keychain / Android Keystore via SecureStore. */
export const api = new FormaClient({
  baseUrl: API_URL,
  client: "mobile",
  getToken: () => token,
  onUnauthenticated: () => onSignedOut?.(),
});
