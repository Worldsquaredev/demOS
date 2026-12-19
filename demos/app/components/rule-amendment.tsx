'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { useQuery } from '@tanstack/react-query';
import {
  resolveCommunityRules, RULE_SPECS, GUARDRAIL_NOTE,
  type CommunityRulebook, type RuleSpec, type ResolvedCommunityRules,
} from '@/lib/community-governance';
import { RoleEditor, POWER_LABELS, type RoleDraft, type RoleStub } from './role-editor';
import type { CommunityDetail } from './community/use-community';

const METHOD_LABELS: Record<string, string> = {
  lot: 'drawn by lot',
  election: 'elected',
  rotation: 'rotation',
};

const formatValue = (spec: RuleSpec, v: unknown) =>
  v === null || v === undefined ? 'not set'
    : spec.kind === 'bool' ? (v ? 'yes' : 'no')
    : String(v);

const parseInput = (spec: RuleSpec, raw: string): unknown => {
  if (spec.kind === 'bool') return raw === 'yes';
  if (spec.kind === 'enum') return raw;
  if (raw === '' && spec.nullable) return null;
  const n = Number(raw);
  return spec.kind === 'int' ? (Number.isInteger(n) ? n : NaN) : n;
};

const describeChange = (key: string, spec: RuleSpec, v: unknown) =>
  `${spec.label}: ${formatValue(spec, v)}`;

