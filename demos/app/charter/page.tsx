import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";
import { PageHero } from "@/components/marketing/page-hero";
import { CHARTER_VERSION, CHARTER_SECTIONS } from "@/lib/charter";

export const metadata = {
  title: "The demOS Charter",
  description: "The principles that guide the development of demOS.",
};

const slug = (title: string) =>
  title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

export default function CharterPage() {
  return (
    <>
      <PageHero id="charter" eyebrow={`Version ${CHARTER_VERSION}`} title="The demOS Charter">
        The founding principles that guide demOS.
      </PageHero>
      <div className="container max-w-6xl py-12 sm:py-16 lg:grid lg:grid-cols-[14rem_1fr] lg:gap-12">
        <nav aria-label="Charter contents" className="mb-10 lg:mb-0">
          <div className="lg:sticky lg:top-24">
            <Button variant="ghost" size="sm" asChild className="-ml-3 mb-4">
              <Link href="/help"><ArrowLeft aria-hidden="true" /> Back to Help</Link>
            </Button>
            <details className="group rounded-2xl border bg-card p-4 lg:border-0 lg:bg-transparent lg:p-0" open>
              <summary className="cursor-pointer list-none text-sm font-semibold lg:pointer-events-none">Contents</summary>
              <ol className="mt-3 space-y-1.5 text-sm">
                {CHARTER_SECTIONS.map((s) => (
                  <li key={s.title}><a href={`#${slug(s.title)}`} className="text-muted-foreground hover:text-foreground hover:underline">{s.title}</a></li>
                ))}
              </ol>
            </details>
          </div>
        </nav>
        <article className="max-w-[68ch]">
          {CHARTER_SECTIONS.map((section) => (
            <section key={section.title} id={slug(section.title)} className="mb-12 scroll-mt-24">
              <h2 className="mb-4 border-b pb-3 font-display text-2xl font-bold tracking-tight">{section.title}</h2>
              <div className="space-y-4 text-lg leading-relaxed text-foreground/90">
                {section.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
              </div>
            </section>
          ))}
        </article>
      </div>
    </>
  );
}
