import { cacheDisplayName } from '../account';
import { writeRecord } from '../write';
import { ApiError, me, memberOf, uuid, view } from './common';
import { getCommunity, type CommunityDetail } from './communities';
import { createProposal, getProposal } from './proposals';
import { RULE_SPECS, GUARDRAIL_NOTE, type CommunityRulebook } from '../../vendor/core/records/rules';
import { checkRulebook } from '../../vendor/core/records/guardrails';

export async function myProfile(): Promise<{ accountId: string; name: string; bio: string }> {
  const accountId = me();
  if (!accountId) throw new ApiError('device-locked');
  const record = await view().head('profile', accountId);
  return { accountId, name: record?.data.name ?? '', bio: record?.data.bio ?? '' };
}

export async function saveProfile(name: string, bio: string): Promise<void> {
  const accountId = me();
  if (!accountId) throw new ApiError('device-locked');
  // The profile record itself requires a non-empty name — a blank
  // nickname is only meaningful before a profile exists (setup writes
  // the generated name instead), so edits keep the old contract.
  if (!name.trim() || name.trim().length > 80 || bio.length > 500) throw new ApiError('invalid', 'Use a name of 1–80 characters and a bio of up to 500.');
  const previous = await view().head('profile', accountId);
  await writeRecord({ ...previous?.data, type: 'profile', id: accountId, name: name.trim(), bio }, { previousCid: previous?.cid });
  await cacheDisplayName(name.trim());
}

export async function requireCommunityMember(communityId: string) {
  const accountId = me();
  if (!accountId) throw new ApiError('device-locked');
  const v = view();
  if (!(await memberOf(v, communityId, accountId))) throw new ApiError('members-only');
  return { accountId, v };
}

export async function leaveCommunity(communityId: string): Promise<void> {
  const { accountId, v } = await requireCommunityMember(communityId);
  if (communityId === 'global') throw new ApiError('invalid', 'Membership in Global is automatic.');
  const previous = await v.head('membership', `${communityId}|${accountId}`);
  await writeRecord({ type: 'membership', id: `${communityId}|${accountId}`, communityId, accountId, status: 'left' }, { previousCid: previous?.cid });
}

/** The creator deletes a group nobody else ever joined (owner, 2026-12-21);
 *  the engine refuses it otherwise ('has-members'). */
export async function deleteCommunity(communityId: string): Promise<void> {
  const { v } = await requireCommunityMember(communityId);
  const previous = await v.head('community', communityId);
  if (!previous) throw new ApiError('not-found');
  await writeRecord({ ...previous.data, closed: 'deleted' }, { previousCid: previous.cid });
}

export async function updateCommunity(communityId: string, name: string, description: string): Promise<CommunityDetail> {
  const { v } = await requireCommunityMember(communityId);
  const previous = await v.head('community', communityId);
  if (!previous) throw new ApiError('invalid', 'Community not found.');
  if (name.trim().length < 3 || name.trim().length > 100 || description.length > 1000) throw new ApiError('invalid', 'Use a name of 3–100 characters and a description of up to 1,000.');
  await writeRecord({ ...previous.data, name: name.trim(), description: description.trim() }, { previousCid: previous.cid });
  return getCommunity(communityId);
}

export async function communityInvites(communityId: string): Promise<{ accountId: string; active: boolean }[]> {
  const { v } = await requireCommunityMember(communityId);
  return (await v.heads('invite', d => d.communityId === communityId)).map(r => ({ accountId: r.data.inviteeId, active: r.data.status === 'active' }));
}

export async function setCommunityInvite(communityId: string, inviteeId: string, active: boolean): Promise<void> {
  const { v } = await requireCommunityMember(communityId);
  if (communityId === 'global') throw new ApiError('invalid', 'Global membership is automatic.');
  if (!inviteeId.startsWith('did:demos:') || inviteeId.length > 200) throw new ApiError('invalid', 'Enter a demOS account ID.');
  const id = `${communityId}|${inviteeId}`;
  const previous = await v.head('invite', id);
  await writeRecord({ type: 'invite', id, communityId, inviteeId, status: active ? 'active' : 'revoked' }, { previousCid: previous?.cid });
}

export const RULE_FIELDS = Object.fromEntries(
  Object.entries(RULE_SPECS).map(([key, spec]) => [key, [spec.min ?? -Infinity, spec.max ?? Infinity]]),
) as Record<string, readonly [number, number]>;
export type RuleField = keyof typeof RULE_SPECS;

export interface RuleChangeOptions {
  title?: string;
  description?: string;
  fromCatalogue?: string;
  fromSuggestion?: string;
}

export async function proposeRuleChange(
  communityId: string,
  change: CommunityRulebook,
  opts: RuleChangeOptions = {},
) {
  await requireCommunityMember(communityId);
  const entries = Object.entries(change);
  const violations = checkRulebook(change);
  if (!entries.length || violations.length) {
    const v = violations[0];
    throw new ApiError('invalid', v?.key
      ? `${v.key}: ${GUARDRAIL_NOTE[v.guardrail] ?? 'Outside its allowed range.'}`
      : 'Choose at least one rule change within its allowed range.');
  }
  const description = opts.description ?? entries.map(([key, value]) => `${RULE_SPECS[key]?.label ?? key}: ${typeof value === 'boolean' ? (value ? 'yes' : 'no') : String(value)}`).join('; ');
  const proposal = await createProposal(communityId, { title: opts.title ?? 'Amend community rules', description, status: 'draft',
    sections: [{ title: 'Proposed change', content: `${description}\n\nThis must gather seconds, complete discussion and pass the community’s rule-change vote. Nothing changes immediately.` }] });
  const previous = await view().head('proposal', proposal.id);
  await writeRecord({
    ...previous!.data, ruleChange: change, ruleProposal: change, status: 'published', publishedAt: new Date().toISOString(),
    ...(opts.fromCatalogue ? { fromCatalogue: opts.fromCatalogue } : {}),
    ...(opts.fromSuggestion ? { fromSuggestion: opts.fromSuggestion } : {}),
  }, { previousCid: previous!.cid });
  return getProposal(proposal.id);
}

