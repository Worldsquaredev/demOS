import hybridStorage from './hybrid-storage';
import { pickHeads } from './crdt-merge';

// Adapter between election API routes and HybridStorage — same seam as
// poll-vote / proposal / community adapters. Prisma relations become
// embedded fields: terms[] and candidates[] live on the election
// SignedObject. Votes stay separate 'election-vote' objects
// (hybrid-storage-election-vote.ts) — counts are computed by filtering
// votes on electionId.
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

/**
 * ADR 033: candidates are per-account entries — `candidacy` (written by the
 * nominee) and `candidacy-approval` (written by the election owner). The
 * legacy `candidates[]` array is rebuilt from them on every read; the
 * candidate id IS the nominee's account id.
 */
async function candidatesFor(electionId: string) {
  const { serverView } = await import('./records/server-view');
  const noms = await serverView.heads('candidacy', (d: any) => d.electionId === electionId);
  const approvals = await serverView.heads('candidacy-approval', (d: any) => d.electionId === electionId);
  const approved = new Set(
    approvals.filter((a: any) => a.data?.approved === true).map((a: any) => a.data.candidateId),
  );
  // A candidate's display name comes from the nominee's account profile;
  // the typed name on older nominations is only a fallback (shared
  // candidateName in lib/core/records/views).
  const { candidateName } = await import('../../lib/core/records/views');
  return Promise.all(noms
    .filter((n: any) => n.data?.status !== 'withdrawn')
    .map(async (n: any) => {
      const d = n.data;
      return {
        id: d.accountId, userId: d.accountId, electionId,
        name: await candidateName(serverView, d.accountId, d.name) ?? '',
        bio: d.bio ?? d.statement ?? '', imageUrl: d.imageUrl,
        statement: d.statement ?? '', status: d.status,
        approved: approved.has(d.accountId), createdAt: d.createdAt,
      };
    }));
}

const withCandidates = async (e: any) => (e ? { ...e, candidates: await candidatesFor(e.id) } : e);

