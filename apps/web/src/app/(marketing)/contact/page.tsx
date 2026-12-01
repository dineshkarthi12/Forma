import { Mail } from "lucide-react";
import { PageHeader } from "@/components/marketing/PageHeader";

export const metadata = { title: "Contact" };

export default function Contact() {
  return (
    <>
      <PageHeader eyebrow="Contact" title="Talk to the FORMA team" intro="Questions about studio plans, deployments or partnerships." />
      <div className="mx-auto max-w-[760px] px-4 py-14 md:px-6">
        <a href="mailto:hello@forma.example" className="inline-flex items-center gap-3 rounded-xl border border-border bg-surface p-6 hover:shadow-md">
          <Mail className="text-brand2" />
          <span><span className="block text-h4 text-text">Email us</span><span className="text-body-sm text-text-secondary">hello@forma.example — replace with your support address before launch.</span></span>
        </a>
      </div>
    </>
  );
}
