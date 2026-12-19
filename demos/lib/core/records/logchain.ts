/**
 * Community log chain — M3a, DAG form (ADR 038). Every community has
 * one append-only, parent-linked, signed log of record references
 * (`community-log-entry`, id `${communityId}|${authorId}|${rand16hex}`).
 * `prevEntryCids` points back at the writer's current heads, so
 * concurrent members can extend the log without forking it. `seq` is a
 * depth hint (1 + max parent seq), not a unique position. A record
 * takes effect at its containing entry; peers witness heads with
 * `log-checkpoint` LWW attestations. Legacy entries (id
 * `${communityId}|${seq}`, single `prevEntryCid`) still read/validate.
 *
 * All helpers are pure over a ReplicaView — nothing here touches
 * storage, Next, or the network.
 */
import type { SignedObject } from '../../hybrid/storage/types';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { ReplicaView } from './types';
import { resolveHead } from './heads';

type D = Record<string, any>;

/** Parent cids of a log entry, normalized across entry formats. */
export function prevCidsOf(d: D): string[] {
  if (Array.isArray(d.prevEntryCids)) return d.prevEntryCids;
  return typeof d.prevEntryCid === 'string' && d.prevEntryCid ? [d.prevEntryCid] : [];
}

/**
 * Deterministic topological order of held log entries, sorted by
 * (seq, cid). Parents always carry a lower seq than their children, so
 * (seq, cid) orders any complete held DAG; an entry whose parents are
 * missing simply sorts by its own depth hint.
 */
export async function logEntries(
  view: ReplicaView, communityId: string,
): Promise<SignedObject<D>[]> {
  const heads = await view.heads('community-log-entry', (d) => d.communityId === communityId);
  return heads.sort((a, b) =>
    (a.data.seq ?? 0) - (b.data.seq ?? 0) || (a.cid < b.cid ? -1 : a.cid > b.cid ? 1 : 0));
}

/**
 * Current DAG heads: entries no held entry references as a parent,
 * sorted by cid. Writers link ALL of these as their new entry's
 * parents — that is what merges concurrent branches instead of forking.
 */
export async function logHeads(
  view: ReplicaView, communityId: string,
): Promise<SignedObject<D>[]> {
  const entries = await logEntries(view, communityId);
  const referenced = new Set(entries.flatMap((e) => prevCidsOf(e.data)));
  return entries.filter((e) => !referenced.has(e.cid));
}

/** Highest-seq entry held, or undefined when the community has no log. */
export async function logHead(
  view: ReplicaView, communityId: string,
): Promise<SignedObject<D> | undefined> {
  const entries = await logEntries(view, communityId);
  return entries[entries.length - 1];
}

/**
 * M3a: once a community log exists, retractive versions (membership
 * 'left', ballot 'withdrawn') only take effect at their log position —
 * unlogged retractions are dropped before head resolution, closing the
 * instant-unwithdraw race. Communities with no log keep CRDT behavior.
 * Lives here (not views.ts) so voting/anon.ts can use it without a
 * views ↔ voting import cycle.
 */
export async function dropUnloggedRetractions(
  view: ReplicaView, communityId: string | undefined,
  versions: SignedObject<D>[],
): Promise<SignedObject<D>[]> {
  if (!communityId) return versions;
  return dropUnloggedWith(await loggedRecordCids(view, communityId), versions);
}

/** Every record cid the community's log holds, or null when the
 *  community has no log (T-018: computed once per caller, not once per
 *  member or ballot). */
export async function loggedRecordCids(
  view: ReplicaView, communityId: string,
): Promise<Set<string> | null> {
  const entries = await logEntries(view, communityId);
  if (!entries.length) return null;
  return new Set(entries.flatMap((e) => e.data?.recordsCids ?? []));
}

/** dropUnloggedRetractions over a precomputed loggedRecordCids result. */
export function dropUnloggedWith(
  logged: Set<string> | null, versions: SignedObject<D>[],
): SignedObject<D>[] {
  if (!logged) return versions;
  return versions.filter((v) => {
    const d = v.data ?? {};
    const retractive = d.status === 'left' || d.withdrawn === true;
    return !retractive || logged.has(v.cid);
  });
}

/** The seq at which a record cid was logged, or null when unlogged. */
export async function logPosition(
  view: ReplicaView, communityId: string, recordCid: string,
): Promise<number | null> {
  const entries = await logEntries(view, communityId);
  for (const e of entries) {
    if ((e.data.recordsCids ?? []).includes(recordCid)) return e.data.seq;
  }
  return null;
}

export async function recordLogged(
  view: ReplicaView, communityId: string, recordCid: string,
): Promise<boolean> {
  return (await logPosition(view, communityId, recordCid)) !== null;
}

/**
 * Deterministic hash of an entry over its chain/cid fields only —
 * legacy checkpoints (`log-checkpoint` with seq/entryCid/headHash)
 * recompute this. New checkpoints attest a head SET instead (below).
 */
export async function checkpointHash(entry: SignedObject<D>): Promise<string> {
  const d = entry.data;
  return CryptoUtilsViem.generateCID({
    communityId: d.communityId,
    seq: d.seq,
    prevEntryCid: d.prevEntryCid ?? null,
    recordsCids: d.recordsCids ?? [],
  });
}

/** Attested head set hash for new-form `log-checkpoint` records. */
export async function headsHash(communityId: string, headCids: string[]): Promise<string> {
  return CryptoUtilsViem.generateCID({ communityId, headCids: [...headCids].sort() });
}

