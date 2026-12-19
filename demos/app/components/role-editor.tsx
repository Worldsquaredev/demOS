'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** The six grantable powers in plain words (5d, governance.md 5.8). */
export const POWER_LABELS: Record<string, string> = {
  admit: 'Admit new members',
  profile: 'Edit the community profile',
  documents: 'Manage documents',
  submit: 'Send submissions to the parent community',
  pin: 'Pin posts at the top of the feed',
  'open-selection': 'Open a selection outside the schedule',
};
const METHOD_LABELS: Record<string, string> = {
  lot: 'Drawn by lot',
  election: 'Elected',
  rotation: 'Rotation',
};
const POOL_LABELS: Record<string, string> = {
  all: 'Any member can be drawn',
  volunteers: 'Only volunteers',
};

export interface RoleDraft {
  roleId: string; name: string; purpose: string; seats: number;
  termDays?: number; method: string; pool: string; powers: string[]; mandate?: string;
}
export interface RoleStub { roleId: string; name: string; powers: string[] }

/** 5d: Add a role / give a role a power / remove a role, inside the
 *  same rule-change proposal. Limits mirror the engine's guardrails:
 *  1 to 15 seats, terms 30 to 730 days, powers only from the six. */
export function RoleEditor({ roles, roleAdds, setRoleAdds, roleGrants, setRoleGrants, roleRemoves, setRoleRemoves, addOpen, setAddOpen }: {
  roles: RoleStub[];
  roleAdds: RoleDraft[]; setRoleAdds: (r: RoleDraft[]) => void;
  roleGrants: Record<string, string[]>; setRoleGrants: (g: Record<string, string[]>) => void;
  roleRemoves: string[]; setRoleRemoves: (r: string[]) => void;
  addOpen: boolean; setAddOpen: (b: boolean) => void;
}) {
  const [draft, setDraft] = useState<RoleDraft>({
    roleId: '', name: '', purpose: '', seats: 1, method: 'lot', pool: 'all', powers: [],
  });
  const inputClass = 'rounded-md border border-input bg-background px-2 py-1 text-sm';
  const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const add = () => {
    const roleId = slug(draft.name);
    if (!roleId || !draft.name.trim() || !draft.purpose.trim()) return;
    setRoleAdds([...roleAdds, { ...draft, roleId, name: draft.name.trim(), purpose: draft.purpose.trim() }]);
    setDraft({ roleId: '', name: '', purpose: '', seats: 1, method: 'lot', pool: 'all', powers: [] });
    setAddOpen(false);
  };
  const invalid = !draft.name.trim() || !draft.purpose.trim()
    || draft.seats < 1 || draft.seats > 15
    || (draft.termDays !== undefined && (draft.termDays < 30 || draft.termDays > 730));
  return (
    <div className="space-y-3 border-t pt-3">
      <p className="text-sm font-medium">Roles in this change</p>
      {roleAdds.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border p-2 text-sm">
          <span className="font-medium">{r.name}</span>
          <span className="text-xs text-muted-foreground">
            {r.seats} seat{r.seats === 1 ? '' : 's'} · {METHOD_LABELS[r.method] ?? r.method} · {POOL_LABELS[r.pool] ?? r.pool}
            {r.powers.length ? ` · ${r.powers.map((p) => POWER_LABELS[p] ?? p).join(', ')}` : ''}
          </span>
          <Button size="sm" variant="ghost" className="h-6 px-2 text-xs"
            onClick={() => setRoleAdds(roleAdds.filter((_, j) => j !== i))}>Remove</Button>
        </div>
      ))}
      {roles.map((r) => {
        const grants = new Set(roleGrants[r.roleId] ?? []);
        const removed = roleRemoves.includes(r.roleId);
        return (
          <div key={r.roleId} className="space-y-1 rounded-xl border p-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{r.name}</span>
              {removed ? (
                <>
                  <span className="text-xs font-medium text-destructive">Will be removed</span>
                  <Button size="sm" variant="ghost" className="h-6 px-2 text-xs"
                    onClick={() => setRoleRemoves(roleRemoves.filter((x) => x !== r.roleId))}>Keep it</Button>
                </>
              ) : (
                <Button size="sm" variant="ghost" className="h-6 px-2 text-xs"
                  onClick={() => setRoleRemoves([...roleRemoves, r.roleId])}>
                  Remove this role
                </Button>
              )}
            </div>
            {!removed && (
              <div className="flex flex-wrap gap-3">
                {Object.entries(POWER_LABELS).map(([pid, label]) => {
                  const held = r.powers.includes(pid);
                  return (
                    <label key={pid} className="flex items-center gap-1 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        disabled={held}
                        checked={held || grants.has(pid)}
                        onChange={(e) => {
                          const cur = new Set(roleGrants[r.roleId] ?? []);
                          if (e.target.checked) cur.add(pid); else cur.delete(pid);
                          setRoleGrants({ ...roleGrants, [r.roleId]: [...cur] });
                        }}
                      />
                      {held ? `${label} (already has it)` : label}
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {addOpen ? (
        <div className="space-y-2 rounded-xl border p-3 text-sm">
          <div className="flex flex-wrap gap-2">
            <input aria-label="Role name" placeholder="Name (for example Facilitator)" className={inputClass}
              value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <input aria-label="Purpose" placeholder="What the role is for" className={`${inputClass} min-w-56`}
              value={draft.purpose} onChange={(e) => setDraft({ ...draft, purpose: e.target.value })} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs">Seats
              <input type="number" min={1} max={15} className={`${inputClass} ml-1 w-16`}
                value={draft.seats} onChange={(e) => setDraft({ ...draft, seats: Number(e.target.value) })} />
            </label>
            <label className="text-xs">Term in days (optional)
              <input type="number" min={30} max={730} className={`${inputClass} ml-1 w-20`}
                value={draft.termDays ?? ''} placeholder="default"
                onChange={(e) => setDraft({ ...draft, termDays: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </label>
            <select aria-label="How the role is filled" className={inputClass}
              value={draft.method} onChange={(e) => setDraft({ ...draft, method: e.target.value })}>
              {Object.entries(METHOD_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <select aria-label="Who can hold it" className={inputClass}
              value={draft.pool} onChange={(e) => setDraft({ ...draft, pool: e.target.value })}>
              {Object.entries(POOL_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap gap-3">
            {Object.entries(POWER_LABELS).map(([pid, label]) => (
              <label key={pid} className="flex items-center gap-1 text-xs text-muted-foreground">
                <input type="checkbox" checked={draft.powers.includes(pid)}
                  onChange={(e) => setDraft({
                    ...draft,
                    powers: e.target.checked ? [...draft.powers, pid] : draft.powers.filter((p) => p !== pid),
                  })} />
                {label}
              </label>
            ))}
          </div>
          <input aria-label="Mandate (optional)" placeholder="Mandate: what the role must do (optional)" className={`${inputClass} w-full`}
            value={draft.mandate ?? ''} onChange={(e) => setDraft({ ...draft, mandate: e.target.value || undefined })} />
          <div className="flex gap-2">
            <Button size="sm" disabled={invalid} onClick={add}>Add this role</Button>
            <Button size="sm" variant="ghost" onClick={() => setAddOpen(false)}>Cancel</Button>
          </div>
          {invalid && (
            <p className="text-xs text-muted-foreground">
              A role needs a name, a purpose, 1 to 15 seats and a term of 30 to 730 days (or the default).
            </p>
          )}
        </div>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setAddOpen(true)}>Add a role</Button>
      )}
    </div>
  );
}
