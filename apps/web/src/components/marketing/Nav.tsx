"use client";
import { Logo } from "@forma/ui";
import { ChevronDown, Menu as MenuIcon, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PRODUCTS } from "@/content/site";

export function Nav() {
  const [open, setOpen] = useState(false);
  const [products, setProducts] = useState(false);
  return (
    <header className="sticky top-0 z-sticky border-b border-border/70 bg-bg/85 backdrop-blur">
      <nav className="mx-auto flex h-16 max-w-[1200px] items-center gap-8 px-4 md:px-6" aria-label="Main">
        <Link href="/" aria-label="FORMA home"><Logo size={28} /></Link>
        <ul className="hidden items-center gap-6 text-body-sm text-text-secondary md:flex">
          <li className="relative" onMouseLeave={() => setProducts(false)}>
            <button type="button" className="inline-flex items-center gap-1 hover:text-text" aria-expanded={products} onClick={() => setProducts((p) => !p)} onMouseEnter={() => setProducts(true)}>
              Products <ChevronDown size={14} />
            </button>
            {products && (
              <div className="absolute left-0 top-full z-dropdown w-[520px] pt-2">
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-2 shadow-lg">
                  {PRODUCTS.map((p) => (
                    <Link key={p.slug} href={`/products/${p.slug}`} className="flex gap-3 rounded-md p-3 hover:bg-surface2" onClick={() => setProducts(false)}>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent-soft text-brand2"><p.icon size={18} /></span>
                      <span><span className="block text-body-sm font-semibold text-text">{p.name}</span><span className="text-caption text-text-secondary">{p.short}</span></span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </li>
          <li><Link href="/features" className="hover:text-text">Features</Link></li>
          <li><Link href="/solutions" className="hover:text-text">Solutions</Link></li>
          <li><Link href="/resources" className="hover:text-text">Resources</Link></li>
          <li><Link href="/pricing" className="hover:text-text">Pricing</Link></li>
        </ul>
        <div className="ml-auto hidden items-center gap-2 md:flex">
          <Link href="/signin" className="rounded-md px-3 py-2 text-body-sm font-medium text-text hover:bg-surface2">Sign in</Link>
          <Link href="/signup" className="rounded-md bg-brand px-4 py-2 text-body-sm font-medium text-white shadow-xs hover:bg-brand-hover">Get started</Link>
        </div>
        <button type="button" className="ml-auto rounded-md p-2 md:hidden" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? <X size={20} /> : <MenuIcon size={20} />}
        </button>
      </nav>
      {open && (
        <div className="border-t border-border bg-surface px-4 py-3 md:hidden">
          {PRODUCTS.map((p) => <Link key={p.slug} href={`/products/${p.slug}`} className="block py-2 text-body-sm" onClick={() => setOpen(false)}>{p.name}</Link>)}
          {[["Features", "/features"], ["Solutions", "/solutions"], ["Resources", "/resources"], ["Pricing", "/pricing"], ["Sign in", "/signin"]].map(([l, h]) => (
            <Link key={h} href={h!} className="block py-2 text-body-sm" onClick={() => setOpen(false)}>{l}</Link>
          ))}
          <Link href="/signup" className="mt-2 block rounded-md bg-brand py-2.5 text-center text-body-sm font-medium text-white">Get started</Link>
        </div>
      )}
    </header>
  );
}
