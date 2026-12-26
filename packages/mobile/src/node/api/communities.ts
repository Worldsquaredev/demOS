/**
 * Communities — semantics of demos/app/api/communities (GET/POST),
 * api/communities/[id] (GET) and api/communities/[id]/join (POST) over
 * hybrid-storage-community.ts: identity lives in the `community` record,
 * membership in per-account `membership` entries (`communityId|accountId`),
 * and invites in `invite` entries. Writes go through write.ts, so the
 * shared engine decides (e.g. 'invite-required' for private communities).
 */
import { communityClosed } from '../../vendor/core/records/closed';
import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import type { SignedObject } from '../../vendor/hybrid/storage/types';
import { membersOf, effectiveRules, entryHead, placeOf, type PlaceStatus } from '../../vendor/core/records/views';
import { NEW_COMMUNITY_RULES, PLACE_RULES, placeAdvisoryNotice, type ResolvedCommunityRules } from '../../vendor/core/records/rules';
import { communityLinks, type CommunityLinks } from '../../vendor/core/governance/links';
import { writeRecord, RecordRejected } from '../write';
import { ApiError, me, profileName, view } from './common';

/** Name comparison for "already taken": case and spacing don't count. */
const normalizeName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/** Web constants, verbatim (app/lib/hybrid-storage-community.ts). */
export const GLOBAL_COMMUNITY_ID = 'global';
export const GLOBAL_COMMUNITY_NAME = 'Global';
export const GLOBAL_COMMUNITY_DESCRIPTION =
  'A space to learn about each other, ask questions and gauge global support.';

export type CommunityRole = 'owner' | 'member' | 'invited' | null;

export interface CommunitySummary {
  id: string;
  name: string;
  description: string;
  public: boolean;
  /** The global community is virtual (ADR 040): no community record,
      implicit membership, nothing to join or leave. */
  virtual?: boolean;
  myRole: CommunityRole;
  /** null when hidden: private communities show counts to members only. */
  memberCount: number | null;
  createdAt?: string;
}

export interface CommunityMember {
  accountId: string;
  name: string | null;
  role: 'owner' | 'member';
  /** Envelope timestamp of the first 'joined' version (ms). */
  joinedAt: number;
}

export interface CommunityDetail extends CommunitySummary {
  rules: ResolvedCommunityRules | null;
  /** Round three (ADR 079): set for a place group (advisory, fixed rules). */
  place: (PlaceStatus & { notice: string }) | null;
  /** null when the list is hidden (private community, not a member). */
  members: CommunityMember[] | null;
  /** Exterior comms links; withheld from outsiders of a private community. */
  links?: CommunityLinks;
  /** 'archived': read-only (owner, 2026-12-21). */
  closed?: 'archived' | null;
  /** The creator may delete the group while nobody else ever joined. */
  canDelete?: boolean;
}

async function summarize(
  c: SignedObject<any>, members: Map<string, number>, my: string | null,
): Promise<CommunitySummary> {
  const d = c.data;
  const isPublic = d.visibility !== 'private';
  const isMine = !!my && members.has(my);
  let myRole: CommunityRole = null;
  if (isMine) myRole = d.ownerId === my ? 'owner' : 'member';
  else if (my) {
    const inv = await entryHead(view(), 'invite', d.id, my).catch(() => undefined);
    if (inv?.data?.status === 'active') myRole = 'invited';
  }
  return {
    id: d.id,
    name: typeof d.name === 'string' ? d.name : d.id,
    description: typeof d.description === 'string' ? d.description : '',
    public: isPublic,
    myRole,
    memberCount: isPublic || isMine ? members.size : null,
    createdAt: d.createdAt,
  };
}

/**
 * Communities this account belongs to or is invited to, plus public
 * communities it could join. Private communities with no membership and
 * no active invite are omitted — they cannot be joined from here.
 * Sorted: mine first (by name), then the rest newest first (web order).
 */
/** The virtual global community (ADR 021/040): every known account is a
 *  member — the member count is the accounts this device has seen. */
async function globalSummary(v: ReturnType<typeof view>, my: string | null): Promise<CommunitySummary> {
  const members = await membersOf(v, GLOBAL_COMMUNITY_ID);
  return {
    id: GLOBAL_COMMUNITY_ID,
    name: GLOBAL_COMMUNITY_NAME,
    description: GLOBAL_COMMUNITY_DESCRIPTION,
    public: true,
    virtual: true,
    myRole: my ? 'member' : null,
    memberCount: members.size,
  };
}

