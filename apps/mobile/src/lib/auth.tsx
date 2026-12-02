import type { UserDto, WorkspaceDto } from "@forma/shared";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, loadToken, setSignedOutHandler, setToken } from "./api";
import { realtime } from "./realtime";

interface AuthState {
  ready: boolean;
  user: UserDto | null;
  workspace: WorkspaceDto | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<UserDto | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceDto | null>(null);
  const refresh = useCallback(async () => {
    const me = await api.me();
    setUser(me.user);
    setWorkspace(me.workspaces[0] ?? null);
  }, []);
  const clear = useCallback(async () => {
    await setToken(null);
    setUser(null);
    setWorkspace(null);
  }, []);
  useEffect(() => {
    setSignedOutHandler(() => void clear());
    (async () => {
      try {
        if (await loadToken()) await refresh();
      } catch {
        /* offline or expired: stay signed out; cached data is shown where available */
      } finally {
        setReady(true);
      }
    })();
  }, [refresh, clear]);
  // Live updates while signed in (reconnects automatically when the network returns).
  useEffect(() => {
    if (!user || !workspace) return;
    realtime.start();
    realtime.subscribe(workspace.id);
    return () => realtime.stop();
  }, [user, workspace]);
  const value: AuthState = {
    ready, user, workspace, refresh,
    signIn: async (email, password) => {
      const s = await api.signIn(email, password);
      await setToken(s.token ?? null);
      await refresh();
    },
    signUp: async (name, email, password) => {
      const s = await api.signUp({ name, email, password });
      await setToken(s.token ?? null);
      await refresh();
    },
    signOut: async () => {
      await api.signOut().catch(() => undefined);
      await clear();
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
