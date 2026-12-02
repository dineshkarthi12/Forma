"use client";
import { RealtimeClient, type RealtimeStatus } from "@forma/api-client";
import type { RealtimeEvent } from "@forma/shared";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";

/** One socket per tab, shared by every component. */
export const realtime = new RealtimeClient(api);

export function useRealtimeStatus(): RealtimeStatus {
  const [s, setS] = useState<RealtimeStatus>(realtime.status);
  useEffect(() => realtime.onStatus(setS), []);
  return s;
}

/** Calls `fn` for matching events; the latest `fn` is always used. */
export function useRealtimeEvent<T extends RealtimeEvent["type"]>(type: T, fn: (e: Extract<RealtimeEvent, { type: T }>) => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => realtime.on(type, (e) => ref.current(e as Extract<RealtimeEvent, { type: T }>)), [type]);
}
