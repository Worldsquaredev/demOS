'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useMutation } from '@tanstack/react-query';
import { ChevronLeft, Landmark } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/use-toast';
import { SectionHeader } from '@/components/ds/section-header';
import { Callout } from '@/components/ds/callout';
import { PLACE_GROUP_TITLE, PLACE_GROUP_RULES_NOTE } from '@/components/community/place-status';
import { useCommunity } from '@/components/community/use-community';
import { RULE_SPECS, type CommunityRulebook } from '@/lib/community-governance';
import {
  CATALOGUE, CATALOGUE_GROUPS, LEFT_OUT, adoptable,
  type CatalogueEntry,
} from '@/lib/governance/catalogue';
import { TEMPLATES, adoptableTemplate, type StructureTemplate } from '@/lib/governance/templates';

/** Short grade shown on the collapsed row; the full label is in the
 *  expanded details. */
const GRADE_SHORT: Record<string, string> = {
  A: 'Evidence grade A',
  B: 'Evidence grade B',
  C: 'Evidence grade C',
  mixed: 'Evidence: mixed',
};

const GRADE_LABEL: Record<string, string> = {
  A: 'Evidence grade A: controlled or matched studies show an effect',
  B: 'Evidence grade B: large surveys of users, or long use people chose to keep',
  C: 'Evidence grade C: case studies and practitioner reports only',
  mixed: 'Evidence grade mixed: studies point both ways',
};

const describeChange = (ruleChange: CommunityRulebook) =>
  Object.entries(ruleChange)
    .map(([k, v]) => `${RULE_SPECS[k]?.label ?? k}: ${typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v)}`)
    .join('; ');

