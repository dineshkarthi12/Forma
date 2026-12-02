"use client";
import type { AiOperation } from "@forma/shared";
import { Badge, Button, Card, Field, Notice, ProgressBar, Select, Textarea, useToast } from "@forma/ui";
import { useCallback, useState } from "react";
import { PageTitle } from "@/components/app/AppShell";
import { api, errorMessage } from "@/lib/api";
import { useAsync, usePoll } from "@/lib/hooks";
import { useRealtimeEvent } from "@/lib/realtime";
import { useSession } from "@/lib/session";

const OPS: Array<{ id: AiOperation; label: string; needsImage: boolean; needsPrompt: boolean }> = [
  { id: "remove-background", label: "Remove background", needsImage: true, needsPrompt: false },
  { id: "upscale", label: "Upscale", needsImage: true, needsPrompt: false },
  { id: "denoise", label: "Denoise", needsImage: true, needsPrompt: false },
  { id: "generative-fill", label: "Generative fill", needsImage: true, needsPrompt: true },
  { id: "generative-expand", label: "Generative expand", needsImage: true, needsPrompt: false },
  { id: "image-to-image", label: "Image to image", needsImage: true, needsPrompt: true },
  { id: "text-to-image", label: "Text to image", needsImage: false, needsPrompt: true },
  { id: "caption-video", label: "AI captions (SRT)", needsImage: true, needsPrompt: false },
];

export default function AiStudio() {
  const { workspace } = useSession();
  const toast = useToast();
  const providers = useAsync(() => api.aiProviders(), []);
  const usage = useAsync(() => api.aiUsage(workspace.id), [workspace.id]);
  const media = useAsync(() => api.media(workspace.id, { limit: 100 }), [workspace.id]);
  const jobs = useAsync(() => api.aiJobs(workspace.id), [workspace.id]);
  const [op, setOp] = useState<AiOperation>("upscale");
  const [assetId, setAssetId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  usePoll(useCallback(() => void jobs.reload(), [jobs.reload]), !!jobs.data?.items.some((j) => j.status === "QUEUED" || j.status === "RUNNING"), 10_000);
  useRealtimeEvent("ai.updated", () => { void jobs.reload(); void usage.reload(); });
  const def = OPS.find((o) => o.id === op)!;
  const real = providers.data?.filter((p) => !p.demo && p.operations.includes(op)) ?? [];
  const realAvailable = real.some((p) => p.available);
  const demoAvailable = !!providers.data?.some((p) => p.demo && p.available && p.operations.includes(op));
  const inputs = (media.data?.items ?? []).filter((a) => a.status === "READY" && (op === "caption-video" ? a.kind === "VIDEO" || a.kind === "AUDIO" : a.kind === "IMAGE" || a.kind === "RAW"));
  const run = async () => {
    setBusy(true);
    try {
      await api.createAiJob(workspace.id, { operation: op, inputAssetId: def.needsImage ? assetId : undefined, prompt: prompt || undefined, allowDemo: !realAvailable && demoAvailable });
      void jobs.reload(); void usage.reload();
    } catch (e) { toast({ title: "Couldn't start AI job", description: errorMessage(e), tone: "danger" }); } finally { setBusy(false); }
  };
  return (
    <div className="mx-auto max-w-[1200px] p-4 md:p-8">
      <PageTitle title="AI Studio" description={usage.data ? `${usage.data.used} of ${usage.data.limit} AI jobs used this month` : undefined} />
      <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
        <Card className="space-y-4 p-5">
          <Field label="Operation">{(p) => <Select {...p} value={op} onChange={(e) => setOp(e.target.value as AiOperation)}>{OPS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select>}</Field>
          {providers.data && (realAvailable ? (
            <Notice tone="success">Provider: {real.filter((p) => p.available).map((p) => p.name).join(", ")}</Notice>
          ) : demoAvailable ? (
            <Notice tone="warning" title="Demo mode — not AI">No AI provider is configured. This runs classical image processing and the result is labelled as a demo.</Notice>
          ) : (
            <Notice tone="danger" title="Unavailable">{real[0]?.reason ?? "No provider supports this operation yet."}</Notice>
          ))}
          {def.needsImage && <Field label="Input">{(p) => <Select {...p} value={assetId} onChange={(e) => setAssetId(e.target.value)}><option value="">Choose media…</option>{inputs.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>}</Field>}
          {(def.needsPrompt || op === "generative-expand") && <Field label="Prompt">{(p) => <Textarea {...p} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe what you want…" />}</Field>}
          <Button variant="primary" className="w-full" loading={busy} disabled={(!realAvailable && !demoAvailable) || (def.needsImage && !assetId) || (def.needsPrompt && !prompt.trim())} onClick={run}>Run</Button>
        </Card>
        <div className="space-y-3">
          <h2 className="text-h4 text-text">History</h2>
          {jobs.data?.items.length === 0 && <p className="text-body-sm text-text-secondary">No AI jobs yet.</p>}
          {jobs.data?.items.map((j) => (
            <Card key={j.id} className="flex gap-4 p-4">
              <div className="h-20 w-28 shrink-0 overflow-hidden rounded-md bg-surface2">{j.resultUrl && <img src={j.resultUrl} alt={`Result of ${j.operation}`} className="h-full w-full object-cover" />}</div>
              <div className="min-w-0 flex-1">
                <p className="text-body-sm font-semibold">{OPS.find((o) => o.id === j.operation)?.label ?? j.operation} {j.demo && <Badge tone="warning">Demo · not AI</Badge>}</p>
                <p className="text-caption text-text-secondary">{j.provider} · {new Date(j.createdAt).toLocaleString()}</p>
                {(j.status === "QUEUED" || j.status === "RUNNING") && <ProgressBar className="mt-2" value={j.progress} label="AI job progress" />}
                {j.error && <p className="mt-1 text-caption text-danger">{j.error}</p>}
                {j.status === "SUCCEEDED" && j.decision === "PENDING" && (
                  <div className="mt-2 flex gap-2">
                    <Button size="xs" variant="primary" onClick={async () => { await api.decideAiJob(j.id, "ACCEPTED"); void jobs.reload(); }}>Keep as new version</Button>
                    <Button size="xs" onClick={async () => { await api.decideAiJob(j.id, "REJECTED"); void jobs.reload(); }}>Discard</Button>
                  </div>
                )}
                {j.status === "FAILED" && <Button size="xs" className="mt-2" onClick={async () => { await api.retryAiJob(j.id); void jobs.reload(); }}>Retry</Button>}
              </div>
              <Badge tone={j.status === "SUCCEEDED" ? "success" : j.status === "FAILED" ? "danger" : "info"}>{j.decision !== "PENDING" ? j.decision.toLowerCase() : j.status.toLowerCase()}</Badge>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
