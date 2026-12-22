import hybridStorage from './hybrid-storage';
import { pickHeads } from './crdt-merge';
import { membersOf as viewMembersOf, isMember as viewIsMember } from '../../lib/core/records/views';
import { serverView } from './records/server-view';
import { writeRecord, RecordRejected } from './records/write';

// 'community' documents hold identity only (ADR 033): membership lives
// in per-account `membership` entries keyed `communityId|accountId`.
// `memberIds`/`members`/`memberCount` on the returned object are
// computed views, kept for response compatibility with the current UI.
const unwrap = (r: any) => ({
  ...(r.data ?? r),
  cid: r.cid,
  vectorClock: r.vectorClock,
  timestamp: r.timestamp,
});
const heads = async (type: string) =>
  pickHeads(await hybridStorage.query<any>(type)).map(unwrap);

export interface Community {
  id: string;
  name: string;
  description?: string;
  visibility?: 'public' | 'private';
  createdById: string;
  ownerId?: string;
  memberIds: string[]; // computed from membership entries
  createdAt: string;
  updatedAt?: string;
  seeded?: boolean;
  /** The global community is virtual (ADR 040): no `community` record
      exists — this entry is synthesized at read time. */
  virtual?: boolean;
  cid?: string;
  vectorClock?: Record<string, number>;
  timestamp?: number;
}

export const GLOBAL_COMMUNITY_ID = 'global';
export const GLOBAL_COMMUNITY_NAME = 'Global';
// ADR 021: automatic, mandatory.
export const GLOBAL_COMMUNITY_DESCRIPTION =
  'A space to learn about each other, ask questions and gauge global support.';

/** The synthesized global community — every account ever seen on this
 *  node is a member (engine: membersOf('global') = known accounts). */
async function globalCommunity(): Promise<Community> {
  const members = await viewMembersOf(serverView, GLOBAL_COMMUNITY_ID);
  return {
    id: GLOBAL_COMMUNITY_ID,
    name: GLOBAL_COMMUNITY_NAME,
    description: GLOBAL_COMMUNITY_DESCRIPTION,
    visibility: 'public',
    createdById: 'demOS',
    memberIds: [...members.keys()],
    createdAt: '2026-11-10T00:00:00.000Z', // ADR 021 decision date
    virtual: true,
  } as Community;
}

async function withMembers(comm: any): Promise<Community> {
  const members = await viewMembersOf(serverView, comm.id);
  const memberIds = [...members.keys()];
  return {
    ...comm,
    memberIds,
    createdById: comm.createdById ?? comm.ownerId,
  } as Community;
}

