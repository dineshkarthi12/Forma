"use client";
import { formatTimecode } from "@forma/shared";
import { Badge, ErrorState, Logo, Spinner } from "@forma/ui";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";

type Review = Awaited<ReturnType<typeof api.review>>;

export default function ReviewPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<Review | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.review(token).then(setData, (e) => setErr(errorMessage(e))); }, [token]);
  return (
    <main id="main" className="mx-auto max-w-[1200px] p-4 md:p-8">
      <div className="flex items-center justify-between"><Logo /><Badge tone="info">Review link · read only</Badge></div>
      {err ? <div className="mt-10"><ErrorState message={err} /></div> : !data ? <Spinner className="mt-10" /> : (
        <>
          <h1 className="mt-8 text-h2">{data.project.name}</h1>
          <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {data.media.map((m) => (
                <figure key={m.id} className="overflow-hidden rounded-lg border border-border bg-surface">
                  {m.kind === "VIDEO" && m.proxyUrl ? <video src={m.proxyUrl} controls className="aspect-video w-full bg-black" /> : m.previewUrl ? <img src={m.previewUrl} alt={m.name} className="aspect-[4/3] w-full object-cover" /> : <div className="aspect-[4/3] bg-surface2" />}
                  <figcaption className="truncate p-2 text-caption">{m.name}</figcaption>
                </figure>
              ))}
            </div>
            <aside>
              <h2 className="text-h4">Comments</h2>
              <ul className="mt-2 space-y-2">{data.comments.map((c) => <li key={c.id} className="rounded-md bg-surface2 p-2 text-body-sm"><b>{c.authorName}</b>{c.timecodeSec !== null && ` · ${formatTimecode(c.timecodeSec)}`}<p>{c.body}</p></li>)}</ul>
            </aside>
          </div>
        </>
      )}
    </main>
  );
}
