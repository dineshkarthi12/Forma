import { ArrowRight, Check, Cloud, Monitor, Smartphone } from "lucide-react";
import Link from "next/link";
import { Landscape, ProductWindow } from "@/components/marketing/Visuals";
import { PLATFORMS, PRODUCTS, SOLUTIONS } from "@/content/site";

export default function Home() {
  return (
    <>
      <section className="mx-auto grid max-w-[1200px] items-center gap-12 px-4 pb-16 pt-14 md:px-6 lg:grid-cols-[1fr_1.1fr] lg:pt-20">
        <div>
          <p className="text-label uppercase tracking-[0.16em] text-brand2">Professional creative suite</p>
          <h1 className="mt-4 text-[40px] font-bold leading-[1.05] tracking-[-0.03em] text-text md:text-display">Edit. Grade.<br />Compose. Create.</h1>
          <p className="mt-5 max-w-lg text-body text-text-secondary md:text-[17px] md:leading-7">
            One platform for film production companies, studios and photographers — professional photo, video, colour and AI tools on the web, desktop and mobile.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className="inline-flex h-11 items-center gap-2 rounded-md bg-brand px-5 text-body font-medium text-white shadow-sm hover:bg-brand-hover">Start free <ArrowRight size={16} /></Link>
            <Link href="/products/photo" className="inline-flex h-11 items-center rounded-md border border-border bg-surface px-5 text-body font-medium text-text hover:bg-surface2">Explore the suite</Link>
          </div>
          <p className="mt-4 text-caption text-text-secondary">Free plan includes 5 GB of storage. No card required.</p>
        </div>
        <ProductWindow />
      </section>

      <section className="border-y border-border bg-surface">
        <div className="mx-auto grid max-w-[1200px] grid-cols-2 gap-px px-4 md:grid-cols-6 md:px-6">
          {PRODUCTS.map((p) => (
            <Link key={p.slug} href={`/products/${p.slug}`} className="group flex flex-col items-center gap-2 px-2 py-7 text-center">
              <p.icon size={22} className="text-brand2 transition-transform group-hover:-translate-y-0.5" />
              <span className="text-body-sm font-semibold text-text">{p.name.replace("FORMA ", "")}</span>
              <span className="text-caption text-text-secondary">{p.short}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-[1200px] px-4 py-20 md:px-6">
        <div className="max-w-2xl">
          <h2 className="text-h2 text-text md:text-h1">Meet the FORMA suite</h2>
          <p className="mt-3 text-body text-text-secondary">Modular apps on one engine, so a grade, a cut or an edit looks the same in the browser, on your phone and on your workstation.</p>
        </div>
        <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {PRODUCTS.map((p, i) => (
            <Link key={p.slug} href={`/products/${p.slug}`} className="group overflow-hidden rounded-xl border border-border bg-surface transition-shadow hover:shadow-md">
              <div className="relative h-36 overflow-hidden"><Landscape tone={(["dawn", "dusk", "mist"] as const)[i % 3]} className="h-full w-full transition-transform duration-slow group-hover:scale-[1.03]" /></div>
              <div className="p-5">
                <div className="flex items-center gap-2"><p.icon size={18} className="text-brand2" /><h3 className="text-h4 text-text">{p.name}</h3></div>
                <p className="mt-2 text-body-sm text-text-secondary">{p.headline}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="bg-brand text-white">
        <div className="mx-auto grid max-w-[1200px] gap-10 px-4 py-20 md:px-6 lg:grid-cols-2">
          <div>
            <h2 className="text-h2 md:text-h1">Start on desktop. Review on the web. Pick up on your phone.</h2>
            <p className="mt-4 max-w-lg text-body text-white/75">One account, one media library and versioned projects with conflict detection — so nobody overwrites anybody.</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-3">
            {PLATFORMS.map((p, i) => {
              const Icon = [Cloud, Monitor, Smartphone][i]!;
              return (
                <li key={p.name} className="rounded-lg border border-white/15 bg-white/5 p-5">
                  <Icon size={22} className="text-accent" />
                  <p className="mt-3 font-semibold">{p.name}</p>
                  <p className="mt-1 text-body-sm text-white/70">{p.detail}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="mx-auto max-w-[1200px] px-4 py-20 md:px-6">
        <h2 className="text-h2 text-text">Built for professional workflows</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {SOLUTIONS.map((s) => (
            <div key={s.title} className="rounded-lg border border-border bg-surface p-5">
              <h3 className="text-h4 text-text">{s.title}</h3>
              <p className="mt-2 text-body-sm text-text-secondary">{s.body}</p>
            </div>
          ))}
        </div>
        <div className="mt-14 rounded-xl border border-border bg-surface p-8 md:flex md:items-center md:justify-between md:p-10">
          <div>
            <h2 className="text-h3 text-text">Honest by design</h2>
            <ul className="mt-3 space-y-1.5 text-body-sm text-text-secondary">
              {["Every listed capability is covered by automated tests", "AI features show whether a provider is connected — no fake results", "Scopes and histograms are computed from your real pixels"].map((t) => (
                <li key={t} className="flex gap-2"><Check size={16} className="mt-0.5 shrink-0 text-success" />{t}</li>
              ))}
            </ul>
          </div>
          <Link href="/signup" className="mt-6 inline-flex h-11 items-center rounded-md bg-brand px-5 font-medium text-white hover:bg-brand-hover md:mt-0">Create your studio</Link>
        </div>
      </section>
    </>
  );
}
