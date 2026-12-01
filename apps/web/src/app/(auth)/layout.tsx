import { Logo } from "@forma/ui";
import Link from "next/link";
import { Landscape } from "@/components/marketing/Visuals";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col px-6 py-8 md:px-12">
        <Link href="/" aria-label="FORMA home"><Logo size={28} /></Link>
        <div className="flex flex-1 items-center justify-center py-10"><div className="w-full max-w-sm">{children}</div></div>
      </div>
      <div className="relative hidden overflow-hidden lg:block">
        <Landscape tone="dawn" className="absolute inset-0 h-full w-full" />
        <div className="absolute bottom-10 left-10 right-10 rounded-xl bg-white/85 p-6 backdrop-blur">
          <p className="text-h4 text-text">Create Without Limits.</p>
          <p className="mt-1 text-body-sm text-text-secondary">Photo, video, colour and AI — one account across web, desktop and mobile.</p>
        </div>
      </div>
    </main>
  );
}
