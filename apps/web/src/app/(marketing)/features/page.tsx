import { PageHeader } from "@/components/marketing/PageHeader";
import { PRODUCTS } from "@/content/site";

export const metadata = { title: "Features" };

export default function Features() {
  return (
    <>
      <PageHeader eyebrow="Features" title="Everything that ships today" intro="A complete, honest list. Items marked in development are on the roadmap and are not presented as available anywhere in the product." />
      <div className="mx-auto max-w-[1200px] space-y-6 px-4 py-14 md:px-6">
        {PRODUCTS.map((p) => (
          <section key={p.slug} className="grid gap-6 rounded-xl border border-border bg-surface p-6 md:grid-cols-[220px_1fr]">
            <div className="flex items-start gap-2"><p.icon size={20} className="mt-1 text-brand2" /><h2 className="text-h4 text-text">{p.name}</h2></div>
            <div className="grid gap-x-8 gap-y-2 md:grid-cols-2">
              {p.available.map((f) => <p key={f} className="text-body-sm text-text">• {f}</p>)}
              {p.inDevelopment.map((f) => <p key={f} className="text-body-sm text-text-muted">◦ {f} <span className="text-caption">(in development)</span></p>)}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
