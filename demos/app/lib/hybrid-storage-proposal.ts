import hybridStorage from './hybrid-storage';
import { withEntries } from './records/entries';
import { pickHeads } from './crdt-merge';
import { v4 as uuidv4 } from 'uuid';

// Adapter between the proposal API routes and HybridStorage — same seam
// as hybrid-storage-poll-vote.ts. Relations that prisma modeled as
// separate tables (sections, collaborators, versions) live as embedded
// fields on the proposal object; versions are appended objects, not a
// join table.
const unwrap = (r: any) => ({
  ...(r.data ?? r),
  cid: r.cid,
  vectorClock: r.vectorClock,
  timestamp: r.timestamp,
});
const heads = async (type: string) =>
  pickHeads(await hybridStorage.query<any>(type)).map(unwrap);

const CLOCK_KEY = 'local';
const nextClock = (vc?: Record<string, number>) => ({
  ...(vc ?? {}),
  [CLOCK_KEY]: (vc?.[CLOCK_KEY] ?? 0) + 1,
});

export interface ProposalCollaborator {
  userId: string;
  role: string;
  invitedById: string;
  acceptedAt: string | null;
}

export interface ProposalSection {
  id?: string;
  title: string;
  content: string;
  order: number;
}

// Local serialization, NOT a distributed CAS. All proposal mutation routes
// share this queue so authorization, derived arrays and rollback use one head.
const mutationQueues = new Map<string, Promise<unknown>>();
export function serializeProposalMutation<C extends { params: Promise<{ id: string }> }>(
  handler: (request: Request, context: C) => Promise<any>
) {
  return async (request: Request, context: C) => {
    const { id } = await context.params;
    const prior = mutationQueues.get(id) ?? Promise.resolve();
    const next = prior.catch(() => undefined).then(() => handler(request, context));
    mutationQueues.set(id, next);
    try { return await next; } finally {
      if (mutationQueues.get(id) === next) mutationQueues.delete(id);
    }
  };
}
const updateQueues = new Map<string, Promise<any>>();

export const proposalStorage = {
  async getAll() {
    const all = await heads('proposal');
    return Promise.all(all.map((p: any) => withEntries(p)));
  },
  /** Proposals where the user is author or collaborator. */
  async getForUser(userId: string, email?: string | null) {
    const all = await this.getAll();
    return all.filter((p: any) =>
      p.authorId === userId ||
      (email && p.author?.email === email) ||
      // Only live records list the proposal: accepted collaborators and
      // pending invitees (who need to see the invite). Declined and
      // revoked records are history — they grant no access.
      (p.collaborators ?? []).some((c: ProposalCollaborator & { status?: string }) =>
        c.userId === userId &&
        ['accepted', 'pending'].includes(c.status ?? (c.acceptedAt ? 'accepted' : 'pending')))
    );
  },
  async get(id: string) {
    const p = (await heads('proposal')).find((p: any) => p.id === id);
    return p ? withEntries(p) : null;
  },
  async put(id: string, proposal: any, previousCid?: string, vectorClock?: Record<string, number>) {
    // ADR 033: collaborators/seconds live as per-account entries, never
    // inside the proposal doc — the engine bans them. Embedded arrays
    // (legacy docs, fixtures) migrate to real entries on write.
    const { collaborators: collabArray, seconds: secArray, ...clean } = proposal ?? {};
    proposal = clean;
    const result = await hybridStorage.store(
      { ...proposal, type: 'proposal', id },
      undefined, undefined, vectorClock, previousCid
    );
    if (!(await this.get(id))) throw new Error('Proposal persistence not confirmed');
    // Migrate embedded arrays → entries (idempotent; entry ids are
    // stable so re-putting the same doc just rewrites its head).
    try {
      const { writeRecord } = await import('./records/write');
      const { serverView } = await import('./records/server-view');
      for (const c of collabArray ?? []) {
        const uid = c.userId ?? c.id;
        if (!uid || uid === proposal.authorId) continue;
        const st = c.status === 'pending' ? 'invited' : (c.status ?? 'invited');
        const head = await serverView.head('collaboration', `${id}|${uid}`);
        if (head?.data?.status === st && head?.data?.role === c.role) continue;
        await writeRecord({
          type: 'collaboration', id: `${id}|${uid}`, proposalId: id,
          collaboratorId: uid, role: c.role, status: st,
        }, { previousCid: head?.cid }).catch(() => {});
      }
      for (const uid of secArray ?? []) {
        const eid = typeof uid === 'string' ? uid : (uid as any)?.userId ?? (uid as any)?.id;
        if (!eid || eid === proposal.authorId) continue;
        const head = await serverView.head('second', `${id}|${eid}`);
        if (!head) {
          await writeRecord({ type: 'second', id: `${id}|${eid}`, proposalId: id, active: true })
            .catch(() => {});
        }
      }
    } catch { /* entry migration is best-effort */ }
    return result;
  },
  /** Serialize local updates and rebase on observed stale heads (bounded).
   * Remote writers can still supersede a confirmed head: no distributed CAS. */
  async update(id: string, fields: Record<string, any>) {
    const prior = updateQueues.get(id) ?? Promise.resolve();
    const next = prior.catch(() => undefined).then(async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const existing = await this.get(id);
        if (!existing) return null;
        const updated = { ...existing, ...fields, id, updatedAt: new Date().toISOString() };
        const { cid, vectorClock, timestamp, ...data } = updated;
        if ((await this.get(id))?.cid !== cid) continue;
        await this.put(id, data, cid, nextClock(vectorClock));
        const confirmed = await this.get(id);
        if (Object.keys(fields).filter(k => k !== 'collaborators' && k !== 'seconds').every(key => JSON.stringify(confirmed?.[key]) === JSON.stringify(fields[key]))) return confirmed;
      }
      throw new Error('Proposal update conflict after 5 attempts');
    });
    updateQueues.set(id, next);
    try { return await next; } finally {
      if (updateQueues.get(id) === next) updateQueues.delete(id);
    }
  },
  async restore(id: string, snapshot: any) {
    const current = await this.get(id);
    const clock = { ...(snapshot.vectorClock ?? {}) };
    for (const [key, value] of Object.entries(current?.vectorClock ?? {})) {
      clock[key] = Math.max(clock[key] ?? 0, value as number);
    }
    const { cid, vectorClock, timestamp, ...data } = snapshot;
    await this.put(id, data, current?.cid ?? cid, nextClock(clock));
    const restored = await this.get(id);
    const { cid: _cid, vectorClock: _clock, timestamp: _time, ...readback } = restored ?? {};
    if (JSON.stringify(readback) !== JSON.stringify(data)) throw new Error('Proposal rollback not confirmed');
  },
  async delete(id: string) {
    // Every stored version shares data.id — remove them all or pickHeads
    // resurrects an older version as the new head.
    const versions = (await hybridStorage.query<any>('proposal'))
      .filter((o: any) => (o.data as any)?.id === id);
    const results = await Promise.all(versions.map((o: any) => hybridStorage.delete(o.cid)));
    return results.some(Boolean);
  },
};

