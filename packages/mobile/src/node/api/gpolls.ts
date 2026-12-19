/**
 * ADR 046 (H3): the built-in global polls — mobile port of
 * demos/app/lib/gpolls/view.ts + the POST /api/global-polls/[id]/answer
 * route. NEVER exposes the poll secret, the tag, or the outbox:
 * responses carry only choice, ring size and counts.
 */
import {
  GPOLLS, gpollById, gpollResults, gpollTimestamp, selectRing, validChoice,
  gpollAnswerSeq, GPOLL_CHANGE_MAX,
  type Gpoll, type GpollResults,
} from '../../vendor/core/gpolls';
import { pollPublicKey, pollTag, ringSign } from '../../vendor/core/voting/ring';
import { newBallotKey } from '../../vendor/core/voting/anon';
import type { SignedObject } from '../../vendor/hybrid/storage/types';
import { ApiError, me, view } from './common';
import { signAnon } from '../node';
import { runVotingDuty } from '../voting-duty';
import { getGpollSecrets, updateGpollSecrets } from '../gpoll-secrets';
import { gpollSigner } from '../gpoll-duty';

export type GpollState =
  | 'no-account' | 'no-key-yet' | 'waiting-for-members' | 'ready' | 'key-conflict';

/** Section titles + display order — verbatim from the spec's B→C→A→D
 *  section headings (same strings the web section shows). */
export const GPOLL_SECTIONS: Record<Gpoll['section'], string> = {
  B: 'Everyday common ground',
  C: 'Kindness and trust',
  A: 'What we want for the people we love',
  D: 'Hopes for the future',
};
export const GPOLL_SECTION_ORDER: Gpoll['section'][] = ['B', 'C', 'A', 'D'];

export interface GpollPollView {
  id: string;
  section: Gpoll['section'];
  question: string;
  options: string[];
  kind: Gpoll['kind'];
  answered: boolean;
  myChoice?: number | number[];
  /** Signed and queued in the relay outbox, not yet back through sync. */
  pending: boolean;
  /** My (held or pending) answers reached the GPOLL_CHANGE_MAX cap —
   *  the UI shows the limit copy and disables re-answering. */
  changeLimited?: boolean;
  ringSize?: number;
  results?: GpollResults;
}

const answersOf = async (pollId: string) =>
  (await view().heads('gpoll-answer', (d) => d.pollId === pollId)
    .catch(() => [])) as SignedObject<any>[];

const bySeq = (a: SignedObject<any>, b: SignedObject<any>) =>
  (gpollAnswerSeq(b.data) ?? -1) - (gpollAnswerSeq(a.data) ?? -1) ||
  b.cid.localeCompare(a.cid);

const myHeld = (answers: SignedObject<any>[], tag: string) =>
  answers
    .filter((a) => a.data.tag === tag)
    .sort(bySeq)[0];

/** Pending outbox record for a poll (the newest unsent answer). */
const pendingOf = (doc: { outbox?: { record: unknown }[] }, pollId: string) =>
  (doc.outbox ?? [])
    .map((e) => e.record as SignedObject<any>)
    .filter((r) => r?.data?.pollId === pollId)
    .sort(bySeq)[0];

/** Overall custody state for the account — drives the UI states. */
export async function gpollState(): Promise<GpollState> {
  if (!me()) return 'no-account';
  const doc = await getGpollSecrets();
  if (doc.conflict) return 'key-conflict';
  if (!doc.secret) return 'no-key-yet';
  const myPub = pollPublicKey(doc.secret);
  const keys = await view().heads('poll-key', () => true).catch(() => []);
  const ring = selectRing(
    keys.map((h) => ({ pubKey: h.data.pubKey, timestamp: h.timestamp ?? 0, cid: h.cid })),
    myPub,
  );
  return ring ? 'ready' : 'waiting-for-members';
}

/** Per-poll view for the account. Locked → catalogue-only fields. */
async function gpollPollView(poll: Gpoll): Promise<GpollPollView> {
  const base: GpollPollView = {
    id: poll.id, section: poll.section, question: poll.question,
    options: poll.options, kind: poll.kind,
    answered: false, pending: false,
  };
  if (!me()) return base;
  const doc = await getGpollSecrets();
  if (!doc.secret) return base;
  const tag = pollTag(doc.secret, poll.id);
  const answers = await answersOf(poll.id);
  const held = myHeld(answers, tag);
  const pending = pendingOf(doc, poll.id);
  // A newer held answer (e.g. written on another device of the same
  // account, or a peer's re-delivery) supersedes a still-unsent pending
  // one at the same or lower seq — per person, not per device.
  const mine = pending &&
    (!held || (gpollAnswerSeq(pending.data) ?? -1) >= (gpollAnswerSeq(held.data) ?? -1))
    ? pending
    : held;
  base.answered = !!mine;
  base.pending = !!pending;
  base.changeLimited = Math.max(
    gpollAnswerSeq(held?.data) ?? 0, gpollAnswerSeq(pending?.data) ?? 0,
  ) >= GPOLL_CHANGE_MAX;
  if (mine) {
    base.myChoice = mine.data.choice;
    base.ringSize = Array.isArray(mine.data.ring) ? mine.data.ring.length : undefined;
  }
  if (base.answered) {
    // My pending answer replaces my tag's held entry so the tally shows
    // my contribution at once; a held answer already counts itself.
    const pool = mine === pending
      ? [...answers.filter((a) => a.data.tag !== tag), pending]
      : answers;
    base.results = gpollResults(pool, poll.id);
  } else {
    // Prospective ring — the {k} anonymity copy needs the number before
    // answering (same computation answerGlobalPoll will run).
    const keyHeads = await view().heads('poll-key', () => true).catch(() => []);
    base.ringSize = selectRing(
      keyHeads.map((h) => ({ pubKey: h.data.pubKey, timestamp: h.timestamp ?? 0, cid: h.cid })),
      pollPublicKey(doc.secret),
    )?.length;
  }
  return base;
}

