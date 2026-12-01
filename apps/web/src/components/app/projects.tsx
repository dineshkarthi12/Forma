"use client";
import type { ProjectDto } from "@forma/shared";
import { Badge, Button, Dialog, Field, Input, Select, type Tone } from "@forma/ui";
import { Aperture, Clapperboard, Layers, Palette, Shapes } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";

export const STATUS_TONE: Record<string, Tone> = { IN_PROGRESS: "info", IN_REVIEW: "warning", APPROVED: "success", ON_HOLD: "neutral", COMPLETED: "brand", ARCHIVED: "neutral" };
const KIND_ICON = { PHOTO: Aperture, VIDEO: Clapperboard, COLOR: Palette, MOTION: Layers, MIXED: Shapes } as const;
export const statusLabel = (s: string) => s.replace("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export function ProjectCard({ p }: { p: ProjectDto }) {
  const Icon = KIND_ICON[p.kind];
  return (
    <Link href={`/app/projects/${p.id}`} className="group overflow-hidden rounded-lg border border-border bg-surface transition-shadow hover:shadow-md">
      <div className="flex aspect-[16/9] items-center justify-center bg-surface2">
        {p.coverUrl ? <img src={p.coverUrl} alt="" className="h-full w-full object-cover" /> : <Icon size={28} className="text-text-muted" />}
      </div>
      <div className="p-3">
        <p className="truncate text-body font-semibold text-text">{p.name}</p>
        <div className="mt-1 flex items-center justify-between">
          <span className="text-caption text-text-secondary">{p.kind.toLowerCase()} · v{p.headVersion}</span>
          <Badge tone={STATUS_TONE[p.status]}>{statusLabel(p.status)}</Badge>
        </div>
      </div>
    </Link>
  );
}

export function NewProjectDialog({ open, onClose, workspaceId, onCreated }: { open: boolean; onClose: () => void; workspaceId: string; onCreated: (p: ProjectDto) => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ProjectDto["kind"]>("PHOTO");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const create = async () => {
    setBusy(true);
    setErr(null);
    try {
      onCreated(await api.createProject(workspaceId, { name, kind }));
      setName("");
      onClose();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title="New project"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={create}>Create project</Button></>}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void create(); }}>
        <Field label="Project name" error={err}>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} placeholder="The Ridge — Final Cut" autoFocus />}</Field>
        <Field label="Type">{(p) => (
          <Select {...p} value={kind} onChange={(e) => setKind(e.target.value as ProjectDto["kind"])}>
            <option value="PHOTO">Photo</option><option value="VIDEO">Video</option><option value="MIXED">Photo & video</option><option value="COLOR">Color</option><option value="MOTION">Motion</option>
          </Select>
        )}</Field>
      </form>
    </Dialog>
  );
}