/**
 * Append a durable revision mirroring the main proposal PUT's history
 * rule: proposals created before versioning get their pre-edit state
 * backfilled as version 1, then the post-edit state becomes the next
 * version. Used by the section subroutes so section edits leave the
 * same audit trail as whole-proposal edits.
 */
export const appendProposalRevision = async (
  proposalId: string,
  before: any,
  after: any,
  editorId: string
) => {
  const existing = await proposalVersionStorage.getAll(proposalId);
  if (existing.length === 0) {
    const initial = {
      id: uuidv4(),
      proposalId,
      version: 1,
      title: before.title,
      description: before.description ?? '',
      content: before.content ?? {},
      sections: before.sections ?? [],
      tagIds: before.tagIds ?? [],
      authorId: before.authorId ?? editorId,
      createdAt: before.updatedAt ?? before.createdAt ?? new Date().toISOString(),
    };
    await proposalVersionStorage.put(initial.id, initial);
  }
  const version = {
    id: uuidv4(),
    proposalId,
    version: (existing[0]?.version ?? 1) + 1,
    title: after.title,
    description: after.description ?? '',
    content: after.content ?? {},
    sections: after.sections ?? [],
    tagIds: after.tagIds ?? [],
    authorId: editorId,
    createdAt: new Date().toISOString(),
  };
  await proposalVersionStorage.put(version.id, version);
};

export const signatureStorage = {
  async getAll(proposalId: string) {
    return (await heads('proposalSignature'))
      .filter((s: any) => s.proposalId === proposalId && !s.revoked);
  },
  async getForUser(proposalId: string, userId: string) {
    return (await this.getAll(proposalId)).find((s: any) => s.userId === userId) ?? null;
  },
  /** Upsert by logical id: one signature record per (proposalId, userId). */
  async put(proposalId: string, userId: string, signature: any) {
    return hybridStorage.store({
      ...signature,
      type: 'proposalSignature',
      id: `${proposalId}|${userId}`,
      proposalId,
      userId,
    });
  },
  /** Revoke = new version of the same logical id with revoked: true. */
  async revoke(proposalId: string, userId: string) {
    const existing = await this.getForUser(proposalId, userId);
    if (!existing) return false;
    const { cid, ...data } = existing;
    return this.put(proposalId, userId, { ...data, revoked: true, revokedAt: new Date().toISOString() });
  },
};

export const proposalVersionStorage = {
  async delete(id: string) {
    const records = (await hybridStorage.query<any>('proposalVersion')).filter(r => r.data?.id === id);
    for (const record of records) {
      if (!(await hybridStorage.delete(record.cid))) throw new Error('Revision rollback deletion failed');
    }
    if ((await hybridStorage.query<any>('proposalVersion')).some(r => r.data?.id === id)) {
      throw new Error('Revision rollback not confirmed');
    }
  },
  async getAll(proposalId: string) {
    return (await heads('proposalVersion'))
      .filter((v: any) => v.proposalId === proposalId)
      .sort((a: any, b: any) => (b.version ?? 0) - (a.version ?? 0));
  },
  async put(id: string, version: any) {
    const result = await hybridStorage.store({ ...version, type: 'proposalVersion', id });
    if (!(await this.getAll(version.proposalId)).some(v => v.id === id)) throw new Error('Revision persistence not confirmed');
    return result;
  },
};
