import hybridStorage from './hybrid-storage';
import { pickHeads } from './crdt-merge';

// Adapter between the poll/vote API routes and the current HybridStorage
// interface (store/get/query by type). get/delete operate over query results
// since the underlying store does not yet support keyed removal.
// pickHeads collapses stored versions (incl. sync merge records) to one
// head per logical id, so peers never see duplicate polls.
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

// Every stored version shares data.id — remove all or pickHeads
// resurrects an older version (same fix as election delete).
const deleteById = async (type: string, id: string) => {
  const versions = (await hybridStorage.query<any>(type))
    .filter((o: any) => (o.data as any)?.id === id);
  const results = await Promise.all(versions.map((o: any) => hybridStorage.delete(o.cid)));
  return results.some(Boolean);
};

// Storage claims `data.type` for the collection name, which would
// clobber the poll's own ballot type (SINGLE_CHOICE etc.). The ballot
// type is preserved under `pollType` and restored on every read.
const withPollType = (p: any) =>
  p?.pollType ? { ...p, type: p.pollType } : p;

export const pollStorage = {
  async getAll() {
    return (await heads('poll')).map(withPollType);
  },
  async get(id: string) {
    const found = (await heads('poll')).find((p: any) => p.id === id);
    return found ? withPollType(found) : null;
  },
  async put(id: string, poll: any, previousCid?: string, vectorClock?: Record<string, number>) {
    const ballotType = poll?.pollType ?? (poll?.type && poll.type !== 'poll' ? poll.type : undefined);
    return hybridStorage.store(
      { ...poll, ...(ballotType ? { pollType: ballotType } : {}), type: 'poll', id },
      undefined, undefined, vectorClock, previousCid
    );
  },
  /** Merge fields into a poll, carrying a dominating clock. */
  async update(id: string, fields: Record<string, any>) {
    const existing = await this.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...fields, id, updatedAt: Date.now() };
    const { cid, vectorClock, timestamp, ...data } = updated;
    await this.put(id, data, cid, nextClock(vectorClock));
    return updated;
  },
  async delete(id: string) {
    return deleteById('poll', id);
  },
};

// ADR 033: poll ballots are versioned `ballot` entries (one per voter);
// per-option `vote` records are no longer written. voteStorage is now a
// READ-ONLY view that expands each live ballot into the legacy per-option
// vote shape, so existing readers (detail, list, "mine", ranked results)
// keep working. Writes go through the vote route's writeRecord.
async function ballotVotes(): Promise<any[]> {
  const { serverView } = await import('./records/server-view');
  const all = await serverView.heads('ballot');
  // Ballots of a deleted poll stay in signed history but are no longer
  // surfaced as votes anywhere.
  const livePolls = new Set((await heads('poll')).map((p: any) => p.id));
  const out: any[] = [];
  for (const b of all) {
    const d: any = b.data;
    if (d.withdrawn || !livePolls.has(d.pollId)) continue;
    const ids: string[] = d.ranking ?? d.selections ?? [];
    ids.forEach((optionId, i) => out.push({
      id: `${d.id}#${optionId}`,
      ballotId: d.id,
      pollId: d.pollId,
      optionId,
      userId: d.authorId,
      rank: d.ranking ? i + 1 : null,
      weight: 1,
      // M4a: receipt = the stored ballot version's cid (envelope when sealed).
      receipt: b.cid,
      createdAt: b.timestamp,
      cid: b.cid,
      timestamp: b.timestamp,
    }));
  }
  return out;
}

export const voteStorage = {
  async getAll() {
    return ballotVotes();
  },
  async get(id: string) {
    return (await ballotVotes()).find((v: any) => v.id === id) ?? null;
  },
  async put(_id: string, _vote: any): Promise<never> {
    throw new Error('voteStorage is read-only: cast ballots through /api/polls/[id]/vote');
  },
  /** Ballots are signed history and are never deleted. */
  async delete(_id: string) {
    return false;
  },
};
