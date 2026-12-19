import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { proposeRuleChange } from '../node/api/workspace';
import { getCommunity, type CommunityDetail } from '../node/api';
import { RULE_SPECS, type CommunityRulebook } from '../vendor/core/records/rules';
import {
  CATALOGUE, CATALOGUE_GROUPS, LEFT_OUT, adoptable, type CatalogueEntry,
} from '../vendor/core/governance/catalogue';
import { TEMPLATES, adoptableTemplate, type StructureTemplate } from '../vendor/core/governance/templates';
import { Btn, Callout, Card, Loading, Txt } from '../ui';
import { useNav } from '../nav';

/** Short grade shown on the collapsed card; the full label is in the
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

function EvidenceBlock({ grade, evidence, whoUses, benefits, drawbacks }: {
  grade: string; evidence: string; whoUses: string;
  benefits: string[]; drawbacks: string[];
}) {
  return <View style={{ gap: 4 }}>
    <Txt variant="p">Who uses it: {whoUses}</Txt>
    <Txt variant="p">{GRADE_LABEL[grade] ?? `Evidence grade ${grade}`}. {evidence}</Txt>
    <Txt variant="p">Benefits</Txt>
    {benefits.map(b => <Txt key={b} variant="note">• {b}</Txt>)}
    <Txt variant="p">Drawbacks</Txt>
    {drawbacks.map(d => <Txt key={d} variant="note">• {d}</Txt>)}
  </View>;
}

function EntryCard({ entry, member, busy, onPropose }: {
  entry: CatalogueEntry; member: boolean; busy: boolean;
  onPropose: (entry: CatalogueEntry) => void;
}) {
  const ok = adoptable(entry);
  const [open, setOpen] = useState(false);
  return <Card>
    <Txt variant="h2">{entry.name}</Txt>
    <Txt variant="p">{entry.summary}</Txt>
    <Txt variant="note">{GRADE_SHORT[entry.evidenceGrade] ?? `Evidence grade ${entry.evidenceGrade}`}</Txt>
    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
      <Btn label={open ? 'Hide details' : 'Details'} variant="ghost" expanded={open}
        onPress={() => setOpen(o => !o)} />
      {member && (ok
        ? <Btn label="Propose this" variant="secondary" disabled={busy || !entry.ruleChange}
            onPress={() => onPropose(entry)} />
        : <Txt variant="note">Arrives with a later part of 0.1.6</Txt>)}
    </View>
    {open && <>
      <EvidenceBlock grade={entry.evidenceGrade} evidence={entry.evidence} whoUses={entry.whoUses}
        benefits={entry.benefits} drawbacks={entry.drawbacks} />
      {entry.ruleChange && <Txt variant="note">Proposes: {describeChange(entry.ruleChange)}.</Txt>}
    </>}
  </Card>;
}

function TemplateCard({ template, member, busy, onPropose }: {
  template: StructureTemplate; member: boolean; busy: boolean;
  onPropose: (template: StructureTemplate) => void;
}) {
  const ok = adoptableTemplate(template);
  const [open, setOpen] = useState(false);
  return <Card>
    <Txt variant="h2">{template.name}</Txt>
    <Txt variant="p">{template.summary}</Txt>
    <Txt variant="note">{GRADE_SHORT[template.evidenceGrade] ?? `Evidence grade ${template.evidenceGrade}`}</Txt>
    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
      <Btn label={open ? 'Hide details' : 'Details'} variant="ghost" expanded={open}
        onPress={() => setOpen(o => !o)} />
      {member && (ok
        ? <Btn label="Propose this" variant="secondary" disabled={busy || !template.ruleChange}
            onPress={() => onPropose(template)} />
        : <Txt variant="note">Arrives with a later part of 0.1.6</Txt>)}
    </View>
    {open && <>
      <Txt variant="p">For: {template.forWhom}</Txt>
      <Txt variant="p">{GRADE_LABEL[template.evidenceGrade] ?? `Evidence grade ${template.evidenceGrade}`}. {template.evidence}</Txt>
      {template.roles.length > 0 && <>
        <Txt variant="p">Roles</Txt>
        {template.roles.map(r => <Txt key={r} variant="note">• {r}</Txt>)}
      </>}
      {template.ruleChange && <Txt variant="note">Proposes: {describeChange(template.ruleChange)}.</Txt>}
    </>}
  </Card>;
}

export function GovernanceScreen({ communityId }: { communityId: string }) {
  const nav = useNav();
  const [community, setCommunity] = useState<CommunityDetail | null>(null);
  const [tab, setTab] = useState<'variations' | 'templates' | 'left-out'>('variations');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => { setCommunity(await getCommunity(communityId)); }, [communityId]);
  useEffect(() => { void load().catch(e => setError(e instanceof Error ? e.message : String(e))); }, [load]);
  // Round three: nothing in the catalogue can be proposed in a place group
  // (its rulebook is fixed), so it is shown for reference only.
  const member = (community?.myRole === 'member' || community?.myRole === 'owner') && !community?.place;

  const propose = async (entry: CatalogueEntry | StructureTemplate) => {
    if (!entry.ruleChange) return;
    setBusy(true); setError('');
    try {
      const proposal = await proposeRuleChange(communityId, entry.ruleChange, {
        title: `Adopt: ${entry.name}`,
        description: `From the ways-to-decide catalogue. ${entry.summary} Proposes: ${describeChange(entry.ruleChange)}.`,
        fromCatalogue: entry.id,
      });
      nav.replace('proposal', { id: proposal.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!community) return error ? <Callout tone="warning" title="Community">{error}</Callout> : <Loading label="Loading community" />;
  return <View>
    {!!error && <Callout tone="warning" title="Ways to decide">{error}</Callout>}
    {!!community.place && (
      <Callout tone="info" title="Place group · advisory">
        {`This group speaks for everyone in ${community.place.name}, so it runs the fixed place rulebook and its decisions are advisory. Only the reminder settings can be changed, and no role can be given powers. The catalogue below is for reference only.`}
      </Callout>
    )}
    <Txt variant="note">Documented ways communities run themselves, with the evidence for and against each. Proposing one opens a rule-change proposal; nothing changes until the community votes it in.</Txt>
    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
      <Btn label="Variations" variant={tab === 'variations' ? 'primary' : 'secondary'} onPress={() => setTab('variations')} />
      <Btn label="Templates" variant={tab === 'templates' ? 'primary' : 'secondary'} onPress={() => setTab('templates')} />
      <Btn label="Left out" variant={tab === 'left-out' ? 'primary' : 'secondary'} onPress={() => setTab('left-out')} />
    </View>
    {tab === 'variations' && CATALOGUE_GROUPS.map(g => {
      const entries = CATALOGUE.filter(e => e.group === g.id);
      if (!entries.length) return null;
      return <View key={g.id} style={{ gap: 8 }}>
        <Txt variant="h2">{g.title}</Txt>
        {entries.map(e => (
          <EntryCard key={e.id} entry={e} member={member} busy={busy}
            onPropose={(en) => void propose(en)} />
        ))}
      </View>;
    })}
    {tab === 'templates' && <View style={{ gap: 8 }}>
      {TEMPLATES.map(t => (
        <TemplateCard key={t.id} template={t} member={member} busy={busy}
          onPropose={(tp) => void propose(tp)} />
      ))}
    </View>}
    {tab === 'left-out' && <View style={{ gap: 8 }}>
      <Txt variant="note">Practices that were weighed and deliberately left out, so the list is a choice rather than an oversight.</Txt>
      {LEFT_OUT.map(l => <Card key={l.name}>
        <Txt variant="h2">{l.name}</Txt>
        <Txt variant="p">{l.reason}</Txt>
      </Card>)}
    </View>}
  </View>;
}
