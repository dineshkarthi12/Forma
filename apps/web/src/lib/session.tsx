"use client";
import type { UserDto, WorkspaceDto } from "@forma/shared";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "./api";
import { realtime } from "./realtime";

interface Session {
  user: UserDto;
  workspaces: WorkspaceDto[];
  workspace: WorkspaceDto;
  setWorkspace: (id: string) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<Session | null>(null);
const KEY = "forma.workspace";

export function SessionProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const [state, setState] = useState<{ user: UserDto; workspaces: WorkspaceDto[] } | null>(null);
  const [wid, setWid] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    const me = await api.me();
    setState(me);
    setWid((cur) => {
      let saved: string | null = cur;
      try { saved ??= localStorage.getItem(KEY); } catch { /* storage unavailable */ }
      return me.workspaces.some((w) => w.id === saved) ? saved : me.workspaces[0]?.id ?? null;
    });
  }, []);
  useEffect(() => {
    refresh().catch(() => undefined); // 401 redirects via the api client
  }, [refresh]);
  const workspace = state?.workspaces.find((w) => w.id === wid);
  // Realtime: one socket per signed-in tab, subscribed to the current workspace.
  const signedIn = !!state;
  useEffect(() => {
    if (!signedIn) return;
    realtime.start();
    return () => realtime.stop();
  }, [signedIn]);
  useEffect(() => {
    if (!wid) return;
    realtime.subscribe(wid);
    return () => realtime.unsubscribe(wid);
  }, [wid]);
  if (!state || !workspace) return <>{fallback}</>;
  return (
    <Ctx.Provider value={{
      ...state, workspace, refresh,
      setWorkspace: (id) => { setWid(id); try { localStorage.setItem(KEY, id); } catch { /* ignore */ } },
      signOut: async () => { await api.signOut().catch(() => undefined); window.location.href = "/signin"; },
    }}>
      {children}
    </Ctx.Provider>
  );
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}
