/**
 * Log-anchored ballot receipts + public recount — M4a.
 *
 * A ballot's receipt is the cid of its signed version. `logInclusion`
 * proves that cid sits in the community's hash-chained log and reports
 * the member checkpoints witnessing that position. `countedBallots`
 * returns exactly what the tally counts (via pollBallots /
 * electionBallots) plus a digest anyone can recompute for a recount.
 *
 * Pure over a ReplicaView — nothing here touches storage, Next, or the
 * network. Hashing uses @noble/hashes only (Hermes-safe).
 */
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import type { ReplicaView } from './types';
import { logEntries, checkpointHash, checkpointHeads, prevCidsOf } from './logchain';
import { pollBallots, electionBallots } from './views';

export interface LogInclusion {
  seq: number;
  entryCid: string;
  chainValid: boolean;
  witnesses: string[];
}

/**
 * The record's position in the community log, or null when unlogged.
 * `witnesses` are the distinct authors of `log-checkpoint` heads that
 * point at a still-valid chain entry at or after the record's position.
 */
export async function logInclusion(
  view: ReplicaView, communityId: string, recordCid: string,
): Promise<LogInclusion | null> {
  const entries = await logEntries(view, communityId);
  const pos = entries.findIndex((e) => (e.data.recordsCids ?? []).includes(recordCid));
  if (pos < 0) return null;
  const containing = entries[pos];
  const seq = containing.data.seq ?? pos;
  const byCid = new Map(entries.map((e) => [e.cid, e]));

  // Ancestor walk over prevEntryCids — returns every entry reachable
  // from `root` (inclusive) within this community. The entry's ancestry
  // is "valid" as far as all ancestors are held.
  const ancestorsOf = (rootCid: string) => {
    const seen = new Set<string>();
    const stack = [rootCid];
    while (stack.length) {
      const cid = stack.pop()!;
      if (seen.has(cid)) continue;
      seen.add(cid);
      const e = byCid.get(cid);
      if (!e) continue;
      for (const p of prevCidsOf(e.data)) stack.push(p);
    }
    return seen;
  };
  // The log is "valid" while every held entry's parents are also held —
  // a dangling prevEntryCid (unheld or bogus parent) breaks it, matching
  // the old linear contiguity check.
  const held = new Set(byCid.keys());
  const chainValid = entries.every((e) =>
    prevCidsOf(e.data).every((p) => held.has(p)));

  // Witnesses: distinct checkpoint authors whose attested head set
  // includes the containing entry OR a descendant of it (the containing
  // entry is reachable walking prevEntryCids from an attested head).
  const checkpoints = await view.heads(
    'log-checkpoint', (d) => d.communityId === communityId);
  const witnesses = new Set<string>();
  for (const cp of checkpoints) {
    const c = cp.data;
    for (const headCid of checkpointHeads(c)) {
      const head = byCid.get(headCid);
      if (!head) continue;
      // Legacy checkpoints carry seq/entryCid/headHash — verify the hash
      // against the attested entry as before.
      if (!Array.isArray(c.headCids)) {
        if (c.headHash !== (await checkpointHash(head))) continue;
      }
      if (ancestorsOf(headCid).has(containing.cid)) {
        if (typeof c.authorId === 'string') witnesses.add(c.authorId);
        break;
      }
    }
  }

  return { seq, entryCid: containing.cid, chainValid, witnesses: [...witnesses] };
}

export interface CountedBallot {
  cid: string;
  selections?: string[];
  ranking?: string[];
  logSeq: number | null;
}

/**
 * Exactly the ballots the tally counts (the pollBallots/electionBallots
 * views), sorted by cid for a stable recount digest. `cid` is the
 * receipt — the stored record's cid (the envelope cid for sealed
 * private-community records, which is what the log references).
 */
export async function countedBallots(
  view: ReplicaView, kind: 'poll' | 'election', id: string,
): Promise<{ counted: CountedBallot[]; digest: string }> {
  const ballots = kind === 'poll'
    ? await pollBallots(view, id)
    : await electionBallots(view, id);
  const parent = await view.head(kind, id);
  const communityId = parent?.data?.communityId as string | undefined;

  // One log scan: record cid → containing entry seq.
  const seqByCid = new Map<string, number>();
  if (communityId) {
    for (const e of await logEntries(view, communityId)) {
      for (const c of e.data.recordsCids ?? []) {
        if (!seqByCid.has(c)) seqByCid.set(c, e.data.seq);
      }
    }
  }

  const counted: CountedBallot[] = [];
  for (const b of ballots) {
    const d = b.data ?? {};
    counted.push({
      cid: b.cid,
      selections: d.selections,
      ranking: d.ranking,
      logSeq: communityId ? (seqByCid.get(b.cid) ?? null) : null,
    });
  }
  counted.sort((a, b) => (a.cid < b.cid ? -1 : a.cid > b.cid ? 1 : 0));
  const digest = bytesToHex(sha256(counted.map((c) => c.cid).join('\n')));
  return { counted, digest };
}
