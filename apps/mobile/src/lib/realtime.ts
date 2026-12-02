import { RealtimeClient } from "@forma/api-client";
import type { RealtimeEvent } from "@forma/shared";
import { useEffect, useRef } from "react";
import { api } from "./api";

/** One socket for the app; React Native provides a global WebSocket. */
export const realtime = new RealtimeClient(api);

export function useRealtimeEvent<T extends RealtimeEvent["type"]>(type: T, fn: (e: Extract<RealtimeEvent, { type: T }>) => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => realtime.on(type, (e) => ref.current(e as Extract<RealtimeEvent, { type: T }>)), [type]);
}
