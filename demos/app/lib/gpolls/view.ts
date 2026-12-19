/**
 * ADR 046: the read side of the built-in global polls — catalogue plus
 * the local account's per-poll state. NEVER exposes the poll secret, the
 * tag, or the outbox: responses carry only choice, ring size and counts.
 */
import {
  GPOLLS, gpollResults, selectRing, gpollAnswerSeq, GPOLL_CHANGE_MAX,
  type Gpoll, type GpollResults,
} from '../../../lib/core/gpolls';
import { pollPublicKey, pollTag } from '../../../lib/core/voting/ring';
import { serverView } from '../records/server-view';
import type { SignedObject } from '../../../lib/hybrid/storage/types';
import { getGpollSecrets } from './secrets';
import type { GpollDutySigner } from './duty';

export type GpollState =
  | 'no-account' | 'no-key-yet' | 'waiting-for-members' | 'ready' | 'key-conflict';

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

interface AnyRecord { data?: Record<string, any> }

const answersOf = async (pollId: string) =>
  (await serverView.heads('gpoll-answer', (d) => d.pollId === pollId)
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

/** Overall custody state for the account — drives the API + UI states. */
export async function gpollState(me: GpollDutySigner | null): Promise<GpollState> {
  if (!me) return 'no-account';
  const doc = await getGpollSecrets();
  if (doc.conflict) return 'key-conflict';
  if (!doc.secret) return 'no-key-yet';
  const myPub = pollPublicKey(doc.secret);
  const keys = await serverView.heads('poll-key', () => true).catch(() => []);
  const ring = selectRing(
    keys.map((h) => ({ pubKey: h.data.pubKey, timestamp: h.timestamp ?? 0, cid: h.cid })),
    myPub,
  );
  return ring ? 'ready' : 'waiting-for-members';
}

/** Per-poll view for the account. `me === null` yields catalogue-only
 *  fields (answered/pending false, no results). */
export async function gpollPollView(
  poll: Gpoll, me: GpollDutySigner | null,
): Promise<GpollPollView> {
  const base: GpollPollView = {
    id: poll.id, section: poll.section, question: poll.question,
    options: poll.options, kind: poll.kind,
    answered: false, pending: false,
  };
  if (!me) return base;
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
    // Prospective ring — the UI's {k} anonymity copy needs the number
    // before answering (same computation the POST will run).
    const keyHeads = await serverView.heads('poll-key', () => true).catch(() => []);
    base.ringSize = selectRing(
      keyHeads.map((h) => ({ pubKey: h.data.pubKey, timestamp: h.timestamp ?? 0, cid: h.cid })),
      pollPublicKey(doc.secret),
    )?.length;
  }
  return base;
}

export async function gpollListView(me: GpollDutySigner | null): Promise<{
  state: GpollState;
  polls: GpollPollView[];
}> {
  const [state, polls] = await Promise.all([
    gpollState(me),
    Promise.all(GPOLLS.map((p) => gpollPollView(p, me))),
  ]);
  return { state, polls };
}
