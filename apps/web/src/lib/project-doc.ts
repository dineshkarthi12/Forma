"use client";
import { ApiClientError } from "@forma/api-client";
import { mergeDocuments, parseDocument, type ProjectDocument } from "@forma/project-core";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";

export type SaveState = "loading" | "saved" | "dirty" | "saving" | "error";

/**
 * Loads a project's head document and autosaves changes (debounced).
 * Conflicts (409) are resolved by a three-way merge against the server head;
 * clashing parts keep the local edit and are reported via `conflicts`.
 */
export function useProjectDocument(projectId: string, delayMs = 1200) {
  const [doc, setDoc] = useState<ProjectDocument | null>(null);
  const [state, setState] = useState<SaveState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const base = useRef<{ number: number; doc: ProjectDocument } | null>(null);
  const pending = useRef<ProjectDocument | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    let alive = true;
    api.version(projectId, "head").then((v) => {
      if (!alive) return;
      const d = parseDocument(v.document);
      base.current = { number: v.number, doc: d };
      setDoc(d);
      setState("saved");
    }, (e) => { setError(errorMessage(e)); setState("error"); });
    return () => { alive = false; };
  }, [projectId]);

  const flush = useCallback(async () => {
    if (saving.current || !pending.current || !base.current) return;
    saving.current = true;
    setState("saving");
    let ours = pending.current;
    pending.current = null;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const v = await api.saveVersion(projectId, { baseVersion: base.current.number, document: ours as unknown as Record<string, unknown>, client: "web" });
          base.current = { number: v.number, doc: ours };
          break;
        } catch (e) {
          if (!(e instanceof ApiClientError) || e.code !== "VERSION_CONFLICT") throw e;
          const head = (e.details as { head: { number: number; document: unknown } }).head;
          const theirs = parseDocument(head.document);
          const merged = mergeDocuments(base.current.doc, ours, theirs);
          if (merged.conflicts.length) setConflicts(merged.conflicts);
          base.current = { number: head.number, doc: theirs };
          ours = merged.merged;
          setDoc(ours);
        }
      }
      setState(pending.current ? "dirty" : "saved");
      setError(null);
    } catch (e) {
      pending.current ??= ours;
      setError(errorMessage(e));
      setState("error");
    } finally {
      saving.current = false;
      if (pending.current) timer.current = setTimeout(() => void flush(), delayMs);
    }
  }, [projectId, delayMs]);

  const update = useCallback((next: ProjectDocument) => {
    setDoc(next);
    pending.current = next;
    setState("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), delayMs);
  }, [flush, delayMs]);

  // Leaving the page with a pending edit: warn, and send the save with
  // keepalive so it completes even if the page is torn down (reload, tab close).
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => { if (pending.current) e.preventDefault(); };
    const onPageHide = () => {
      if (!pending.current || !base.current || saving.current) return;
      const doc = pending.current;
      pending.current = null;
      void api.saveVersion(projectId, { baseVersion: base.current.number, document: doc as unknown as Record<string, unknown>, client: "web" }, { keepalive: true }).catch(() => undefined);
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("pagehide", onPageHide);
      void flush();
    };
  }, [flush, projectId]);

  return { doc, update, state, error, conflicts, saveNow: flush, version: base.current?.number ?? 0 };
}