/** Head cids a checkpoint attests, normalized across formats. */
export function checkpointHeads(d: D): string[] {
  if (Array.isArray(d.headCids)) return d.headCids;
  return typeof d.entryCid === 'string' && d.entryCid ? [d.entryCid] : [];
}

/**
 * Resolve which community a record belongs to, where resolvable:
 * its own communityId, the community record itself, or one parent hop
 * (ballot→poll, second→proposal, comment→target, …). Undefined means the
 * record is not community-scoped (or the parent isn't held yet).
 */
export async function communityIdOf(view: ReplicaView, data: D): Promise<string | undefined> {
  const d = data ?? {};
  if (typeof d.communityId === 'string' && d.communityId) return d.communityId;
  if (d.type === 'community' && typeof d.id === 'string') return d.id;
  const parent = async (type: string, id: unknown) =>
    typeof id === 'string' ? (await view.head(type, id))?.data : undefined;
  if (d.pollId !== undefined) return (await parent('poll', d.pollId))?.communityId;
  if (d.electionId !== undefined) return (await parent('election', d.electionId))?.communityId;
  // M4b protocol records scope by voteKind/voteId rather than pollId.
  if (d.voteKind !== undefined && d.voteId !== undefined) {
    return (await parent(d.voteKind, d.voteId))?.communityId;
  }
  if (d.proposalId !== undefined) return (await parent('proposal', d.proposalId))?.communityId;
  // 5c: suggestion-responses scope by suggestionId only — walk the
  // suggestion's own community chain (suggestion → proposal → community).
  if (d.suggestionId !== undefined) {
    const sug = await parent('suggestion', d.suggestionId);
    return sug ? communityIdOf(view, sug) : undefined;
  }
  if (d.submissionId !== undefined) return (await parent('submission', d.submissionId))?.communityId;
  if (d.targetType !== undefined && d.targetId !== undefined) {
    return (await parent(d.targetType, d.targetId))?.communityId;
  }
  // 5d role records (draw responses, volunteers, resignations, reports,
  // nominations, statements…) carry only roleId = `${adoptingProposalId}|${slug}`:
  // the role lives in the adopting proposal's community.
  if (typeof d.roleId === 'string' && d.roleId) {
    return (await parent('proposal', d.roleId.split('|')[0]))?.communityId;
  }
  return undefined;
}

/**
 * Backdating close: a record is unauthorized once its log position is
 * at/after the point its author's signing device was revoked. The log's
 * hash-chained order is the clock: the containing entry's envelope
 * timestamp is compared against the revocation link's `at`. A revoked
 * device cannot insert an entry at an old seq (seq/prevEntryCid are
 * fixed by the held chain), so anything it produces can only ever be
 * logged after the revocation — which is exactly what this rejects.
 * Unlogged records and records signed by never-revoked devices pass.
 */
export async function revokedAfterLogPosition(
  view: ReplicaView, obj: SignedObject<D>,
): Promise<boolean> {
  const d = obj?.data ?? {};
  const communityId = await communityIdOf(view, d);
  if (!communityId) return false;
  const pos = await logPosition(view, communityId, obj.cid);
  if (pos === null) return false;
  let state;
  try {
    state = await view.sigchain(d.authorId);
  } catch {
    return false;
  }
  const dev = state.devices[(obj.publicKey ?? '').toLowerCase()];
  if (dev?.revokedAtSeq === undefined) return false;
  const links = await view.versions('sigchain-link', `${d.authorId}:${dev.revokedAtSeq}`);
  const link = links[0];
  const revAt = link?.data?.at ?? link?.timestamp;
  const revMs = typeof revAt === 'string' ? Date.parse(revAt) : revAt;
  if (!Number.isFinite(revMs)) return false;
  const entries = await logEntries(view, communityId);
  const entry = entries.find((e) => (e.data.recordsCids ?? []).includes(obj.cid));
  if (!entry) return false;
  const entryMs = entry.timestamp ?? Date.parse(entry.data.createdAt ?? '');
  if (!Number.isFinite(entryMs)) return false;
  return entryMs >= revMs;
}

/**
 * Effective status alpha: a record's retractive head (left/withdrawn)
 * only counts once it is logged. `head` is the raw CRDT head;
 * `effective` drops unlogged retractions when the community log exists.
 */
export async function effectiveStatus(
  view: ReplicaView, type: string, id: string,
): Promise<{
  head?: SignedObject<D>;
  effective?: SignedObject<D>;
  logActive: boolean;
  logged: boolean;
}> {
  const versions = await view.versions(type, id);
  const head = resolveHead(versions).head;
  const communityId = head ? await communityIdOf(view, head.data) : undefined;
  const logged = communityId && head ? await recordLogged(view, communityId, head.cid) : false;
  if (!communityId) return { head, effective: head, logActive: false, logged };
  const entries = await logEntries(view, communityId);
  if (!entries.length) return { head, effective: head, logActive: false, logged };
  const loggedCids = new Set(entries.flatMap((e) => e.data.recordsCids ?? []));
  const visible = versions.filter((v) => {
    const retractive = v.data?.status === 'left' || v.data?.withdrawn === true;
    return !retractive || loggedCids.has(v.cid);
  });
  return { head, effective: resolveHead(visible).head, logActive: true, logged };
}