function usePropose(communityId: string) {
  const router = useRouter();
  return useMutation({
    mutationFn: async (payload: { change: CommunityRulebook; title: string; description: string; fromCatalogue?: string }) => {
      const res = await fetch(`/api/communities/${communityId}/rules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed');
      return res.json();
    },
    onSuccess: (proposal) => {
      toast({ title: 'Rule change proposed', description: 'It needs discussion and seconds before members can vote on it.' });
      router.push(`/proposals/${proposal.id}`);
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });
}

function EvidenceBlock({ grade, evidence, whoUses, benefits, drawbacks }: {
  grade: string; evidence: string; whoUses: string;
  benefits: string[]; drawbacks: string[];
}) {
  return (
    <div className="space-y-2 text-sm">
      <p><span className="font-medium">Who uses it:</span> {whoUses}</p>
      <p><span className="font-medium">{GRADE_LABEL[grade] ?? `Evidence grade ${grade}`}.</span> {evidence}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="font-medium">Benefits</p>
          <ul className="list-disc pl-5 text-muted-foreground">{benefits.map((b) => <li key={b}>{b}</li>)}</ul>
        </div>
        <div>
          <p className="font-medium">Drawbacks</p>
          <ul className="list-disc pl-5 text-muted-foreground">{drawbacks.map((d) => <li key={d}>{d}</li>)}</ul>
        </div>
      </div>
    </div>
  );
}

function EntryCard({ entry, canPropose, onPropose, pending }: {
  entry: CatalogueEntry; canPropose: boolean;
  onPropose: (entry: CatalogueEntry) => void; pending: boolean;
}) {
  const ok = adoptable(entry);
  const [open, setOpen] = useState(false);
  const detailsId = `cat-${entry.id}`;
  return (
    <li className="surface p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{entry.name}</p>
          <p className="text-sm text-muted-foreground">{entry.summary}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {GRADE_SHORT[entry.evidenceGrade] ?? `Evidence grade ${entry.evidenceGrade}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" variant="ghost" aria-expanded={open} aria-controls={detailsId}
            onClick={() => setOpen((o) => !o)}>
            {open ? 'Hide details' : 'Details'}
          </Button>
          {canPropose && (ok
            ? <Button size="sm" variant="outline" disabled={pending || !entry.ruleChange} onClick={() => onPropose(entry)}>Propose this</Button>
            : <span className="text-xs text-muted-foreground">Arrives with a later part of 0.1.6</span>)}
        </div>
      </div>
      {open && (
        <div id={detailsId} className="mt-3 space-y-2 border-t border-border pt-3">
          <EvidenceBlock grade={entry.evidenceGrade} evidence={entry.evidence} whoUses={entry.whoUses}
            benefits={entry.benefits} drawbacks={entry.drawbacks} />
          {entry.ruleChange && (
            <p className="text-xs text-muted-foreground">
              Proposes: {describeChange(entry.ruleChange)}.
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function TemplateCard({ template, canPropose, onPropose, pending }: {
  template: StructureTemplate; canPropose: boolean;
  onPropose: (template: StructureTemplate) => void; pending: boolean;
}) {
  const ok = adoptableTemplate(template);
  const [open, setOpen] = useState(false);
  const detailsId = `tpl-${template.id}`;
  return (
    <li id={`template-${template.id}`} className="surface scroll-mt-24 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{template.name}</p>
          <p className="text-sm text-muted-foreground">{template.summary}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {GRADE_SHORT[template.evidenceGrade] ?? `Evidence grade ${template.evidenceGrade}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" variant="ghost" aria-expanded={open} aria-controls={detailsId}
            onClick={() => setOpen((o) => !o)}>
            {open ? 'Hide details' : 'Details'}
          </Button>
          {canPropose && (ok
            ? <Button size="sm" variant="outline" disabled={pending || !template.ruleChange} onClick={() => onPropose(template)}>Propose this</Button>
            : <span className="text-xs text-muted-foreground">Arrives with a later part of 0.1.6</span>)}
        </div>
      </div>
      {open && (
        <div id={detailsId} className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
          <p><span className="font-medium">For:</span> {template.forWhom}</p>
          <p><span className="font-medium">{GRADE_LABEL[template.evidenceGrade] ?? `Evidence grade ${template.evidenceGrade}`}.</span> {template.evidence}</p>
          {template.roles.length > 0 && (
            <div>
              <p className="font-medium">Roles</p>
              <ul className="list-disc pl-5 text-muted-foreground">{template.roles.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          )}
          {template.ruleChange && (
            <p className="text-xs text-muted-foreground">Proposes: {describeChange(template.ruleChange)}.</p>
          )}
        </div>
      )}
    </li>
  );
}

export default function GovernanceCataloguePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: session, status: sessionStatus } = useSession();
  const { data: community, isLoading } = useCommunity(id);
  const userId = (session?.user as any)?.id ?? session?.user?.email;
  const isMember = !!userId && !!community?.memberIds?.includes(userId);
  const propose = usePropose(id);
  // Round three: a place group's rulebook is fixed, so nothing here can be
  // proposed there (only reminder settings change, from the Rules tab).
  const canPropose = isMember && !community?.place;
  // The create flow links to #template-<id>: open Templates and scroll there.
  const [tab, setTab] = useState('variations');
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (!hash.startsWith('template-')) return;
    setTab('templates');
    window.setTimeout(() => document.getElementById(hash)?.scrollIntoView({ block: 'center' }), 50);
  }, [community?.id]);

  if (sessionStatus === 'loading' || isLoading) {
    return <div className="mx-auto max-w-4xl space-y-4 p-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-40 w-full" /></div>;
  }
  if (!community) {
    return (
      <div className="mx-auto max-w-4xl p-4 text-sm">
        <p className="font-medium">Community not found</p>
        <p className="text-muted-foreground">It may have been removed, or the link is wrong.</p>
        <Link className="text-primary underline" href="/communities">Back to communities</Link>
      </div>
    );
  }

  const proposeEntry = (entry: CatalogueEntry) => {
    if (!entry.ruleChange) return;
    propose.mutate({
      change: entry.ruleChange,
      title: `Adopt: ${entry.name}`,
      description: `From the ways-to-decide catalogue. ${entry.summary} Proposes: ${describeChange(entry.ruleChange)}.`,
      fromCatalogue: entry.id,
    });
  };
  const proposeTemplate = (t: StructureTemplate) => {
    if (!t.ruleChange) return;
    propose.mutate({
      change: t.ruleChange,
      title: `Adopt: ${t.name}`,
      description: `From the structure templates. ${t.summary} Proposes: ${describeChange(t.ruleChange)}.`,
      fromCatalogue: t.id,
    });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <Link href={`/communities/${id}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" aria-hidden="true" /> {community.name}
      </Link>
      <SectionHeader
        title="Ways to decide"
        description="Documented ways communities run themselves, with the evidence for and against each. Proposing one opens a rule-change proposal; nothing changes until the community votes it in."
      />
      {community.place && (
        <Callout tone="info" icon={Landmark} title={PLACE_GROUP_TITLE}>
          <p>This group speaks for everyone in {community.place.name}, so it runs the fixed place rulebook and its decisions are advisory. {PLACE_GROUP_RULES_NOTE} The catalogue below is for reference only.</p>
        </Callout>
      )}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="variations">Variations</TabsTrigger>
          <TabsTrigger value="templates">Templates</TabsTrigger>
          <TabsTrigger value="left-out">Left out</TabsTrigger>
        </TabsList>
        <TabsContent value="variations" className="space-y-6">
          {CATALOGUE_GROUPS.map((g) => {
            const entries = CATALOGUE.filter((e) => e.group === g.id);
            if (!entries.length) return null;
            return (
              <section key={g.id} className="space-y-2" aria-label={g.title}>
                <h2 className="text-base font-medium">{g.title}</h2>
                <ul className="space-y-3">
                  {entries.map((e) => (
                    <EntryCard key={e.id} entry={e} canPropose={canPropose}
                      onPropose={proposeEntry} pending={propose.isPending} />
                  ))}
                </ul>
              </section>
            );
          })}
        </TabsContent>
        <TabsContent value="templates" className="space-y-3">
          <ul className="space-y-3">
            {TEMPLATES.map((t) => (
              <TemplateCard key={t.id} template={t} canPropose={canPropose}
                onPropose={proposeTemplate} pending={propose.isPending} />
            ))}
          </ul>
        </TabsContent>
        <TabsContent value="left-out" className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Practices that were weighed and deliberately left out, so the list is a choice rather than an oversight.
          </p>
          <ul className="space-y-3">
            {LEFT_OUT.map((l) => (
              <li key={l.name} className="surface p-4 sm:p-5">
                <p className="font-medium">{l.name}</p>
                <p className="text-sm text-muted-foreground">{l.reason}</p>
              </li>
            ))}
          </ul>
        </TabsContent>
      </Tabs>
    </div>
  );
}
