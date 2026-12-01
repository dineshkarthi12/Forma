export function PageHeader({ eyebrow, title, intro }: { eyebrow?: string; title: string; intro?: string }) {
  return (
    <section className="border-b border-border bg-surface">
      <div className="mx-auto max-w-[1200px] px-4 py-14 md:px-6 md:py-20">
        {eyebrow && <p className="text-label uppercase tracking-[0.16em] text-brand2">{eyebrow}</p>}
        <h1 className="mt-3 max-w-3xl text-h1 text-text md:text-[48px] md:leading-[1.1]">{title}</h1>
        {intro && <p className="mt-4 max-w-2xl text-body text-text-secondary md:text-[17px] md:leading-7">{intro}</p>}
      </div>
    </section>
  );
}
