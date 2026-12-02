"use client";
import { PhotoEditor, decodeImage } from "@forma/editor-ui";
import { defaultPhotoEdit, type PhotoEdit, type RgbaImage } from "@forma/image-engine";
import { setPhotoEdit } from "@forma/project-core";
import type { MediaAssetDto } from "@forma/shared";
import { ErrorState, Notice, Spinner, Tabs } from "@forma/ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { SaveIndicator } from "@/components/app/SaveIndicator";
import { api, createRenderWorker, errorMessage } from "@/lib/api";
import { useProjectDocument } from "@/lib/project-doc";

async function originalUrl(a: MediaAssetDto) {
  // RAW: browsers cannot demosaic — use the embedded camera preview.
  if (a.kind === "RAW") {
    if (!a.previewUrl) throw new Error("This RAW file has no embedded preview to edit yet.");
    return a.previewUrl;
  }
  return (await api.downloadUrl(a.id)).url;
}

/** Photo and colour workspaces share one editor, document and autosave. */
export function PhotoWorkspace({ projectId, mode }: { projectId: string; mode: "photo" | "color" }) {
  const assetId = useSearchParams().get("asset");
  const router = useRouter();
  const project = useProjectDocument(projectId);
  const [asset, setAsset] = useState<MediaAssetDto | null>(null);
  const [source, setSource] = useState<RgbaImage | null>(null);
  const [luts, setLuts] = useState<Array<{ id: string; name: string; text: string }>>([]);
  const [siblings, setSiblings] = useState<MediaAssetDto[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!assetId) return;
    let alive = true;
    (async () => {
      const a = await api.asset(assetId);
      if (!alive) return;
      setAsset(a);
      const img = await decodeImage(await originalUrl(a));
      if (alive) setSource(img);
      // LUT library (workspace) and other project photos (shot-match references).
      const [lutPage, photos] = await Promise.all([
        api.media(a.workspaceId, { kind: "LUT", limit: 50 }),
        api.media(a.workspaceId, { projectId, limit: 100 }),
      ]);
      const loaded = await Promise.all(lutPage.items.map(async (l) => {
        try {
          return { id: l.id, name: l.name.replace(/\.cube$/i, ""), text: await (await fetch((await api.downloadUrl(l.id)).url)).text() };
        } catch {
          return null;
        }
      }));
      if (!alive) return;
      setLuts(loaded.filter((x): x is NonNullable<typeof x> => !!x));
      setSiblings(photos.items.filter((p) => p.id !== a.id && p.status === "READY" && (p.kind === "IMAGE" || p.kind === "RAW")));
    })().catch((e) => alive && setError(errorMessage(e)));
    return () => { alive = false; };
  }, [assetId, projectId]);

  const references = useMemo(() => siblings.map((s) => ({ id: s.id, name: s.name, load: async () => decodeImage(s.previewUrl ?? (await originalUrl(s))) })), [siblings]);
  const doc = project.doc;
  const onEditChange = useCallback((edit: PhotoEdit) => {
    if (!doc || !assetId) return;
    const saved = doc.photos[assetId]?.edit ?? defaultPhotoEdit();
    if (JSON.stringify(saved) === JSON.stringify(edit)) return; // nothing changed (e.g. editor mount)
    project.update({ ...setPhotoEdit(doc, assetId, edit), activePhotoId: assetId });
  }, [doc, assetId, project.update]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!assetId) return <div className="p-8"><ErrorState title="No photo selected" message="Open a photo from the project's media." /></div>;
  if (error || project.error) return <div className="p-8"><ErrorState message={error ?? project.error ?? ""} /></div>;
  if (!source || !doc || !asset) return <div className="flex h-full items-center justify-center gap-2 text-body-sm text-text-secondary"><Spinner /> Opening photo…</div>;
  return (
    <div className="flex h-full flex-col">
      {asset.kind === "RAW" && ((asset.metadata as { rawPreview?: string }).rawPreview === "developed"
        ? <Notice tone="info" className="rounded-none">RAW developed with LibRaw. You&apos;re editing a 2560 px preview; export renders full resolution from the RAW.</Notice>
        : <Notice tone="warning" className="rounded-none">This server couldn&apos;t develop the RAW, so you&apos;re editing the camera&apos;s embedded preview.</Notice>)}
      {project.conflicts.length > 0 && <Notice tone="warning" className="rounded-none">Someone else edited this photo at the same time. Your version was kept; theirs is in version history.</Notice>}
      <div className="min-h-0 flex-1">
        <PhotoEditor key={mode} mode={mode} source={source} sourceName={asset.name} initialEdit={doc.photos[assetId]?.edit} onEditChange={onEditChange}
          workerFactory={createRenderWorker} luts={luts} references={references}
          preferServerExport={asset.kind === "RAW"}
          onServerExport={async (o) => {
            await project.saveNow();
            await api.createPhotoExport(projectId, { assetId: asset.id, format: o.format, quality: o.quality, bitDepth: o.bitDepth });
            router.push(`/app/projects/${projectId}?tab=exports`);
          }}
          toolbarExtra={<>
            <Tabs label="Workspace" size="sm" value={mode} onChange={async (m) => {
                await project.saveNow(); // flush before the other workspace loads the head version
                router.replace(`/app/projects/${projectId}/${m}?asset=${assetId}`);
              }}
              items={[{ id: "photo", label: "Photo" }, { id: "color", label: "Colour" }]} />
            <SaveIndicator state={project.state} error={project.error} />
            <Link href={`/app/projects/${projectId}`} className="px-2 text-body-sm text-text-secondary hover:text-text">Close</Link>
          </>} />
      </div>
    </div>
  );
}
