import { PageHeader } from "@/components/marketing/PageHeader";

export const metadata = { title: "About" };

export default function About() {
  return (
    <>
      <PageHeader eyebrow="About" title="Professional tools, honestly built" intro="FORMA is a creative production platform for photographers, editors, colourists and the teams around them." />
      <div className="mx-auto max-w-[760px] space-y-5 px-4 py-14 text-body text-text md:px-6">
        <p>We believe creative software should be measured by what it does with your pixels and frames — not by how many screens it has. Every capability on this site is backed by automated tests, and everything still in development is labelled that way.</p>
        <p>FORMA runs one shared engine across web, desktop and mobile, so an edit made on a workstation looks identical when a client reviews it on their phone.</p>
      </div>
    </>
  );
}
