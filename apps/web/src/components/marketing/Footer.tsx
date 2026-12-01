import { Logo } from "@forma/ui";
import Link from "next/link";
import { PRODUCTS } from "@/content/site";

export function Footer() {
  const cols: Array<[string, Array<[string, string]>]> = [
    ["Products", PRODUCTS.map((p) => [p.name.replace("FORMA ", ""), `/products/${p.slug}`])],
    ["Company", [["About", "/about"], ["Contact", "/contact"], ["Pricing", "/pricing"]]],
    ["Resources", [["Documentation", "/docs"], ["Resources", "/resources"], ["Solutions", "/solutions"], ["Features", "/features"]]],
  ];
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto grid max-w-[1200px] gap-10 px-4 py-14 md:grid-cols-[1.4fr_repeat(3,1fr)] md:px-6">
        <div>
          <Logo size={28} showDescriptor />
          <p className="mt-4 max-w-xs text-body-sm text-text-secondary">Create Without Limits. Photo, video, colour and AI tools for professional creative teams.</p>
        </div>
        {cols.map(([title, links]) => (
          <div key={title}>
            <p className="text-label uppercase tracking-[0.08em] text-text-secondary">{title}</p>
            <ul className="mt-3 space-y-2">
              {links.map(([l, h]) => <li key={h}><Link href={h} className="text-body-sm text-text hover:text-brand2">{l}</Link></li>)}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-border py-5 text-center text-caption text-text-secondary">© {new Date().getFullYear()} FORMA. All rights reserved.</div>
    </footer>
  );
}