export const electionStorage = {
  async getAll() {
    return Promise.all((await heads('election')).map(withCandidates));
  },
  async get(id: string) {
    const e = (await heads('election')).find((x: any) => x.id === id) ?? null;
    return withCandidates(e);
  },
  /**
   * Persist a candidates[] change as entries only — the election document
   * itself is untouched, so nominees (who don't own the election) can
   * nominate, edit or withdraw themselves, and only the owner's approvals
   * become approval entries (the engine checks both).
   */
  async putCandidates(id: string, candidates: any[]) {
    const { writeRecord } = await import('./records/write');
    const { serverView } = await import('./records/server-view');
    const current = new Map((await candidatesFor(id)).map((c: any) => [c.userId, c]));
    const wanted = new Map(candidates.map((c: any) => [c.userId ?? c.id, c]));
    for (const [uid, c] of wanted) {
      if (!uid) continue;
      const head = await serverView.head('candidacy', `${id}|${uid}`);
      const prev = current.get(uid);
      const st = c.status === 'withdrawn' ? 'withdrawn' : 'nominated';
      const changed = !head || head.data?.status !== st || (prev && (
        (c.name ?? '') !== prev.name || (c.bio ?? '') !== prev.bio || c.imageUrl !== prev.imageUrl));
      if (changed) {
        await writeRecord({
          type: 'candidacy', id: `${id}|${uid}`, electionId: id, accountId: uid,
          name: c.name ?? '', bio: c.bio ?? '', ...(c.imageUrl ? { imageUrl: c.imageUrl } : {}),
          statement: c.statement ?? c.bio ?? '', status: st,
        }, { previousCid: head?.cid });
      }
      const wantApproved = c.approved === true;
      if (wantApproved !== (prev?.approved ?? false)) {
        const ah = await serverView.head('candidacy-approval', `${id}|${uid}`);
        await writeRecord({
          type: 'candidacy-approval', id: `${id}|${uid}`, electionId: id,
          candidateId: uid, approved: wantApproved,
        }, { previousCid: ah?.cid });
      }
    }
    // Candidates dropped from the array are withdrawn (never deleted).
    for (const [uid] of current) {
      if (wanted.has(uid)) continue;
      const head = await serverView.head('candidacy', `${id}|${uid}`);
      if (head && head.data?.status !== 'withdrawn') {
        await writeRecord({ ...head.data, status: 'withdrawn' }, { previousCid: head.cid });
      }
    }
  },
  async put(id: string, election: any, previousCid?: string, vectorClock?: Record<string, number>) {
    // unwrap() fields are read-side metadata — never persist them inside
    // the object. When the caller doesn't supply merge hints and a head
    // for this logical id already exists, supply them: a dominating
    // clock + previousCid means sequential edits can never resurrect an
    // old head through pickHeads (same fix as communities).
    const { cid: _c, vectorClock: _v, timestamp: _t, candidates, ...data } = election;
    if (previousCid === undefined || vectorClock === undefined) {
      const existing = await this.get(id);
      if (existing) {
        previousCid = previousCid ?? existing.cid;
        vectorClock = vectorClock ?? nextClock(existing.vectorClock);
      }
    }
    const result = await hybridStorage.store(
      { ...data, type: 'election', id },
      undefined, undefined, vectorClock, previousCid
    );
    // Callers that still pass candidates[] get them persisted as entries.
    if (Array.isArray(candidates) && candidates.length) await this.putCandidates(id, candidates);
    return result;
  },
  /** Merge fields into an election, carrying a dominating clock so
      sequential writes can never lose heads (same fix as communities). */
  async update(id: string, fields: Record<string, any>) {
    const existing = await this.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...fields, id, updatedAt: new Date().toISOString() };
    const { cid, vectorClock, timestamp, ...data } = updated;
    await this.put(id, data, cid, nextClock(vectorClock));
    return updated;
  },
  async delete(id: string) {
    // Every stored version shares data.id — remove all or pickHeads
    // resurrects an older version (same fix as proposals delete).
    const versions = (await hybridStorage.query<any>('election'))
      .filter((o: any) => (o.data as any)?.id === id);
    const results = await Promise.all(versions.map((o: any) => hybridStorage.delete(o.cid)));
    return results.some(Boolean);
  },
};

/**
 * ADR 033: election ballots are versioned `election-ballot` entries
 * (`electionId|voterId`). This read view returns each voter's live
 * (non-withdrawn) ballot in the legacy election-vote shape the handlers
 * and results route consume. Ballots are signed history: never deleted.
 */
export function electionBallotAsVote(b: any) {
  const d = b.data ?? b;
  const voterId = String(d.id ?? '').split('|').slice(1).join('|') || d.authorId;
  const ranking: string[] = d.ranking ?? [];
  const selections: string[] = d.selections ?? ranking.slice(0, 1);
  return {
    id: d.id,
    type: 'election-vote',
    electionId: d.electionId,
    voterId,
    authorId: d.authorId,
    candidateIds: d.selections ?? [],
    rankedChoices: ranking.length
      ? ranking.map((candidateId, i) => ({ candidateId, rank: i + 1 }))
      : selections.map((candidateId, i) => ({ candidateId, rank: i + 1 })),
    // M4a: receipt = the stored ballot version's cid (envelope when sealed).
    receipt: b.cid,
    createdAt: d.createdAt,
    cid: b.cid,
    timestamp: b.timestamp,
  };
}

export const electionVoteQuery = {
  async all(electionId: string) {
    const { serverView } = await import('./records/server-view');
    const heads = await serverView.heads('election-ballot', (d: any) => d.electionId === electionId);
    return heads.filter((b: any) => b.data?.withdrawn !== true).map(electionBallotAsVote);
  },
  async count(electionId: string) {
    return (await this.all(electionId)).length;
  },
  /** Ballots are signed history and are never deleted. */
  async deleteAll(_electionId: string) {},
};
