/**
 * M4a receipt verification — a receipt is the cid of one signed ballot
 * version (the envelope cid for private-community records). Shared by
 * GET /api/votes/verify and the election own-vote GET so both produce
 * the same shape. Never exposes voter ids.
 */
import hybridStorage from './hybrid-storage';
import { serverView } from './records/server-view';
import { resolveHead } from '../../lib/core/records/heads';
import { communityIdOf } from '../../lib/core/records/logchain';
import { isMember } from '../../lib/core/records/views';
import { logInclusion, countedBallots } from '../../lib/core/records/inclusion';
import { anonTally } from '../../lib/core/voting/anon';
import type { LogInclusion } from '../../lib/core/records/inclusion';

export interface ReceiptResult {
  found: boolean;
  verified: boolean;
  kind?: 'poll' | 'election';
  pollId?: string;
  electionId?: string;
  signatureValid?: boolean;
  status?: 'counted' | 'replaced' | 'withdrawn' | 'not-counted';
  optionIds?: string[];
  log?: LogInclusion | null;
  summary?: string;
  reason?: string;
}

const NOT_FOUND: ReceiptResult = {
  found: false,
  verified: false,
  reason: 'No vote with this receipt was found. Check the receipt for typos — or the vote may not have been recorded.',
};

/** Every stored version of the ballot types, private ones included
 *  when the node can decrypt (projections carry the envelope cid).
 *  anon-ballot is a third kind: its receipts are ballot-key cids. */
async function findVersion(receipt: string) {
  for (const type of ['ballot', 'election-ballot', 'anon-ballot'] as const) {
    const all = await hybridStorage.query<any>({ type });
    for (const o of all) {
      if (o.cid === receipt) {
        return { obj: o, kind: type === 'ballot' ? 'poll' as const : 'election' as const };
      }
    }
  }
  return null;
}

/**
 * Verify a receipt. `userId` is the caller's account when signed in;
 * a ballot sealed in a private community is only returned when the
 * caller is a member — outsiders get the same not-found response as
 * an unknown receipt.
 */
export async function verifyReceipt(receipt: string, userId?: string | null): Promise<ReceiptResult> {
  const hit = await findVersion(receipt);
  if (!hit) return NOT_FOUND;
  const { obj, kind } = hit;
  const d = obj.data ?? {};

  // M4b: a ballot-key receipt — same counted/replaced/withdrawn shape
  // and log inclusion; options only surface after close and only when
  // this ballot was actually unlocked. Nothing account-related exists
  // to return (that is the point of the record).
  if (d.type === 'anon-ballot') {
    const vk = (d.voteKind === 'election' ? 'election' : 'poll') as 'poll' | 'election';
    const vId = d.voteId as string;
    const communityId = await communityIdOf(serverView, d).catch(() => undefined);
    if (communityId) {
      const community = await serverView.head('community', communityId);
      if (community?.data?.visibility === 'private') {
        const member = userId
          ? await isMember(serverView, communityId, userId).catch(() => false)
          : false;
        if (!member) return NOT_FOUND;
      }
    }
    const versions = await serverView.versions('anon-ballot', d.id);
    const head = resolveHead(versions).head;
    const stored = await hybridStorage.get(obj.cid).catch(() => undefined);
    const signatureValid = await hybridStorage.verifyData((stored ?? obj) as any).catch(() => false);
    const countedHeads = await serverView.heads('anon-ballot',
      (x: any) => x.voteKind === vk && x.voteId === vId && x.withdrawn !== true);
    const inCount = countedHeads.some((h) => h.cid === obj.cid);
    let status: ReceiptResult['status'];
    if (head?.data?.withdrawn === true) status = 'withdrawn';
    else if (inCount) status = 'counted';
    else if ((head ? head.cid : undefined) !== obj.cid) status = 'replaced';
    else status = 'not-counted';
    const log = communityId
      ? await logInclusion(serverView, communityId, obj.cid).catch(() => null)
      : null;
    // Choices are sealed until close — unlock material comes from a
    // reveal or a share threshold; anything else stays hidden.
    const tally = await anonTally(serverView, vk, vId, Date.now()).catch(() => undefined);
    const choice = tally?.phase === 'closed'
      ? tally.choices.find((c) => c.cid === obj.cid)
      : undefined;
    const verified = signatureValid && status === 'counted';
    const position = log
      ? ` at position ${log.seq} of the community's signed log` +
        (log.witnesses.length ? `, witnessed by ${log.witnesses.length} member${log.witnesses.length === 1 ? '' : 's'}` : '')
      : '';
    const summary =
      status === 'counted'
        ? `This ballot is counted${position ? ` and sits${position}` : ''}.`
        : status === 'replaced'
          ? 'This ballot was replaced by a newer ballot — check the latest receipt.'
          : status === 'withdrawn'
            ? 'This ballot was withdrawn and is not counted.'
            : 'This ballot was recorded but is not counted.';
    return {
      found: true,
      kind: vk,
      ...(vk === 'poll' ? { pollId: vId } : { electionId: vId }),
      signatureValid,
      status,
      optionIds: choice ? (choice.selections ?? choice.ranking ?? []) : [],
      log,
      verified,
      summary,
    };
  }

  const communityId = await communityIdOf(serverView, d).catch(() => undefined);

  // Private community → members only.
  if (communityId) {
    const community = await serverView.head('community', communityId);
    if (community?.data?.visibility === 'private') {
      const member = userId
        ? await isMember(serverView, communityId, userId).catch(() => false)
        : false;
      if (!member) return NOT_FOUND;
    }
  }

  const receiptCid = obj.cid;
  const versions = await serverView.versions(d.type, d.id);
  const head = resolveHead(versions).head;
  const headCid = head ? head.cid : undefined;

  // For a sealed record the projection mixes inner data with the
  // envelope's signature — verify the stored signed object itself.
  const stored = await hybridStorage.get(obj.cid).catch(() => undefined);
  const signatureValid = await hybridStorage.verifyData((stored ?? obj) as any).catch(() => false);
  const { counted } = await countedBallots(serverView, kind, d.type === 'ballot' ? d.pollId : d.electionId);
  const inCount = counted.some((c) => c.cid === receiptCid);

  let status: ReceiptResult['status'];
  if (head?.data?.withdrawn === true) status = 'withdrawn';
  else if (inCount) status = 'counted';
  else if (headCid !== receiptCid) status = 'replaced';
  else status = 'not-counted';

  const log = communityId
    ? await logInclusion(serverView, communityId, receiptCid).catch(() => null)
    : null;
  const verified = signatureValid && status === 'counted';

  const position = log
    ? ` at position ${log.seq} of the community's signed log` +
      (log.witnesses.length ? `, witnessed by ${log.witnesses.length} member${log.witnesses.length === 1 ? '' : 's'}` : '')
    : '';
  const summary =
    status === 'counted'
      ? `Your ballot is counted${position ? ` and sits${position}` : ''}.`
      : status === 'replaced'
        ? 'This ballot was replaced by a newer ballot — check your latest receipt.'
        : status === 'withdrawn'
          ? 'This ballot was withdrawn and is not counted.'
          : 'This ballot was recorded but is not counted.';

  return {
    found: true,
    kind,
    ...(d.pollId !== undefined ? { pollId: d.pollId } : {}),
    ...(d.electionId !== undefined ? { electionId: d.electionId } : {}),
    signatureValid,
    status,
    optionIds: d.withdrawn ? [] : (d.selections ?? d.ranking ?? []),
    log,
    verified,
    summary,
  };
}