export async function listCommunities(): Promise<CommunitySummary[]> {
  const v = view();
  const my = me();
  const all = await v.heads('community');
  const withMembers = new Set(
    (await v.heads('membership')).map((m) => m.data?.communityId as string));
  const out: CommunitySummary[] = [];
  for (const c of all) {
    // A deleted group is gone for everyone (owner, 2026-12-21).
    if (!c.data?.id || c.data.closed === 'deleted') continue;
    const members = withMembers.has(c.data.id)
      ? await membersOf(v, c.data.id) : new Map<string, number>();
    const s = await summarize(c, members, my);
    if (!s.public && s.myRole === null) continue;
    out.push(s);
  }
  const mine = (s: CommunitySummary) => s.myRole === 'owner' || s.myRole === 'member';
  const global = await globalSummary(v, my);
  return [global, ...out.sort((a, b) => {
    if (mine(a) !== mine(b)) return mine(a) ? -1 : 1;
    if (mine(a)) return a.name.localeCompare(b.name);
    return (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0);
  })];
}

/** Community detail. The member list of a private community is only
 *  returned to its members. */
export async function getCommunity(id: string): Promise<CommunityDetail> {
  const v = view();
  // The virtual global community: every known account is a member; the
  // member list is the accounts this device has seen (honest subset of
  // "everyone").
  if (id === GLOBAL_COMMUNITY_ID) {
    const my = me();
    const s = await globalSummary(v, my);
    const members = await membersOf(v, id);
    const list: CommunityMember[] = [];
    for (const [accountId, joinedAt] of members) {
      list.push({
        accountId,
        name: await profileName(v, accountId),
        role: 'member',
        joinedAt,
      });
    }
    list.sort((a, b) => a.joinedAt - b.joinedAt);
    const rules = await effectiveRules(v, id).catch(() => null);
    const place = await placeOf(v, id).catch(() => null);
    return { ...s, rules, members: list, place: place ? { ...place, notice: placeAdvisoryNotice(place.name) } : null };
  }
  const c = await v.head('community', id);
  if (!c || c.data?.closed === 'deleted') throw new ApiError('not-found');
  const my = me();
  const members = await membersOf(v, id);
  const s = await summarize(c, members, my);
  const showMembers = s.public || s.myRole === 'owner' || s.myRole === 'member';
  let list: CommunityMember[] | null = null;
  if (showMembers) {
    list = [];
    for (const [accountId, joinedAt] of members) {
      list.push({
        accountId,
        name: await profileName(v, accountId),
        role: c.data.ownerId === accountId ? 'owner' : 'member',
        joinedAt,
      });
    }
    list.sort((a, b) => (a.role === b.role ? a.joinedAt - b.joinedAt : a.role === 'owner' ? -1 : 1));
  }
  const rules = await effectiveRules(v, id).catch(() => null);
  const place = await placeOf(v, id).catch(() => null);
  const links = showMembers ? await communityLinks(v, id).catch(() => undefined) : undefined;
  const closed = (await communityClosed(v, id).catch(() => null)) === 'archived' ? 'archived' as const : null;
  const canDelete = !!my && c.data.ownerId === my &&
    (await v.heads('membership', (m) => m.communityId === id && m.accountId !== my)).length === 0;
  return { ...s, rules, members: list, links, place: place ? { ...place, notice: placeAdvisoryNotice(place.name) } : null, closed, canDelete };
}

/**
 * Join — writes this account's `membership` entry (status 'joined'),
 * exactly like communityStorage.join. Open (public) communities accept
 * it directly; private ones need an active invite or the engine rejects
 * with 'invite-required'. A rejoin after leaving extends the same entry.
 */
export async function joinCommunity(id: string): Promise<CommunityDetail> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  // Membership in the global community is implicit — the engine rejects
  // join records for it with the same reason.
  if (id === GLOBAL_COMMUNITY_ID) throw new ApiError('rejected', 'global-join-implicit');
  const v = view();
  const c = await v.head('community', id);
  if (!c) throw new ApiError('not-found');
  const members = await membersOf(v, id);
  if (members.has(my)) return getCommunity(id);
  const prev = await v.head('membership', `${id}|${my}`);
  try {
    await writeRecord({
      type: 'membership', id: `${id}|${my}`, communityId: id,
      accountId: my, status: 'joined',
    }, { previousCid: prev?.cid });
  } catch (e) {
    if (e instanceof RecordRejected) {
      throw new ApiError(e.reason === 'device-locked' ? 'device-locked' : 'rejected', e.reason);
    }
    throw e;
  }
  return getCommunity(id);
}

