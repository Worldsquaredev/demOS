import { BarChart3, Bug, HelpCircle, Laptop, Lock, RefreshCw, ShieldCheck, Users, Wifi, BookOpen, type LucideIcon } from 'lucide-react';
import { PageHeader } from '@/components/ds/page-header';
import { IconChip, type ChipTone } from '@/components/ds/icon-chip';
import { ReplayToursButton } from '@/components/guidance/tour';
import { ReportProblem } from '@/components/help/report-problem';
import { helpFor } from '../../lib/core/help/content';

export const metadata = { title: 'Help & tips — demOS' };

// One shared library for both apps (lib/core/help/content.ts).
const LOOK: Record<string, { icon: LucideIcon; tone: ChipTone }> = {
  start: { icon: HelpCircle, tone: 'blue' },
  groups: { icon: Users, tone: 'coral' },
  deciding: { icon: BarChart3, tone: 'violet' },
  privacy: { icon: Lock, tone: 'neutral' },
  devices: { icon: Laptop, tone: 'teal' },
  connection: { icon: Wifi, tone: 'blue' },
  updates: { icon: RefreshCw, tone: 'amber' },
  safety: { icon: ShieldCheck, tone: 'blue' },
  words: { icon: BookOpen, tone: 'neutral' },
  problem: { icon: Bug, tone: 'coral' },
};

export default function HelpPage() {
  const topics = helpFor('desktop');
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 lg:py-10">
      <PageHeader title="Help & tips" />

      <nav aria-labelledby="help-contents" className="surface p-5">
        <h2 id="help-contents" className="font-display text-lg font-bold">Contents</h2>
        <ol className="mt-3 list-decimal gap-x-8 pl-6 marker:text-muted-foreground sm:columns-2 [&>li]:mb-1.5 [&>li]:break-inside-avoid">
          {topics.map((t) => (
            <li key={t.id}>
              <a href={`#help-${t.id}`} className="font-medium text-link underline-offset-4 hover:underline focus-ring rounded">{t.title}</a>
              <span className="text-sm text-muted-foreground"> — {t.summary}</span>
            </li>
          ))}
        </ol>
      </nav>

      <div className="grid gap-4">
        {topics.map((t) => {
          const look = LOOK[t.id] ?? { icon: HelpCircle, tone: 'neutral' as ChipTone };
          return (
            <section key={t.id} id={`help-${t.id}`} className="surface scroll-mt-20 p-5" aria-labelledby={`help-${t.id}-title`}>
              <h2 id={`help-${t.id}-title`} className="flex items-center gap-3 font-display text-lg font-bold">
                <IconChip icon={look.icon} tone={look.tone} size="sm" /> {t.title}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">{t.summary}</p>
              <div className="mt-3 divide-y">
                {t.items.map((i) => (
                  <details key={i.id} id={`help-${t.id}-${i.id}`} className="group py-2">
                    <summary className="cursor-pointer list-none font-semibold focus-ring rounded-md py-1 marker:hidden">
                      <span aria-hidden="true" className="mr-2 inline-block transition-transform group-open:rotate-90 motion-reduce:transition-none">›</span>{i.q}
                    </summary>
                    <div className={`mt-2 pl-5 text-muted-foreground ${t.id === 'words' ? 'space-y-4' : 'space-y-2'}`}>
                      {i.a.map((p) => {
                        // Glossary lines read "Term: meaning" — the term in bold.
                        const cut = t.id === 'words' ? p.indexOf(': ') : -1;
                        return <p key={p}>{cut > 0 ? <><strong className="text-foreground">{p.slice(0, cut)}</strong>{p.slice(cut)}</> : p}</p>;
                      })}
                    </div>
                  </details>
                ))}
              </div>
              {t.id === 'start' && <div className="mt-4"><ReplayToursButton /></div>}
              {t.id === 'problem' && <div className="mt-4"><ReportProblem /></div>}
            </section>
          );
        })}
      </div>


    </div>
  );
}
