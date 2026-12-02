"use client";
import { VideoEditor, type PlayableAsset } from "@forma/editor-ui";
import type { ProjectDocument } from "@forma/project-core";
import { Button, Dialog, ErrorState, Field, Select, Spinner, useToast } from "@forma/ui";
import { createTimeline, EXPORT_PRESETS, type ExportPresetId, type Timeline } from "@forma/video-engine";
import { Upload } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { UploadDropzone } from "@/components/app/media";
import { SaveIndicator } from "@/components/app/SaveIndicator";
import { api, errorMessage } from "@/lib/api";
import { useAsync } from "@/lib/hooks";
import { useProjectDocument } from "@/lib/project-doc";

export default function VideoPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const project = useProjectDocument(id);
  const meta = useAsync(() => api.project(id), [id]);
  const media = useAsync(() => (meta.data ? api.media(meta.data.workspaceId, { projectId: id, limit: 100 }) : Promise.resolve(null)), [meta.data?.workspaceId, id]);
  const [exporting, setExporting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [preset, setPreset] = useState<ExportPresetId>("h264-1080p");
  const assets: PlayableAsset[] = useMemo(() => (media.data?.items ?? [])
    .filter((a) => a.status === "READY" && (a.kind === "VIDEO" || a.kind === "AUDIO" || a.kind === "IMAGE"))
    .map((a) => ({
      id: a.id, name: a.name, kind: a.kind as PlayableAsset["kind"], durationSec: a.metadata.durationSec,
      hasAudio: !!(a.metadata as { hasAudio?: boolean }).hasAudio || a.kind === "AUDIO", thumbnailUrl: a.thumbnailUrl,
      url: a.kind === "VIDEO" ? a.proxyUrl : a.kind === "IMAGE" ? a.previewUrl : null,
    })), [media.data]);
  // audio-only assets play from their original via a signed URL
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const withAudio = assets.map((a) => (a.kind === "AUDIO" ? { ...a, url: audioUrls[a.id] ?? null } : a));
  useEffect(() => {
    for (const a of assets) if (a.kind === "AUDIO" && !audioUrls[a.id]) void api.downloadUrl(a.id).then((r) => setAudioUrls((m) => ({ ...m, [a.id]: r.url })), () => undefined);
  }, [assets]); // eslint-disable-line react-hooks/exhaustive-deps

  const doc = project.doc;
  // Recompute only when the document finishes loading or gains its first timeline:
  // later edits flow from the editor itself (re-seeding would reset its history).
  const loaded = !!doc;
  const hasTimeline = !!doc?.timeline;
  const timeline = useMemo(() => doc?.timeline ?? createTimeline(), [loaded, hasTimeline]); // eslint-disable-line react-hooks/exhaustive-deps
  const onChange = useCallback((tl: Timeline) => {
    if (!doc || doc.timeline === tl) return;
    project.update({ ...(doc as ProjectDocument), timeline: tl });
  }, [doc, project.update]); // eslint-disable-line react-hooks/exhaustive-deps

  const startExport = async () => {
    try {
      await project.saveNow();
      await api.createExport(id, { preset });
      toast({ title: "Export queued", description: "Track progress in the project's Exports tab.", tone: "success" });
      setExporting(false);
    } catch (e) {
      toast({ title: "Couldn't start export", description: errorMessage(e), tone: "danger" });
    }
  };

  if (project.error && !doc) return <div className="p-8"><ErrorState message={project.error} /></div>;
  if (!doc || !media.data) return <div className="flex h-full items-center justify-center gap-2 text-body-sm text-text-secondary"><Spinner /> Opening timeline…</div>;
  return (
    <>
      <VideoEditor initialTimeline={timeline} assets={withAudio} onTimelineChange={onChange}
        toolbarExtra={<>
          <SaveIndicator state={project.state} error={project.error} />
          <Button size="sm" icon={<Upload size={14} />} onClick={() => setUploading(true)}>Import</Button>
          <Button size="sm" variant="primary" onClick={() => setExporting(true)}>Export</Button>
          <Link href={`/app/projects/${id}`} className="px-2 text-body-sm text-text-secondary hover:text-text">Close</Link>
        </>} />
      <Dialog open={exporting} onClose={() => setExporting(false)} title="Export timeline" description="Renders in the cloud from your latest saved timeline using the original media."
        footer={<><Button onClick={() => setExporting(false)}>Cancel</Button><Button variant="primary" onClick={startExport}>Start render</Button></>}>
        <Field label="Preset">{(p) => (
          <Select {...p} value={preset} onChange={(e) => setPreset(e.target.value as ExportPresetId)}>
            {Object.entries(EXPORT_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
        )}</Field>
      </Dialog>
      <Dialog open={uploading} onClose={() => setUploading(false)} title="Import media" size="lg">
        {meta.data && <UploadDropzone workspaceId={meta.data.workspaceId} projectId={id} onUploaded={() => setTimeout(() => void media.reload(), 1500)} />}
        <p className="mt-3 text-caption text-text-secondary">Videos appear in the media bin once their proxy is ready.</p>
      </Dialog>
    </>
  );
}