function uuidv4(): string {
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Create — port of POST /api/communities: name 3–100 chars, description
 * ≤1000, normalized-name dedupe (409 → 'name-taken' with the existing
 * community), then the `community` record and the owner's membership.
 * For a private community write.ts issues the first community-key on
 * the owner's node (maybeRekeyAfterWrite), so later records are sealed.
 */
export async function createCommunity(
  name: string, description = '',
  opts: { visibility?: 'public' | 'private'; place?: { name: string } } = {},
): Promise<CommunityDetail> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const n = name.trim();
  const desc = description.trim();
  if (n.length < 3 || n.length > 100) throw new ApiError('invalid', 'name-length');
  if (desc.length > 1000) throw new ApiError('invalid', 'description-length');
  const visibility = opts.visibility ?? 'public';
  // Round three (ADR 079): a place group names its place, is public, and
  // runs the fixed place rulebook.
  const placeName = opts.place?.name?.trim();
  if (opts.place && (!placeName || placeName.length < 2 || placeName.length > 120)) {
    throw new ApiError('invalid', 'place-name');
  }
  if (opts.place && visibility !== 'public') throw new ApiError('invalid', 'place-must-be-public');
  const existing = (await view().heads('community')).find(
    (c) => typeof c.data?.name === 'string' && normalizeName(c.data.name) === normalizeName(n));
  if (existing) {
    throw new ApiError('name-taken', undefined, { id: existing.data.id, name: existing.data.name });
  }
  const id = uuidv4();
  const now = new Date().toISOString();
  try {
    await writeRecord({
      type: 'community', id, name: n,
      ...(desc ? { description: desc } : {}),
      visibility, createdById: my, rules: placeName ? PLACE_RULES : NEW_COMMUNITY_RULES,
      ...(placeName ? { place: { name: placeName } } : {}),
      createdAt: now, updatedAt: now,
    });
    await writeRecord({
      type: 'membership', id: `${id}|${my}`,
      communityId: id, accountId: my, status: 'joined',
    });
  } catch (e) {
    if (e instanceof RecordRejected) {
      throw new ApiError(e.reason === 'device-locked' ? 'device-locked' : 'rejected', e.reason);
    }
    throw e;
  }
  return getCommunity(id);
}

/** Plain-language rule lines for the join confirmation (derived from
 *  effectiveRules — the same rules the engine enforces). */
export function describeRules(r: ResolvedCommunityRules, isPublic: boolean): string[] {
  if (r.decisionMethod !== 'classic') {
    const bar =
      r.agendaBar === 'none' ? 'Proposals reach every member at once.'
      : r.agendaBar === 'one-second' ? 'Proposals need one second before they are decided.'
      : `Proposals need ${r.secondsRequired} second${r.secondsRequired === 1 ? '' : 's'} before they are decided.`;
    const lines = [
      bar,
      `Members have ${r.responseWindowHours} hours to respond to a proposal.`,
      r.decisionMethod === 'consent' || r.decisionMethod === 'agreement-then-vote' || r.decisionMethod === 'consensus-fallback'
        ? 'A proposal is adopted unless a member objects; an objection opens a vote.'
        : 'Proposals are decided by an anonymous vote.',
      `Rule changes need at least ${r.ruleChangeThresholdPercent}% of valid ballots For.`,
    ];
    return lines;
  }
  const lines = [
    `Proposals need ${r.secondsRequired} second${r.secondsRequired === 1 ? '' : 's'} before a vote.`,
    `Discussion lasts ${r.discussionPeriodDays} day${r.discussionPeriodDays === 1 ? '' : 's'} before voting can open.`,
    `Votes stay open ${r.votingPeriodDays} day${r.votingPeriodDays === 1 ? '' : 's'}.`,
    r.quorumPercent > 0
      ? `Quorum: at least ${r.quorumPercent}% of members must vote.`
      : 'No turnout quorum.',
    `Rule changes need at least ${r.ruleChangeThresholdPercent}% of valid ballots For.`,
  ];
  if (isPublic && r.votingCooldownDays > 0) {
    lines.push(`New members can vote after ${r.votingCooldownDays} day${r.votingCooldownDays === 1 ? '' : 's'}.`);
  }
  return lines;
}
