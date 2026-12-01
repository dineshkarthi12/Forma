import { PageHeader } from "@/components/marketing/PageHeader";
import { SOLUTIONS } from "@/content/site";

export const metadata = { title: "Solutions" };

export default function Solutions() {
  return (
    <>
      <PageHeader eyebrow="Solutions" title="For every kind of creative team" intro="From a solo photographer to a production company delivering episodic content." />
      <div className="mx-auto grid max-w-[1200px] gap-4 px-4 py-14 md:grid-cols-2 md:px-6">
        {SOLUTIONS.map((s) => (
          <div key={s.title} className="rounded-xl border border-border bg-surface p-7">
            <h2 className="text-h3 text-text">{s.title}</h2>
            <p className="mt-2 text-body text-text-secondary">{s.body}</p>
          </div>
        ))}
      </div>
    </>
  );
}
