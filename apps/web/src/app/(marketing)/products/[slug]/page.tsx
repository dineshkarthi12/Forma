import { CheckCircle2, CircleDashed } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/marketing/PageHeader";
import { Landscape } from "@/components/marketing/Visuals";
import { PRODUCTS } from "@/content/site";

export function generateStaticParams() {
  return PRODUCTS.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = PRODUCTS.find((x) => x.slug === slug);
  return p ? { title: p.name, description: p.description } : {};
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = PRODUCTS.find((p) => p.slug === slug);
  if (!product) notFound();
  return (
    <>
      <PageHeader eyebrow={product.name} title={product.headline} intro={product.description} />
      <section className="mx-auto grid max-w-[1200px] gap-10 px-4 py-16 md:px-6 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <h2 className="text-h3 text-text">Available now</h2>
          <ul className="mt-4 space-y-3">
            {product.available.map((f) => (
              <li key={f} className="flex gap-3 text-body text-text"><CheckCircle2 size={20} className="mt-0.5 shrink-0 text-success" />{f}</li>
            ))}
          </ul>
          <h2 className="mt-10 text-h3 text-text">In development</h2>
          <p className="mt-1 text-body-sm text-text-secondary">On the roadmap — not yet available.</p>
          <ul className="mt-4 space-y-2">
            {product.inDevelopment.map((f) => (
              <li key={f} className="flex gap-3 text-body-sm text-text-secondary"><CircleDashed size={18} className="mt-0.5 shrink-0 text-text-muted" />{f}</li>
            ))}
          </ul>
          <Link href="/signup" className="mt-10 inline-flex h-11 items-center rounded-md bg-brand px-5 font-medium text-white hover:bg-brand-hover">Try {product.name}</Link>
        </div>
        <div className="overflow-hidden rounded-xl border border-border shadow-md"><Landscape tone="dusk" className="aspect-[4/3] w-full" /></div>
      </section>
    </>
  );
}
