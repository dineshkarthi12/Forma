import { Check } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/marketing/PageHeader";

export const metadata = { title: "Pricing" };

// Mirrors GET /billing/plans (apps/api billing.controller). Kept static so the page renders without the API.
const PLANS = [
  { id: "FREE", name: "Free", price: 0, blurb: "For trying FORMA and personal projects.", features: ["5 GB storage", "25 AI jobs / month", "Photo & video editing", "Web, mobile and desktop apps", "1080p export"] },
  { id: "PRO", name: "Pro", price: 24, blurb: "For working photographers and editors.", features: ["1 TB storage", "500 AI jobs / month", "4K and ProRes export", "LUT library", "Review links"], featured: true },
  { id: "STUDIO", name: "Studio", price: 59, blurb: "For teams and production companies.", features: ["10 TB storage", "5,000 AI jobs / month", "10 seats with roles & approvals", "Priority rendering", "Audit log"] },
];

export default function Pricing() {
  return (
    <>
      <PageHeader eyebrow="Pricing" title="Simple plans that scale with your studio" intro="Start free. Upgrade when you need more storage, AI and team seats." />
      <div className="mx-auto grid max-w-[1200px] gap-4 px-4 py-14 md:grid-cols-3 md:px-6">
        {PLANS.map((p) => (
          <div key={p.id} className={`flex flex-col rounded-xl border bg-surface p-7 ${p.featured ? "border-brand2 shadow-md" : "border-border"}`}>
            {p.featured && <span className="mb-3 self-start rounded-full bg-accent-soft px-2.5 py-0.5 text-caption font-semibold text-brand">Most popular</span>}
            <h2 className="text-h3 text-text">{p.name}</h2>
            <p className="mt-1 text-body-sm text-text-secondary">{p.blurb}</p>
            <p className="mt-5 text-[40px] font-bold tracking-tight text-text">${p.price}<span className="text-body font-normal text-text-secondary"> / month</span></p>
            <ul className="mt-5 flex-1 space-y-2">
              {p.features.map((f) => <li key={f} className="flex gap-2 text-body-sm text-text"><Check size={16} className="mt-0.5 text-success" />{f}</li>)}
            </ul>
            <Link href="/signup" className={`mt-7 inline-flex h-11 items-center justify-center rounded-md font-medium ${p.featured ? "bg-brand text-white hover:bg-brand-hover" : "border border-border bg-surface text-text hover:bg-surface2"}`}>
              {p.price ? `Choose ${p.name}` : "Start free"}
            </Link>
          </div>
        ))}
      </div>
      <p className="pb-14 text-center text-body-sm text-text-secondary">Paid plans become available when online billing launches. Everyone starts on Free today.</p>
    </>
  );
}