export type ResourceKind = 'document' | 'event';
export interface CommunityResource {
  id: string; title: string; body?: string; description?: string; url?: string; link?: string;
  startDate?: string; endDate?: string; ownerId?: string; mine: boolean;
}
export interface ResourceInput { title: string; body?: string; url?: string; description?: string; link?: string; startDate?: string; endDate?: string }

function checkLink(link?: string) {
  if (!link) return;
  try {
    const u = new URL(link);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || link.length > 2000) throw new Error();
  } catch { throw new ApiError('invalid', 'Use an HTTP(S) link without credentials.'); }
}

export async function communityResources(communityId: string, kind: ResourceKind): Promise<CommunityResource[]> {
  const { accountId, v } = await requireCommunityMember(communityId);
  const records = await v.heads(kind, d => d.communityId === communityId && d.status !== 'deleted');
  return records.map(r => ({ ...r.data, id: r.data.id, title: r.data.title, startDate: r.data.startDate ?? r.data.start,
    endDate: r.data.endDate ?? r.data.end, mine: r.data.ownerId === accountId } as CommunityResource))
    .sort((a, b) => kind === 'event' ? Date.parse(a.startDate ?? '') - Date.parse(b.startDate ?? '') : a.title.localeCompare(b.title));
}

export async function saveCommunityResource(communityId: string, kind: ResourceKind, input: ResourceInput, id?: string): Promise<string> {
  const { accountId, v } = await requireCommunityMember(communityId);
  const previous = id ? await v.head(kind, id) : undefined;
  if (id && (!previous || previous.data.communityId !== communityId)) throw new ApiError('not-found');
  if (previous && previous.data.ownerId !== accountId) throw new ApiError('invalid', 'Only the author can edit this record.');
  if (input.title.trim().length < 3 || input.title.length > 200 || (input.body?.length ?? 0) > 20000 || (input.description?.length ?? 0) > 2000) {
    throw new ApiError('invalid', 'Use a title of 3–200 characters, document text up to 20,000, or meeting description up to 2,000.');
  }
  checkLink(input.url); checkLink(input.link);
  const start = Date.parse(input.startDate ?? ''), end = Date.parse(input.endDate ?? input.startDate ?? '');
  if (kind === 'event' && (!Number.isFinite(start) || !Number.isFinite(end) || end < start)) throw new ApiError('invalid', 'Choose valid meeting dates with the end at or after its start.');
  const recordId = id ?? uuid();
  await writeRecord({ ...previous?.data, ...input, type: kind, id: recordId, communityId, title: input.title.trim(),
    ...(kind === 'event' ? { startDate: new Date(start).toISOString(), endDate: new Date(end).toISOString(), start: new Date(start).toISOString(), end: new Date(end).toISOString() } : {}),
  }, { previousCid: previous?.cid });
  return recordId;
}

/** 5h: the member's real-name share inside one private community. */
export async function myRealName(communityId: string): Promise<{ name: string; withdrawn: boolean } | null> {
  const accountId = me();
  if (!accountId) throw new ApiError('device-locked');
  const head = await view().head('real-name', `real-name|${communityId}|${accountId}`).catch(() => undefined);
  if (!head) return null;
  return { name: head.data.name ?? '', withdrawn: head.data.withdrawn === true };
}

export async function setRealName(communityId: string, name: string): Promise<void> {
  const accountId = me();
  if (!accountId) throw new ApiError('device-locked');
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80) throw new ApiError('invalid', 'Use a name of 1–80 characters.');
  const previous = await view().head('real-name', `real-name|${communityId}|${accountId}`).catch(() => undefined);
  await writeRecord({
    type: 'real-name', id: `real-name|${communityId}|${accountId}`,
    communityId, name: trimmed,
  }, { previousCid: previous?.cid });
}

export async function withdrawRealName(communityId: string): Promise<void> {
  const accountId = me();
  if (!accountId) throw new ApiError('device-locked');
  const previous = await view().head('real-name', `real-name|${communityId}|${accountId}`).catch(() => undefined);
  if (!previous) return;
  await writeRecord({
    type: 'real-name', id: `real-name|${communityId}|${accountId}`,
    communityId, name: previous.data.name, withdrawn: true,
  }, { previousCid: previous.cid });
}

/** Advisory only: does this nickname collide with another known member
 *  of the caller's communities? */
export async function nicknameCollision(name: string): Promise<boolean> {
  const accountId = me();
  if (!accountId) throw new ApiError('device-locked');
  const { nameKey } =
    require('../../vendor/core/identity/names') as typeof import('../../vendor/core/identity/names');
  const { membersOf } =
    require('../../vendor/core/records/views') as typeof import('../../vendor/core/records/views');
  const key = nameKey(name);
  const v = view();
  const memberships = await v.heads('membership',
    (d: any) => d.accountId === accountId && d.status === 'joined');
  const others = new Set<string>();
  for (const m of memberships) {
    for (const id of (await membersOf(v as any, m.data.communityId)).keys()) {
      if (id !== accountId) others.add(id);
    }
  }
  for (const id of others) {
    const n = (await v.head('profile', id).catch(() => undefined))?.data?.name;
    if (typeof n === 'string' && n.trim() && nameKey(n.trim()) === key) return true;
  }
  return false;
}
