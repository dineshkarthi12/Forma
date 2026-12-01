"use client";
import { PhotoEditor, decodeImage } from "@forma/editor-ui";
import type { PhotoEdit, RgbaImage } from "@forma/image-engine";
import { setPhotoEdit } from "@forma/project-core";
import type { MediaAssetDto } from "@forma/shared";
import { ErrorState, Notice, Spinner } from "@forma/ui";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { SaveIndicator } from "@/components/app/SaveIndicator";
import { api, createRenderWorker, errorMessage } from "@/lib/api";
import { useProjectDocument } from "@/lib/project-doc";

function PhotoWorkspace() {
  const { id } = useParams<{ id: string }>();
  const assetId = useSearchParams().get("asset");
  const project = useProjectDocument(id);
  const [asset, setAsset] = useState<MediaAssetDto | null>(null);
  const [source, setSource] = useState<RgbaImage | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!assetId) return;
    let alive = true;
    (async () => {
      const a = await api.asset(assetId);
      if (!alive) return;
      setAsset(a);
      // RAW: browsers cannot demosaic — edit the embedded camera preview.
      const url = a.kind === "RAW" ? a.previewUrl : (await api.downloadUrl(a.id)).url;
      if (!url) throw new Error("This RAW file has no embedded preview to edit yet.");
      const img = await decodeImage(url);
      if (alive) setSource(img);
    })().catch((e) => alive && setError(errorMessage(e)));
    return () => { alive = false; };
  }, [assetId]);
  const doc = project.doc;
  const onEditChange = useCallback((edit: PhotoEdit) => {
    if (!doc || !assetId) return;
    if (JSON.stringify(doc.photos[assetId]?.edit) === JSON.stringify(edit)) return;
    project.update({ ...setPhotoEdit(doc, assetId, edit), activePhotoId: assetId });
  }, [doc, assetId, project.update]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!assetId) return <div className="p-8"><ErrorState title="No photo selected" message="Open a photo from the project's media." /></div>;
  if (error || project.error) return <div className="p-8"><ErrorState message={error ?? project.error ?? ""} /></div>;
  if (!source || !doc || !asset) return <div className="flex h-full items-center justify-center gap-2 text-body-sm text-text-secondary"><Spinner /> Opening photo…</div>;
  return (
    <div className="flex h-full flex-col">
      {asset.kind === "RAW" && <Notice tone="warning" className="rounded-none">Editing the camera&apos;s embedded preview. Full RAW development is in development.</Notice>}
      {project.conflicts.length > 0 && <Notice tone="warning" className="rounded-none">Someone else edited this photo at the same time. Your version was kept; theirs is in version history.</Notice>}
      <div className="min-h-0 flex-1">
        <PhotoEditor source={source} sourceName={asset.name} initialEdit={doc.photos[assetId]?.edit} onEditChange={onEditChange} workerFactory={createRenderWorker}
          toolbarExtra={<><SaveIndicator state={project.state} error={project.error} /><Link href={`/app/projects/${id}`} className="px-2 text-body-sm text-text-secondary hover:text-text">Close</Link></>} />
      </div>
    </div>
  );
}

export default function PhotoPage() {
  return <Suspense><PhotoWorkspace /></Suspense>;
}
