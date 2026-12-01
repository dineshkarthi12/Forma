import Link from "next/link";
import { PageHeader } from "@/components/marketing/PageHeader";

export const metadata = { title: "Resources" };

const ITEMS = [
  { title: "Documentation", body: "Setup, architecture and API reference.", href: "/docs" },
  { title: "Keyboard shortcuts", body: "Photo and timeline shortcuts for faster editing.", href: "/docs#shortcuts" },
  { title: "Supported formats", body: "What each platform can import and export today.", href: "/docs#formats" },
  { title: "Security", body: "How FORMA protects accounts, media and teams.", href: "/docs#security" },
];

export default function Resources() {
  return (
    <>
      <PageHeader eyebrow="Resources" title="Learn FORMA" />
      <div className="mx-auto grid max-w-[1200px] gap-4 px-4 py-14 md:grid-cols-2 md:px-6">
        {ITEMS.map((i) => (
          <Link key={i.title} href={i.href} className="rounded-xl border border-border bg-surface p-6 hover:shadow-md">
            <h2 className="text-h4 text-text">{i.title}</h2>
            <p className="mt-1 text-body-sm text-text-secondary">{i.body}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
