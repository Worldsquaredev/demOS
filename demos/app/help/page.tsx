import Link from 'next/link';
import { BarChart3, Bug, FileText, Lightbulb, Lock, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { PageHeader } from '@/components/ds/page-header';
import { IconChip, type ChipTone } from '@/components/ds/icon-chip';
import { ResetTipsButton } from '@/components/guidance/guide-hint';
import { ReportProblem } from '@/components/help/report-problem';

export const metadata = { title: 'Help & tips — demOS' };

const TOPICS: Array<{ icon: typeof Users; tone: ChipTone; title: string; points: string[] }> = [
  {
    icon: Users,
    tone: 'coral',
    title: 'Communities',
    points: [
      'A community is your group. Its proposals, polls, meetings, documents, and rules live there.',
      'Find yours under Groups, or create it.',
      'Home shows the community you choose with the switcher at the top.',
    ],
  },
  {
    icon: FileText,
    tone: 'teal',
    title: 'Proposals and seconds',
    points: [
      'Any member can share a proposal with the community.',
      'A proposal needs a second from another member before it goes to a vote. Seconding means it’s worth deciding, not that you agree.',
      'Once seconded, anyone can put it to a For / Against vote.',
    ],
  },
  {
    icon: BarChart3,
    tone: 'violet',
    title: 'Polls and votes',
    points: [
      'On single-choice polls, choose an option, then select Submit vote. Anonymous ballots may wait for panel tokens or two reachable relays and may miss the close.',
      'You can change your vote until voting closes. Changing it gives you a new receipt; the old one stops verifying.',
      'Results show how they were counted. Your receipt checks that your ballot was recorded, counted, and where it sits in the community’s signed log. On anonymous votes the receipt is your ballot’s record ID — it isn’t linked to your account, but keep it private: together with your device it can show how you voted.',
    ],
  },
  {
    icon: ShieldAlert,
    tone: 'amber',
    title: 'Elections (early version)',
    points: [
      'Elections support several voting methods and show round-by-round counts.',
      'Results are not independently verified, so don’t use them for binding public-office decisions.',
    ],
  },
  {
    icon: ShieldCheck,
    tone: 'blue',
    title: 'Moderation',
    points: [
      'Members can flag content that breaks a rule; the community reviews it, and can vote on removal.',
      'Every report and outcome is listed on the public moderation ledger. Who flagged stays private.',
    ],
  },
  {
    icon: Lock,
    tone: 'neutral',
    title: 'Your data',
    points: [
      'Background duties need demOS running. In Windows test builds, closing the window keeps the node in the tray by default; Open demOS restores the window and Quit stops the node. Settings in the desktop app controls close-to-tray and sign-in startup; startup applies only to installed release copies.',
      'Android test builds offer background sync with an ongoing notification, not guaranteed uptime. Android 15+ limits dataSync services to about 6 hours per 24 hours; opening demOS resets the allowance. Battery restrictions can still stop sync. Open demOS after reboot or process termination; automatic boot restart is not available. Mobile anonymous-vote duties run only while the app is alive and the device is unlocked. Native background behavior still needs release/device verification.',
      'Installed test apps keep signed records locally and sync with peers. Public records replicate openly; private-community content is encrypted for member devices. The unlocked local app can read your account’s content; some metadata remains visible.',
      'Poll and election votes are anonymous — blind signatures from a random member panel authorize a ballot that carries nothing identifying you. Only moderation review votes stay linked to accounts.',
      'Anonymous voting is not externally audited: ballots travel through two relay devices so peers and the storing node cannot tell which device sent them — but the first relay sees your device sent a fixed-size message, colluding relays or a network-wide observer could match timing, there is no cover traffic, a small network gives weak protection, and if too few relays are reachable a ballot waits and may not be cast before close. Panel members must also have demOS running to issue tokens and unlock results, 3 colluding panel members could see running totals before close (never who voted what), and electorates under 5 have weak secrecy.',
    ],
  },
];

export default function HelpPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 lg:py-10">
      <PageHeader eyebrow="Help" title="How demOS works" description="Short answers to the questions people ask most. For the principles behind them, read the Charter." />

      <section aria-labelledby="report-title" className="surface flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <IconChip icon={Bug} tone="coral" size="lg" />
        <div className="flex-1">
          <h2 id="report-title" className="font-display text-lg font-bold">Something broken?</h2>
          <p className="text-sm text-muted-foreground">
            Report a problem — you choose what to attach and preview exactly what is sent.
          </p>
        </div>
        <ReportProblem />
      </section>

      <section aria-labelledby="tips-title" className="surface flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <IconChip icon={Lightbulb} tone="blue" size="lg" />
        <div className="flex-1">
          <h2 id="tips-title" className="font-display text-lg font-bold">Tips you dismissed</h2>
          <p className="text-sm text-muted-foreground">Bring back the short tips you chose not to see again.</p>
        </div>
        <ResetTipsButton />
      </section>

      <div className="grid gap-4">
        {TOPICS.map((t) => (
          <section key={t.title} className="surface p-5" aria-labelledby={`help-${t.tone}-${t.title.length}`}>
            <h2 id={`help-${t.tone}-${t.title.length}`} className="flex items-center gap-3 font-display text-lg font-bold">
              <IconChip icon={t.icon} tone={t.tone} size="sm" /> {t.title}
            </h2>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-muted-foreground">
              {t.points.map((p) => <li key={p}>{p}</li>)}
            </ul>
          </section>
        ))}
      </div>

      <p className="text-sm text-muted-foreground">
        More about demOS: <Link href="/charter" className="font-semibold text-link underline">The Charter</Link>
      </p>
    </div>
  );
}