export const communityStorage = {
  async getAll(): Promise<Community[]> {
    // A deleted group is gone for everyone (owner, 2026-12-21).
    const all = (await heads('community')).filter((c: any) => c.closed !== 'deleted');
    return [await globalCommunity(), ...(await Promise.all(all.map(withMembers)))];
  },
  async get(id: string): Promise<Community | null> {
    if (id === GLOBAL_COMMUNITY_ID) return globalCommunity();
    const c = (await heads('community')).find((c: any) => c.id === id);
    return c && c.closed !== 'deleted' ? withMembers(c) : null;
  },
  /** The creator deletes a group nobody else ever joined (owner,
   *  2026-12-21); the engine refuses it otherwise ('has-members'). */
  async remove(id: string) {
    const existing = await serverView.head('community', id);
    if (!existing || existing.data?.closed === 'deleted') return false;
    await this.update(id, { closed: 'deleted' });
    return true;
  },
  async put(id: string, community: Partial<Community>, previousCid?: string) {
    const { cid: _c, vectorClock: _v, timestamp: _t, memberIds, createdById, ...data } =
      community as any;
    const result = await writeRecord({ ...data, type: 'community', id }, { previousCid });
    // Legacy docs carry memberIds — migrate each to a membership entry.
    // createdById maps to the owner membership too.
    try {
      for (const uid of new Set([...(memberIds ?? []), ...(createdById ? [createdById] : [])])) {
        if (!uid || uid === 'system') continue;
        const head = await serverView.head('membership', `${id}|${uid}`);
        if (head?.data?.status === 'joined') continue;
        await writeRecord({
          type: 'membership', id: `${id}|${uid}`, communityId: id,
          accountId: uid, status: 'joined',
        }, { previousCid: head?.cid }).catch(() => {});
      }
    } catch { /* entry migration is best-effort */ }
    return result;
  },
  /** Update name/description via a new version; engine enforces member rule. */
  async update(id: string, fields: Record<string, any>) {
    const existing = await serverView.head('community', id);
    if (!existing) return null;
    const data: Record<string, any> = {
      ...(existing.data as any), ...fields, id, updatedAt: new Date().toISOString(),
    };
    delete data.cid; delete data.vectorClock; delete data.timestamp;
    await writeRecord(data, { previousCid: existing.cid });
    return this.get(id);
  },
  /** Join: writes this account's membership entry. Throws RecordRejected
      (e.g. 'invite-required' for private communities) — caller maps it. */
  async join(id: string, userId: string) {
    const existing = await this.get(id);
    if (!existing) return null;
    if (existing.memberIds.includes(userId)) return existing;
    await writeRecord({
      type: 'membership', id: `${id}|${userId}`, communityId: id,
      accountId: userId, status: 'joined',
    });
    return this.get(id);
  },
  /** Leave: any member including the owner may leave. */
  async leave(id: string, userId: string) {
    const entry = await serverView.head('membership', `${id}|${userId}`);
    if (!entry || entry.data.status !== 'joined') return this.get(id);
    await writeRecord({
      type: 'membership', id: `${id}|${userId}`, communityId: id,
      accountId: userId, status: 'left',
    }, { previousCid: entry.cid });
    return this.get(id);
  },
  async invite(id: string, inviteeId: string) {
    const prev = await serverView.head('invite', `${id}|${inviteeId}`);
    await writeRecord({
      type: 'invite', id: `${id}|${inviteeId}`, communityId: id,
      inviteeId, status: 'active',
    }, { previousCid: prev?.cid });
  },
  async revokeInvite(id: string, inviteeId: string) {
    const prev = await serverView.head('invite', `${id}|${inviteeId}`);
    if (!prev) return;
    await writeRecord({
      type: 'invite', id: `${id}|${inviteeId}`, communityId: id,
      inviteeId, status: 'revoked',
    }, { previousCid: prev.cid });
  },
  /** The invitee's invite head if it's active (for join-button gating). */
  async activeInvite(id: string, inviteeId: string) {
    const h = await serverView.head('invite', `${id}|${inviteeId}`);
    return h?.data.status === 'active' ? h.data : null;
  },
  async isMember(id: string, userId: string) {
    return viewIsMember(serverView, id, userId);
  },
  async membersOf(id: string) {
    return viewMembersOf(serverView, id);
  },
  async delete(id: string) {
    const versions = (await hybridStorage.query<any>('community'))
      .filter((o: any) => (o.data as any)?.id === id);
    const results = await Promise.all(versions.map((o: any) => hybridStorage.delete(o.cid)));
    return results.some(Boolean);
  },
};

// Community documents + meetings. Text records with optional external
// links — no file hosting yet (deliberate; see moderation design).
const subCollection = (type: 'document' | 'event') => ({
  async forCommunity(communityId: string) {
    return (await heads(type)).filter((d: any) => d.communityId === communityId);
  },
  async get(id: string) {
    return (await heads(type)).find((d: any) => d.id === id) ?? null;
  },
  async put(id: string, doc: any, previousCid?: string, vectorClock?: Record<string, number>) {
    return hybridStorage.store(
      { ...doc, type, id },
      undefined, undefined, vectorClock, previousCid
    );
  },
  async delete(id: string) {
    const versions = (await hybridStorage.query<any>(type))
      .filter((o: any) => (o.data as any)?.id === id);
    const results = await Promise.all(versions.map((o: any) => hybridStorage.delete(o.cid)));
    return results.some(Boolean);
  },
});

export const documentStorage = subCollection('document');
export const eventStorage = subCollection('event');
export { RecordRejected };