/** GET /api/global-polls equivalent — catalogue in order + my state. */
export async function listGlobalPolls(): Promise<{
  state: GpollState;
  polls: GpollPollView[];
}> {
  const [state, polls] = await Promise.all([
    gpollState(),
    Promise.all(GPOLLS.map((p) => gpollPollView(p))),
  ]);
  return { state, polls };
}

/** GET /api/global-polls/[id] equivalent. */
export async function getGlobalPoll(id: string): Promise<{
  state: GpollState;
  poll: GpollPollView;
}> {
  const poll = gpollById(id);
  if (!poll) throw new ApiError('not-found');
  const [state, p] = await Promise.all([gpollState(), gpollPollView(poll)]);
  return { state, poll: p };
}

/**
 * POST /api/global-polls/[id]/answer equivalent — signs a gpoll-answer
 * with a fresh one-time ballotKey + LSAG ring signature, engine-
 * validates it via signAnon, and queues it in the encrypted relay
 * outbox. The record is NEVER stored locally — it is held only once it
 * comes back through sync after 2 relay hops. A re-answer reuses the
 * exact ring of the earlier answer (found by tag); a newer answer
 * replaces any unsent one for the same poll.
 *
 * Throws ApiError: 'not-found' (unknown poll), 'invalid' (bad choice),
 * 'device-locked', 'rejected' with reason 'key-conflict' |
 * 'no-key-yet' | 'change-limit' | 'waiting-for-members' | the engine
 * reason.
 */
export async function answerGlobalPoll(
  id: string, choice: unknown,
): Promise<{ pending: true; ringSize: number }> {
  const poll = gpollById(id);
  if (!poll) throw new ApiError('not-found');
  if (!validChoice(poll, choice)) throw new ApiError('invalid', 'bad-choice');
  const signer = gpollSigner();
  if (!signer) throw new ApiError('device-locked');
  const doc = await getGpollSecrets();
  if (doc.conflict) throw new ApiError('rejected', 'key-conflict');
  if (!doc.secret) throw new ApiError('rejected', 'no-key-yet');
  const secret = doc.secret;
  const tag = pollTag(secret, poll.id);
  const myPub = pollPublicKey(secret);

  // Reuse the exact ring of my earlier answer to this poll — a held
  // one, or the unsent pending one in the outbox.
  const held = (await view().heads('gpoll-answer',
    (d) => d.pollId === poll.id && d.tag === tag).catch(() => [])) as SignedObject<any>[];
  const latestHeld = [...held].sort(bySeq)[0];
  const pending = (doc.outbox ?? [])
    .map((e) => e.record as SignedObject<any>)
    .filter((r) => r?.data?.pollId === poll.id)
    .sort(bySeq)[0];
  // Next seq = 1 + the max over my held answers for this poll/tag and my
  // queued outbox answers for this poll — signed inside data, so a peer
  // cannot rewrite it without breaking the envelope.
  const nextSeq = 1 + Math.max(
    ...held.map((a) => gpollAnswerSeq(a.data) ?? 0),
    ...(doc.outbox ?? [])
      .map((e) => gpollAnswerSeq((e.record as SignedObject<any>)?.data) ?? 0),
    0,
  );
  if (nextSeq > GPOLL_CHANGE_MAX) throw new ApiError('rejected', 'change-limit');
  let ring: string[] | null =
    (pending?.data?.ring as string[] | undefined) ??
    (latestHeld?.data?.ring as string[] | undefined) ??
    null;
  if (!ring) {
    const keyHeads = await view().heads('poll-key', () => true).catch(() => []);
    ring = selectRing(
      keyHeads.map((h) => ({ pubKey: h.data.pubKey, timestamp: h.timestamp ?? 0, cid: h.cid })),
      myPub,
    );
  }
  if (!ring) throw new ApiError('not-eligible', 'waiting-for-members');

  const { privateKey, ballotKey } = newBallotKey();
  const { ringSig } = ringSign({
    pollId: poll.id, choice, ring, ballotKey, secretHex: secret,
  });
  // Ordering comes from the signed seq; the envelope ts is only a coarse
  // 10-minute bucket for privacy.
  const ts = gpollTimestamp(Date.now());
  let signed: SignedObject<any>;
  try {
    signed = await signAnon({
      type: 'gpoll-answer',
      id: `gpoll-answer|${poll.id}|${tag}|${ballotKey}`,
      pollId: poll.id, choice, ring, tag, ringSig, ballotKey, seq: nextSeq,
    }, privateKey, undefined, ts);
  } catch (e) {
    // Engine rejection (e.g. a ring key the local view doesn't hold yet).
    throw new ApiError('rejected', (e as Error)?.message || 'rejected');
  }
  await updateGpollSecrets((cur) => {
    cur.outbox = (cur.outbox ?? []).filter((e) =>
      (e.record as SignedObject<any>)?.data?.pollId !== poll.id);
    cur.outbox.push({ cid: signed.cid, record: signed, attempts: 0 });
    return cur;
  });
  // Kick a duty pass so the outbox flushes without waiting for the
  // interval (still strict-wait when no route exists). Skipped under
  // Jest — the fire-and-forget pass could outlive the test environment,
  // and the tests drive the duty explicitly.
  if (!process.env.JEST_WORKER_ID) void runVotingDuty().catch(() => {});
  return { pending: true, ringSize: ring.length };
}
