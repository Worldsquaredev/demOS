import { NextResponse } from 'next/server';
import { requireUnlockedSession } from '../../../device/_util';
import {
  gpollById, validChoice, selectRing, gpollTimestamp, gpollAnswerSeq, GPOLL_CHANGE_MAX,
} from '../../../../../lib/core/gpolls';
import { newBallotKey } from '../../../../../lib/core/voting/anon';
import { pollPublicKey, pollTag, ringSign } from '../../../../../lib/core/voting/ring';
import hybridStorage from '../../../../lib/hybrid-storage';
import { serverView } from '../../../../lib/records/server-view';
import { getGpollSecrets, updateGpollSecrets } from '../../../../lib/gpolls/secrets';
import { gpollSigner } from '../../../../lib/gpolls/duty';
import type { SignedObject } from '../../../../../lib/hybrid/storage/types';

// POST /api/global-polls/[id]/answer — ADR 046. Signs a gpoll-answer
// with a fresh one-time ballotKey + LSAG ring signature, engine-validates
// it, and queues it in the encrypted relay outbox. The record is NEVER
// stored locally — it is held only once it comes back through sync
// after 2 relay hops. A re-answer reuses the exact ring of the earlier
// answer (found by tag) so linked answers can't narrow the anonymity
// set; a newer answer replaces any unsent one for the same poll.
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const unauthorized = await requireUnlockedSession();
  if (unauthorized) return unauthorized;
  const { id } = await params;
  const poll = gpollById(id);
  if (!poll) return NextResponse.json({ error: 'unknown-poll' }, { status: 404 });
  const body = await req.json().catch(() => null);
  const choice = body?.choice;
  if (!validChoice(poll, choice)) {
    return NextResponse.json({ error: 'bad-choice', state: 'ready' }, { status: 400 });
  }
  const me = gpollSigner();
  if (!me) {
    return NextResponse.json({ error: 'no-account', state: 'no-account' }, { status: 409 });
  }
  const doc = await getGpollSecrets();
  if (doc.conflict) {
    return NextResponse.json({ error: 'key-conflict', state: 'key-conflict' }, { status: 409 });
  }
  if (!doc.secret) {
    return NextResponse.json({ error: 'no-key-yet', state: 'no-key-yet' }, { status: 409 });
  }
  const secret = doc.secret;
  const tag = pollTag(secret, poll.id);
  const myPub = pollPublicKey(secret);

  // Reuse the exact ring of my earlier answer to this poll — a held one,
  // or the unsent pending one in the outbox.
  const held = (await serverView.heads('gpoll-answer',
    (d) => d.pollId === poll.id && d.tag === tag).catch(() => [])) as SignedObject<any>[];
  const latestHeld = [...held].sort((a, b) =>
    (gpollAnswerSeq(b.data) ?? -1) - (gpollAnswerSeq(a.data) ?? -1) ||
    b.cid.localeCompare(a.cid))[0];
  const pending = (doc.outbox ?? [])
    .map((e) => e.record as SignedObject<any>)
    .filter((r) => r?.data?.pollId === poll.id)
    .sort((a, b) =>
      (gpollAnswerSeq(b.data) ?? -1) - (gpollAnswerSeq(a.data) ?? -1) ||
      b.cid.localeCompare(a.cid))[0];
  // Next seq = 1 + the max over my held answers for this poll/tag and my
  // queued outbox answers for this poll — signed inside data, so a peer
  // cannot rewrite it without breaking the envelope.
  const nextSeq = 1 + Math.max(
    ...held.map((a) => gpollAnswerSeq(a.data) ?? 0),
    ...((doc.outbox ?? [])
      .map((e) => gpollAnswerSeq((e.record as SignedObject<any>)?.data) ?? 0)),
    0,
  );
  if (nextSeq > GPOLL_CHANGE_MAX) {
    return NextResponse.json({ error: 'change-limit' }, { status: 409 });
  }
  let ring: string[] | null =
    (pending?.data?.ring as string[] | undefined) ??
    (latestHeld?.data?.ring as string[] | undefined) ??
    null;
  if (!ring) {
    const keyHeads = await serverView.heads('poll-key', () => true).catch(() => []);
    ring = selectRing(
      keyHeads.map((h) => ({ pubKey: h.data.pubKey, timestamp: h.timestamp ?? 0, cid: h.cid })),
      myPub,
    );
  }
  if (!ring) {
    return NextResponse.json(
      { error: 'waiting-for-members', state: 'waiting-for-members' }, { status: 409 });
  }

  const { privateKey, ballotKey } = newBallotKey();
  const { ringSig } = ringSign({
    pollId: poll.id, choice, ring, ballotKey, secretHex: secret,
  });
  // Ordering comes from the signed seq; the envelope ts is only a coarse
  // 10-minute bucket for privacy.
  const ts = gpollTimestamp(Date.now());
  let signed: SignedObject<any>;
  try {
    signed = await hybridStorage.signAnon({
      type: 'gpoll-answer',
      id: `gpoll-answer|${poll.id}|${tag}|${ballotKey}`,
      pollId: poll.id, choice, ring, tag, ringSig, ballotKey, seq: nextSeq,
    }, privateKey, undefined, ts);
  } catch (e) {
    // Engine rejection (e.g. a ring key the local view doesn't hold yet).
    return NextResponse.json(
      { error: (e as Error)?.message || 'rejected' }, { status: 422 });
  }
  await updateGpollSecrets((cur) => {
    cur.outbox = (cur.outbox ?? []).filter((e) =>
      (e.record as SignedObject<any>)?.data?.pollId !== poll.id);
    cur.outbox.push({ cid: signed.cid, record: signed, attempts: 0 });
    return cur;
  });
  // Kick a duty pass so the outbox flushes without waiting for the
  // interval (still strict-wait when no route exists). Skipped under
  // Jest — the fire-and-forget import would outlive the test
  // environment (post-teardown logging makes the suite exit 1), and
  // the tests drive the duty explicitly.
  if (!process.env.JEST_WORKER_ID) {
    void import('../../../../lib/voting/duty')
      .then((m) => m.runVotingDuty()).catch(() => {});
  }
  return NextResponse.json({ ok: true, pending: true, ringSize: ring.length });
}
