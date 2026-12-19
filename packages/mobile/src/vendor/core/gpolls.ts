/** @jest-environment node — pure TS, Node + Hermes. ADR 046: the
 *  built-in global polls (B→C→A→D) plus the shared tally and
 *  ring-choice helpers. Polls are synthesized, never records — ids,
 *  question text and options are fixed forever. A poll that is withdrawn
 *  is marked `retired`, never deleted or renumbered: it is no longer
 *  shown, answered or tallied, but devices on older versions still send
 *  answers to it and those must keep validating.
 */
import type { SignedObject } from '../hybrid/storage/types';

export interface Gpoll {
  id: string;
  section: 'B' | 'C' | 'A' | 'D';
  question: string;
  options: string[];
  kind: 'single' | 'ranked';
  /** Withdrawn by the owner; kept only so its answers still validate. */
  retired?: true;
}

/** Provisional ring size until the Hermes benchmark (open item). */
export const GPOLL_RING_N = 16;
/** A trailing partial bucket merges into the previous one: N..2N-1. */
export const GPOLL_RING_MAX = 2 * GPOLL_RING_N - 1;

/** One ring member may change an answer at most this many times — the
 *  signed `data.seq` on each gpoll-answer orders re-answers and caps
 *  them without trusting anyone's clock. */
export const GPOLL_CHANGE_MAX = 200;

/** A gpoll-answer's seq, or undefined when it is not an integer in
 *  1..GPOLL_CHANGE_MAX. Records without a valid seq are invalid
 *  ('bad-seq') and never counted by the tally. */
export function gpollAnswerSeq(d: unknown): number | undefined {
  const seq = (d as { seq?: unknown } | undefined)?.seq;
  return Number.isInteger(seq) && (seq as number) >= 1 && (seq as number) <= GPOLL_CHANGE_MAX
    ? (seq as number) : undefined;
}

/** Answer timestamps are coarsened to 10-minute buckets — exact write
 *  times are linkable metadata and answers are always open anyway.
 *  Ordering between a person's answers comes from the signed seq,
 *  not the timestamp. */
export const GPOLL_TIME_BUCKET_MS = 600_000;

/**
 * ADR 077: global poll results start again in 0.1.6. Answers stamped before
 * this moment are refused, left out of every tally and purged; anonymous
 * test answers could not be told apart from real ones. Set to the 0.1.6
 * release build time at release (see GPOLL_RESET_PLACEHOLDER).
 */
export const GPOLL_RESET_AT = Date.UTC(2026, 11, 16, 15, 0); // 0.1.6 release, 16 Dec 2026 15:00 UTC
/** True until the release sets GPOLL_RESET_AT; release notes refuse it. */
export const GPOLL_RESET_PLACEHOLDER = false;

/** A gpoll-answer from before the 0.1.6 restart. */
export function isPreResetAnswer(obj: { data?: any; timestamp?: number } | null | undefined): boolean {
  return obj?.data?.type === 'gpoll-answer' && (obj.timestamp ?? 0) < GPOLL_RESET_AT;
}

/** Envelope timestamp for a new gpoll-answer: the 10-minute bucket floor. */
export function gpollTimestamp(now: number): number {
  return Math.floor(now / GPOLL_TIME_BUCKET_MS) * GPOLL_TIME_BUCKET_MS;
}