// A rule change follows the same process as any proposal: propose →
// discuss → seconds → a For/Against vote that needs the rule-change
// threshold to pass.
export function RuleAmendment({ community }: { community: CommunityDetail }) {
  const { data: session } = useSession();
  const userId = (session?.user as any)?.id ?? session?.user?.email;
  const router = useRouter();
  const resolved: ResolvedCommunityRules = resolveCommunityRules(
    community.memberCount, { ...(community.ruleOverrides ?? {}) }
  );
  const [edits, setEdits] = useState<Record<string, string>>({});
  // 5d: role payload edits ride inside the same rule-change proposal.
  const [roleAdds, setRoleAdds] = useState<RoleDraft[]>([]);
  const [roleGrants, setRoleGrants] = useState<Record<string, string[]>>({});
  const [roleRemoves, setRoleRemoves] = useState<string[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const existingRoles = useQuery<{ roles: RoleStub[] }>({
    queryKey: ['roles', community.id],
    queryFn: async () => {
      const res = await fetch(`/api/communities/${community.id}/roles`);
      if (!res.ok) throw new Error('Failed to load roles');
      return res.json();
    },
    enabled: !!userId && community.memberIds.includes(userId),
  });

  const isMember = !!userId && community.memberIds.includes(userId);

  const change = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(edits)) {
      const spec = RULE_SPECS[key];
      if (!spec || raw === '') continue;
      const v = parseInput(spec, raw);
      if (typeof v === 'number' && Number.isNaN(v)) continue;
      if (v !== (resolved as unknown as Record<string, unknown>)[key]) out[key] = v;
    }
    if (roleAdds.length) out.roles = roleAdds;
    const grants = Object.entries(roleGrants)
      .filter(([, ps]) => ps.length > 0)
      .map(([roleId, powers]) => ({ roleId, powers }));
    if (grants.length) out.powerGrants = grants;
    if (roleRemoves.length) out.roleRemovals = roleRemoves.map((roleId) => ({ roleId }));
    return out as CommunityRulebook;
  }, [edits, resolved, roleAdds, roleGrants, roleRemoves]);
  const changeCount = Object.keys(change).length + roleAdds.length
    + Object.values(roleGrants).filter((p) => p.length > 0).length + roleRemoves.length;

  const proposeMutation = useMutation({
    mutationFn: async (payload: { change: CommunityRulebook; title?: string; description?: string; fromCatalogue?: string; fromSuggestion?: string }) => {
      const res = await fetch(`/api/communities/${community.id}/rules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed');
      return res.json();
    },
    onSuccess: (proposal) => {
      toast({
        title: 'Rule change proposed',
        description: 'It needs discussion and seconds before members can vote on it.',
      });
      router.push(`/proposals/${proposal.id}`);
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  if (!isMember) return null;

  const submit = () => {
    if (changeCount === 0) return;
    const lines: string[] = Object.entries(change)
      .filter(([k]) => !['roles', 'powerGrants', 'roleRemovals'].includes(k))
      .map(([k, v]) => describeChange(k, RULE_SPECS[k], v));
    for (const r of roleAdds) {
      lines.push(`New role "${r.name}": ${r.seats} seat${r.seats === 1 ? '' : 's'}, ${METHOD_LABELS[r.method] ?? r.method}${r.powers.length ? `, powers: ${r.powers.map((p) => POWER_LABELS[p] ?? p).join(', ')}` : ''}`);
    }
    for (const [rid, ps] of Object.entries(roleGrants)) {
      if (ps.length) lines.push(`Give ${existingRoles.data?.roles.find((r) => r.roleId === rid)?.name ?? rid} the power to ${ps.map((p) => (POWER_LABELS[p] ?? p).toLowerCase()).join(', ')}`);
    }
    for (const rid of roleRemoves) {
      lines.push(`Remove the role ${existingRoles.data?.roles.find((r) => r.roleId === rid)?.name ?? rid}`);
    }
    proposeMutation.mutate({
      change,
      title: 'Amend community rules',
      description: `Proposed rule change: ${lines.join('; ')}.`,
    });
  };

  const inputClass = 'w-28 rounded-md border border-input bg-background px-2 py-1 text-sm';

  return (
    <div className="border-t pt-3 space-y-3">
      <p className="text-sm font-medium">Change our rules</p>
      <p className="text-xs text-muted-foreground">
        Leave a field as it is to keep the current value. Every change you make goes into one rule-change proposal.
      </p>
      <ul className="space-y-3">
        {Object.entries(RULE_SPECS).map(([key, spec]) => {
          const current = (resolved as unknown as Record<string, unknown>)[key];
          const edited = edits[key] !== undefined && edits[key] !== '' && edits[key] !== formatValue(spec, current);
          return (
            <li key={key} className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm">{spec.label}</span>
                {spec.kind === 'enum' ? (
                  <select
                    value={edits[key] ?? formatValue(spec, current)}
                    onChange={(e) => setEdits((s) => ({ ...s, [key]: e.target.value }))}
                    aria-label={spec.label}
                    className={inputClass}
                  >
                    {(spec.values ?? []).map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                ) : spec.kind === 'bool' ? (
                  <select
                    value={edits[key] ?? formatValue(spec, current)}
                    onChange={(e) => setEdits((s) => ({ ...s, [key]: e.target.value }))}
                    aria-label={spec.label}
                    className={inputClass}
                  >
                    <option value="yes">yes</option>
                    <option value="no">no</option>
                  </select>
                ) : (
                  <input
                    type="number"
                    min={spec.min}
                    max={spec.max}
                    value={edits[key] ?? ''}
                    placeholder={formatValue(spec, current)}
                    onChange={(e) => setEdits((s) => ({ ...s, [key]: e.target.value }))}
                    aria-label={spec.label}
                    className={inputClass}
                  />
                )}
                {edited && <span className="text-xs text-muted-foreground">(now: {formatValue(spec, current)})</span>}
              </div>
              <p className="text-xs text-muted-foreground">
                {spec.help}
                {spec.min !== undefined || spec.max !== undefined
                  ? ` Allowed: ${spec.min ?? 'any'} to ${spec.max ?? 'any'}.`
                  : ''}
                {spec.guardrail ? ` ${GUARDRAIL_NOTE[spec.guardrail]}` : ''}
              </p>
            </li>
          );
        })}
      </ul>
      <RoleEditor
        roles={existingRoles.data?.roles ?? []}
        roleAdds={roleAdds} setRoleAdds={setRoleAdds}
        roleGrants={roleGrants} setRoleGrants={setRoleGrants}
        roleRemoves={roleRemoves} setRoleRemoves={setRoleRemoves}
        addOpen={addOpen} setAddOpen={setAddOpen}
      />
      <div className="flex items-center gap-3">
        <Button
          size="sm" variant="outline"
          disabled={changeCount === 0 || proposeMutation.isPending}
          onClick={submit}
        >
          {proposeMutation.isPending ? 'Proposing…' : `Propose rule change${changeCount ? ` (${changeCount})` : ''}`}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Rule changes follow the same proposal process as everything else: members discuss and second the proposal,
        then the community votes. The change is adopted only if the rule-change threshold of valid ballots are For.
      </p>
    </div>
  );
}
