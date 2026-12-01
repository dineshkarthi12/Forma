"use client";
import { Card } from "@forma/ui";
import { CheckCircle2, CircleDashed } from "lucide-react";
import Link from "next/link";
import { PageTitle } from "@/components/app/AppShell";

const AVAILABLE = ["Keyframe opacity, scale, position and rotation in the video inspector", "Eased interpolation that renders exactly as previewed", "Titles with font size, colour and placement"];
const PLANNED = ["Graph editor", "Shape layers and masks", "Motion tracking and chroma key"];

export default function Page() {
  return (
    <div className="mx-auto max-w-[900px] p-4 md:p-8">
      <PageTitle title="Motion" description="Animation tools available today, and what is coming next." />
      <Card className="p-5">
        <ul className="space-y-2">{AVAILABLE.map((a) => <li key={a} className="flex gap-2 text-body-sm"><CheckCircle2 size={16} className="mt-0.5 text-success" />{a}</li>)}</ul>
        <Link href="/app/projects" className="mt-4 inline-flex h-9 items-center rounded-md bg-brand px-4 text-body-sm font-medium text-white hover:bg-brand-hover">Open a project</Link>
      </Card>
      <h2 className="mb-2 mt-8 text-h4">In development</h2>
      <ul className="space-y-1.5">{PLANNED.map((a) => <li key={a} className="flex gap-2 text-body-sm text-text-secondary"><CircleDashed size={16} className="mt-0.5" />{a}</li>)}</ul>
    </div>
  );
}