const CATALOGUE: Gpoll[] = [
  { id: 'gpoll-01', section: 'B', kind: 'single',
    question: "What's the best part of an ordinary day?",
    options: ['Waking up rested', 'Sharing a meal', 'Time outdoors', 'Finishing something', 'Quiet evening', 'All of the above'] },
  { id: 'gpoll-02', section: 'B', kind: 'single',
    question: 'When did you last laugh until it hurt?',
    options: ['Today', 'This week', 'This month', 'Longer ago'] },
  { id: 'gpoll-03', section: 'B', kind: 'single',
    question: 'What do you reach for when you need comfort?',
    options: ['A person', 'Food or drink', 'Music', 'Nature', 'Faith or reflection', 'Sleep', 'All of the above'] },
  { id: 'gpoll-04', section: 'B', kind: 'single',
    question: "What's your favorite color?",
    options: ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink', 'Brown', 'Black', 'White', 'Another color'] },
  { id: 'gpoll-05', section: 'B', kind: 'single', retired: true, // owner, 2026-12-10
    question: "What's the most beautiful eye color?",
    options: ['Brown', 'Blue', 'Green', 'Hazel', 'Gray', 'Amber', "They're all beautiful"] },
  { id: 'gpoll-06', section: 'C', kind: 'single',
    question: 'Has a stranger ever been kind to you in a way you still remember?',
    options: ['Yes', 'No', 'Not sure'] },
  { id: 'gpoll-07', section: 'C', kind: 'single',
    question: 'Has someone outside your family taught you something that changed your life?',
    options: ['Yes', 'No'] },
  { id: 'gpoll-08', section: 'C', kind: 'single',
    question: 'Do you think most people would help a stranger in trouble?',
    options: ['Most would', 'Some would', 'Few would'] },
  { id: 'gpoll-09', section: 'C', kind: 'single',
    question: 'Would you help a stranger in trouble if you could?',
    options: ['Yes', 'Probably', 'Not sure'] },
  { id: 'gpoll-10', section: 'C', kind: 'single',
    question: 'Would you work alongside someone very different from you on something you both care about?',
    options: ['Yes', 'Probably', 'Not sure'] },
  { id: 'gpoll-11', section: 'A', kind: 'ranked',
    question: 'What do you most want for the children in your life?',
    options: ['Safety', 'Health', 'A good education', 'Happiness', 'Freedom to choose their path'] },
  { id: 'gpoll-12', section: 'A', kind: 'ranked',
    question: 'What makes a life feel good?',
    options: ['The people I love', 'Health', 'Purpose', 'Freedom', 'Peace and safety'] },
  { id: 'gpoll-13', section: 'A', kind: 'single',
    question: 'Who would you tell first about good news?',
    options: ['Parent', 'Partner', 'Friend', 'Sibling', 'Child', 'Someone else'] },
  { id: 'gpoll-14', section: 'A', kind: 'single',
    question: 'What do you most want for the elders in your life?',
    options: ['Health', 'Comfort', 'Company', 'Respect', 'Feeling useful', 'All of the above'] },
  { id: 'gpoll-15', section: 'A', kind: 'single',
    question: 'What makes a place feel like home?',
    options: ['The people', 'Feeling safe', 'Warmth and food', 'Memories', 'All of the above'] },
  { id: 'gpoll-16', section: 'D', kind: 'ranked',
    question: 'In 25 years, what do you most hope is better?',
    options: ['Health', 'Peace', 'The environment', 'Fairness', 'Education', 'How we treat each other'] },
  { id: 'gpoll-17', section: 'D', kind: 'ranked',
    question: 'What would you most like to leave behind?',
    options: ['People who are better off', 'Something I made', 'A kinder community', 'A healthier place'] },
  { id: 'gpoll-18', section: 'D', kind: 'single',
    question: 'Do you want more say over decisions that affect your community?',
    options: ['Yes', 'No', 'Not sure'] },
  { id: 'gpoll-19', section: 'D', kind: 'single',
    question: 'What gives you hope?',
    options: ['Young people', 'Kindness of strangers', 'Science and discovery', 'Faith', 'People working together', 'All of the above'] },
  { id: 'gpoll-20', section: 'D', kind: 'single',
    question: 'When people disagree, what helps most?',
    options: ['Listening first', 'Finding common ground', 'Time to think', 'Someone fair in the middle', 'All of the above'] },
];

/** The polls people see and answer, in display order. */
export const GPOLLS: Gpoll[] = CATALOGUE.filter((p) => !p.retired);

/** A current poll. Retired polls are not found. */
export function gpollById(id: unknown): Gpoll | undefined {
  return typeof id === 'string' ? GPOLLS.find((p) => p.id === id) : undefined;
}

/** Any poll ever published, retired ones included. Only for validating
 *  gpoll-answer records; everything people see uses gpollById / GPOLLS. */
export function gpollInCatalogue(id: unknown): Gpoll | undefined {
  return typeof id === 'string' ? CATALOGUE.find((p) => p.id === id) : undefined;
}

/** single → integer option index; ranked → permutation of all indices. */
export function validChoice(poll: Gpoll, choice: unknown): boolean {
  if (poll.kind === 'single') {
    return Number.isInteger(choice) && (choice as number) >= 0 && (choice as number) < poll.options.length;
  }
  if (!Array.isArray(choice) || choice.length !== poll.options.length) return false;
  const seen = new Set<number>();
  for (const c of choice) {
    if (!Number.isInteger(c) || c < 0 || c >= poll.options.length || seen.has(c)) return false;
    seen.add(c);
  }
  return true;
}

export interface GpollResults {
  respondents: number;
  kind: 'single' | 'ranked';
  /** single kind: answers per option index */
  counts?: number[];
  /** ranked kind: k points for a first rank … 1 for last, per option */
  points?: number[];
  /** ranked kind: people ranking each option first */
  firstChoice?: number[];
}

/**
 * Tally one poll over held `gpoll-answer` records. Grouped by tag: the
 * highest (seq, cid) answer is that person's — earlier re-answers are
 * replaced, never added. Records without a valid seq are ignored.
 */
export function gpollResults(answers: SignedObject<any>[], pollId: string): GpollResults | undefined {
  const poll = gpollById(pollId);
  if (!poll) return undefined;
  const latest = new Map<string, { seq: number; a: SignedObject<any> }>();
  for (const a of answers) {
    if (a?.data?.pollId !== pollId || typeof a?.data?.tag !== 'string') continue;
    if (isPreResetAnswer(a)) continue;
    const seq = gpollAnswerSeq(a.data);
    if (seq === undefined) continue;
    const prev = latest.get(a.data.tag);
    if (!prev || seq > prev.seq || (seq === prev.seq && a.cid > prev.a.cid)) {
      latest.set(a.data.tag, { seq, a });
    }
  }
  const respondents = latest.size;
  const k = poll.options.length;
  if (poll.kind === 'single') {
    const counts = new Array<number>(k).fill(0);
    for (const { a } of latest.values()) {
      const c = a.data.choice;
      if (Number.isInteger(c) && c >= 0 && c < k) counts[c]++;
    }
    return { respondents, kind: 'single', counts };
  }
  const points = new Array<number>(k).fill(0);
  const firstChoice = new Array<number>(k).fill(0);
  for (const { a } of latest.values()) {
    const c = a.data.choice;
    if (!validChoice(poll, c)) continue;
    (c as number[]).forEach((opt, rank) => { points[opt] += k - rank; });
    firstChoice[(c as number[])[0]]++;
  }
  return { respondents, kind: 'ranked', points, firstChoice };
}

/** A record view fragment that can list heads — serverView, the mobile
 *  validation view, or the site's memoryView. */
interface AnswerHeadsView {
  heads: (type: string, filter?: (d: any) => boolean) => Promise<SignedObject<any>[]>;
}

/**
 * A gpoll-answer's tally seat is already taken: a held answer for the
 * same (pollId, tag) at its seq or newer can never be displaced, so the
 * record is terminally 'superseded' — never stored, never retried, and
 * checked before the ring verify. `selfCid` excludes the record being
 * re-validated. Shared by the validator and the pending-drain re-check.
 */
export async function gpollAnswerSuperseded(
  view: AnswerHeadsView,
  data: unknown,
  selfCid?: string,
): Promise<boolean> {
  const d = data as { pollId?: unknown; tag?: unknown; seq?: unknown } | undefined;
  const seq = gpollAnswerSeq(d);
  if (seq === undefined || typeof d?.pollId !== 'string' || typeof d.tag !== 'string') {
    return false;
  }
  const held = await view.heads('gpoll-answer',
    (x) => x?.pollId === d.pollId && x?.tag === d.tag).catch(() => []);
  return held.some((a) => a.cid !== selfCid && !isPreResetAnswer(a) && (gpollAnswerSeq(a.data) ?? 0) >= seq);
}

/**
 * Cids of gpoll-answers for (pollId, tag) that are NOT the single winner
 * by (seq, cid) among the held answers ∪ {obj} — including obj.cid when
 * the just-stored record loses (it can never tally, so it goes too).
 * Answers with an invalid seq can never win and are always returned.
 * `view` is any heads-capable record view; [] for non-answer input.
 */
export async function nonWinningAnswerCids(
  view: AnswerHeadsView,
  obj: SignedObject<any>,
): Promise<string[]> {
  const d = obj?.data;
  if (d?.type !== 'gpoll-answer' ||
      typeof d.pollId !== 'string' || typeof d.tag !== 'string') return [];
  const held = await view.heads('gpoll-answer',
    (x) => x?.pollId === d.pollId && x?.tag === d.tag).catch(() => []);
  const all = [...held.filter((a) => a.cid !== obj.cid && !isPreResetAnswer(a)), obj];
  let winner: SignedObject<any> | undefined;
  let winnerSeq = -1;
  for (const a of all) {
    const s = gpollAnswerSeq(a.data);
    if (s === undefined) continue;
    if (s > winnerSeq || (s === winnerSeq && winner !== undefined && a.cid > winner.cid)) {
      winner = a; winnerSeq = s;
    }
  }
  return all.filter((a) => a !== winner).map((a) => a.cid);
}

/**
 * Ring choice (client policy). All held poll-key heads sorted by
 * (envelope timestamp, cid), cut into buckets of N; a trailing bucket
 * under N merges into the previous (ring size N..2N-1); under N keys in
 * total the ring is everyone. `priorRing` (the exact ring of this
 * person's earlier answer to the same poll, found by tag) is reused
 * unchanged so re-answers never narrow the anonymity set. Null when
 * fewer than 2 keys are registered or the signer is not among them.
 */
export function selectRing(
  keys: { pubKey: string; timestamp: number; cid: string }[],
  myPubKey: string,
  priorRing?: string[],
): string[] | null {
  if (priorRing) return priorRing;
  // Forked heads of one account's poll-key can surface the same pubKey
  // more than once — the ring is a set of members, so keep the first
  // occurrence in registration order.
  const seen = new Set<string>();
  const pubs = [...keys]
    .sort((a, b) => (a.timestamp - b.timestamp) || (a.cid < b.cid ? -1 : a.cid > b.cid ? 1 : 0))
    .map((k) => k.pubKey)
    .filter((p) => (seen.has(p) ? false : (seen.add(p), true)));
  if (pubs.length < 2 || !pubs.includes(myPubKey)) return null;
  if (pubs.length <= GPOLL_RING_N) return [...pubs].sort();
  const buckets: string[][] = [];
  for (let i = 0; i < pubs.length; i += GPOLL_RING_N) buckets.push(pubs.slice(i, i + GPOLL_RING_N));
  if (buckets.length > 1 && buckets[buckets.length - 1].length < GPOLL_RING_N) {
    buckets[buckets.length - 2].push(...buckets.pop()!);
  }
  const bucket = buckets.find((b) => b.includes(myPubKey));
  // The ring record is ascending-sorted canonical keys; bucket membership
  // was decided by registration order above.
  return bucket ? [...bucket].sort() : null;
}
