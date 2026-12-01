"use client";
import { Card } from "@forma/ui";
import { CheckCircle2, CircleDashed } from "lucide-react";
import Link from "next/link";
import { PageTitle } from "@/components/app/AppShell";

const AVAILABLE = ["LUT (.cube) looks with strength control in the Photo editor", "Tone curves per channel and the HSL colour mixer", "White balance and a live histogram computed from your image"];
const PLANNED = ["Dedicated colour workspace with lift/gamma/gain/offset wheels (engine ready, UI in development)", "Waveform, RGB parade and vectorscope panels (engine ready)", "Node-based grading", "Applying grades to video renders"];

export default function Page() {
  return (
    <div className="mx-auto max-w-[900px] p-4 md:p-8">
      <PageTitle title="Color" description="Colour grading tools available today, and what is coming next." />
      <Card className="p-5">
        <ul className="space-y-2">{AVAILABLE.map((a) => <li key={a} className="flex gap-2 text-body-sm"><CheckCircle2 size={16} className="mt-0.5 text-success" />{a}</li>)}</ul>
        <Link href="/app/projects" className="mt-4 inline-flex h-9 items-center rounded-md bg-brand px-4 text-body-sm font-medium text-white hover:bg-brand-hover">Open a project</Link>
      </Card>
      <h2 className="mb-2 mt-8 text-h4">In development</h2>
      <ul className="space-y-1.5">{PLANNED.map((a) => <li key={a} className="flex gap-2 text-body-sm text-text-secondary"><CircleDashed size={16} className="mt-0.5" />{a}</li>)}</ul>
    </div>
  );
}
