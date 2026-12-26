/**
 * M4b — anonymous-voting record helpers (ADR 037). Pure functions over a
 * ReplicaView; the engine rules for the six new record types live in
 * records/validators.ts. No storage, no network, Node + Hermes.
 *
 * Panel: a deterministic draw (seed = earliest open version's cid) picks
 * up to PANEL_POOL members; the first `shareholders` of the pool hold
 * Shamir shares of each ballot key. Panel membership is fixed per vote —
 * never re-drawn per voter, which would link ballots to request patterns.
 */
import { secp256k1 } from '@noble/curves/secp256k1';
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes, bytesToUtf8 } from '@noble/hashes/utils';
import type { SignedObject } from '../../hybrid/storage/types';
import type { ReplicaView } from '../records/types';
import { resolveHead } from '../records/heads';
import { dropUnloggedRetractions } from '../records/logchain';
import { drawOrder } from './panel';
import { randomSecret, split, combine } from './shamir';
import { pubKeyToAddress, wrapContentKey, unwrapContentKey, type KeyWrap } from '../records/sealed';
import { canonicalClose, effectiveEnd, stageOfPollId, stagePolls } from '../governance/flow';
import { effectiveRules, firstPublishedAt, membersOf } from '../records/views';
import { cryptoCache } from '../records/crypto-cache';

export const PANEL_POOL = 10;
const panelDrawMemo = cryptoCache<string[]>(32);

/** First t members of the fixed pool order that issued a valid token —
 *  keeps signer sets identical across voters so the signer list can't
 *  narrow the anonymity set to "voters this panel member served". */
export function canonicalSigners(
  pool: string[], validIssuers: Iterable<string>, t: number,
): string[] {
  const ok = validIssuers instanceof Set ? validIssuers : new Set(validIssuers);
  return pool.filter((id) => ok.has(id)).slice(0, t);
}

/** Unlocked anonymous choices → the legacy per-option vote shape
 *  ({userId, optionId, rank}) that computePollResults / election tallies
 *  already consume. The ballot cid stands in for the voter id — it is
 *  what groups a voter's option rows into one ranked ballot. */
export function anonPollVotes(
  choices: { cid: string; selections?: string[]; ranking?: string[]; note?: string }[],
): { userId: string; optionId: string; rank: number | null }[] {
  const out: { userId: string; optionId: string; rank: number | null }[] = [];
  for (const c of choices) {
    const ids = c.ranking ?? c.selections ?? [];
    ids.forEach((optionId, i) =>
      out.push({ userId: c.cid, optionId, rank: c.ranking ? i + 1 : null }));
  }
  return out;
}

export function panelParams(m: number): { t: number; shareholders: number; maxRequests: number } {
  if (m >= 5) return { t: 3, shareholders: 5, maxRequests: 5 };
  const t = Math.floor(m / 2) + 1;
  // maxRequests < 2t makes a second usable token impossible (a voter
  // would need t issues for each of two ballots but the panel grants
  // issues to at most maxRequests request ids).
  return { t, shareholders: m, maxRequests: Math.min(m, 2 * t - 1) };
}

/** cid of the earliest open-state version carrying eligibleVoterIds —
 *  the deterministic draw seed. Stage polls (ids `${proposalId}|stage…`)
 *  instead seed from the deterministic poll id and the proposal root
 *  cid: raced versions of one stage poll must draw the same panel on
 *  every node, whatever version won locally. */
export async function voteSeed(
  view: ReplicaView, kind: 'poll' | 'election', id: string,
): Promise<string | undefined> {
  const open = (d: any) =>
    (kind === 'poll' ? d.status === 'PUBLISHED'
      : d.status === 'IN_PROGRESS' || d.status === 'SCHEDULED') &&
    Array.isArray(d.eligibleVoterIds);
  const versions = (await view.versions(kind, id)).filter((v) => open(v.data));
  if (!versions.length) return undefined;
  if (kind === 'poll' && isStagePoll(versions[0].data)) {
    return (await stagePanelInputs(view, versions[0].data))?.seed;
  }
  versions.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
  return versions[0].cid;
}

/** A poll whose id is a governance stage id (`${proposalId}|stage`). */
function isStagePoll(d: any): boolean {
  return typeof d?.proposalId === 'string' &&
    stageOfPollId(d.proposalId, d.id) !== null;
}

/** Deterministic moment the electorate of a stage poll is snapshotted
 *  at — the effective close of the previous stage (or the proposal's
 *  publish for the first stage; discussion end for a plain vote).
 *  Undefined while the previous stage is not visible here yet. */
async function stageStartMs(
  view: ReplicaView, proposalId: string, pollId: string,
  proposalRoot: SignedObject<any>, communityId: string,
): Promise<number | undefined> {
  const info = stageOfPollId(proposalId, pollId);
  if (!info) return undefined;
  const publish = (await firstPublishedAt(view, proposalId)) ?? proposalRoot.timestamp ?? 0;
  const polls = await stagePolls(view, proposalId);
  const consentEnds = async () => {
    const consents = polls.filter((p) =>
      stageOfPollId(proposalId, p.data.id)?.stage === 'consent');
    if (!consents.length) return undefined;
    return effectiveEnd(view, consents[consents.length - 1]);
  };
  switch (info.stage) {
    case 'consent': {
      const round = info.round ?? 1;
      if (round <= 1) return publish;
      const prev = polls.find((p) => {
        const i = stageOfPollId(proposalId, p.data.id);
        return i?.stage === 'consent' && (i.round ?? 1) === round - 1;
      });
      if (!prev) return undefined;
      // 5c/A: when the previous round was superseded by a text
      // revision, this round's electorate snapshots at the bumping
      // version's timestamp (author-only edits keep it deterministic).
      const versions = (await view.versions('proposal', proposalId))
        .sort((a, b) =>
          (a.timestamp ?? 0) - (b.timestamp ?? 0) || (a.cid < b.cid ? -1 : 1));
      const bump = versions.find((v) =>
        (v.data.revision ?? 0) > (prev.data.proposalRevision ?? 0));
      if (bump && (bump.timestamp ?? 0) < (await effectiveEnd(view, prev))) {
        return bump.timestamp ?? 0;
      }
      return effectiveEnd(view, prev);
    }
    case 'objection-vote':
      return consentEnds();
    case 'vote': {
      const ce = await consentEnds();
      if (ce !== undefined) return ce;
      const rules = await effectiveRules(view, communityId, publish);
      return publish + rules.discussionPeriodDays * 86_400_000;
    }
    case 'choice': {
      // 5c/D+E: the electorate snapshots at the cutoff — the effective
      // end of the last consent round, the discussion end for
      // majority/supermajority, or publish for an options proposal
      // that went straight to the choice.
      if (Array.isArray(proposalRoot.data?.options) && proposalRoot.data.options.length) {
        return publish;
      }
      const ce = await consentEnds();
      if (ce !== undefined) return ce;
      const rules = await effectiveRules(view, communityId, publish);
      return publish + rules.discussionPeriodDays * 86_400_000;
    }
    case 'challenge-vote': {
      const prior = polls.filter((p) => p.data.id !== pollId);
      if (prior.length) return effectiveEnd(view, prior[prior.length - 1]);
      const challenge = await view.head('challenge', `${proposalId}|challenge`);
      return challenge?.timestamp ?? publish;
    }
    default:
      return undefined;
  }
}

/** Panel inputs shared by every node for a stage poll: the seed is the
 *  deterministic poll id plus the proposal root cid, and the electorate
 *  is the joined membership at the stage's deterministic start — never
 *  taken from whichever raced version this node happens to hold. */
async function stagePanelInputs(
  view: ReplicaView, d: any,
): Promise<{ seed: string; eligible: string[] } | undefined> {
  const proposalId = d.proposalId as string;
  // Rules-run polls decide a role, not a proposal — no proposal root
  // exists. The poll record itself carries the electorate snapshot; the
  // seed is the earliest held version's cid, the same raced-version
  // rule non-stage polls use.
  const info = stageOfPollId(proposalId, d.id);
  if (info && (info.stage === 'election' || info.stage === 'removal')) {
    // Deterministic-content seed: hash only what every honest raced
    // genesis is forced to carry identically — the poll id (proposal,
    // stage, round are all in it), the electorate the validator pins
    // to the joined membership at write, and the pinned options and
    // ballot shape. cids, timestamps, signatures, authors — and the
    // ruleSnapshot and window bounds an honest raced write may
    // legitimately vary (the adoption grace and author-chosen endDate)
    // — stay out. Raced geneses then draw the same panel whichever one
    // wins locally, and grinding a low cid gains nothing.
    const vs = (await view.versions('poll', d.id))
      .sort((a, b) => (a.cid < b.cid ? -1 : 1));
    const genesis = vs.filter((v) => !v.previousCid);
    // A genesis with children is a real chain root — it wins over a
    // stray raced genesis (children lock the id at ingest too).
    const root = genesis.find((g) => vs.some((v) => v.previousCid === g.cid))
      ?? genesis[0] ?? vs[0];
    if (!root || !Array.isArray(root.data.eligibleVoterIds)) {
      return undefined;
    }
    const eligible = [...(root.data.eligibleVoterIds as string[])].sort();
    const pinned = JSON.stringify({
      id: d.id,
      eligible,
      options: ((root.data.options ?? []) as { id?: string; text?: string }[])
        .map((o) => [o.id, o.text]),
      pollType: root.data.pollType,
      anonymous: root.data.anonymous === true,
    });
    return { seed: bytesToHex(sha256(utf8ToBytes(pinned))), eligible };
  }
  const roots = (await view.versions('proposal', proposalId))
    .sort((a, b) =>
      (a.timestamp ?? 0) - (b.timestamp ?? 0) || (a.cid < b.cid ? -1 : 1));
  if (!roots.length) return undefined;
  const start = await stageStartMs(view, proposalId, d.id, roots[0], d.communityId);
  if (start === undefined) return undefined;
  const eligible = [...(await membersOf(view, d.communityId, start)).keys()].sort();
  return { seed: `${d.id}|${roots[0].cid}`, eligible };
}

interface VotePanel {
  seed: string;
  /** Electorate of the seed version (earliest open version). */
  eligible: string[];
  pool: string[];
  shareholders: string[];
  t: number;
  maxRequests: number;
}

/** This account's anonymous voting key for the vote is lost when
 *  token-request records it published exist but no secrets request on
 *  this device pairs with them — issuers keep serving issues for
 *  blinded values the device can no longer unblind, so no token can
 *  ever complete. `requests` are the device's secrets requests
 *  (undefined = the secrets are gone entirely). A fresh re-request is
 *  refused: same deterministic ids, different blinded values collide
 *  id-exists and would weaken the double-vote guard. */
export async function votingKeyLost(
  view: ReplicaView, kind: 'poll' | 'election', id: string,
  accountId: string,
  requests: { panelId: string; blinded: string }[] | undefined,
): Promise<boolean> {
  const vb = `${kind}:${id}`;
  const stored = await view.heads('token-request', (d) =>
    `${d.voteKind}:${d.voteId}` === vb && d.voterId === accountId);
  if (!stored.length) return false;
  if (!requests?.length) return true;
  const mine = new Map(requests.map((r) => [r.panelId, r.blinded]));
  return stored.some((r) => mine.get(r.data.panelId) !== r.data.blinded);
}

export async function votePanel(
  view: ReplicaView, kind: 'poll' | 'election', id: string,
): Promise<VotePanel | undefined> {
  const open = (d: any) =>
    (kind === 'poll' ? d.status === 'PUBLISHED'
      : d.status === 'IN_PROGRESS' || d.status === 'SCHEDULED') &&
    Array.isArray(d.eligibleVoterIds);
  const versions = (await view.versions(kind, id)).filter((v) => open(v.data));
  if (!versions.length) return undefined;
  let seed: string; let eligible: string[];
  if (kind === 'poll' && isStagePoll(versions[0].data)) {
    const stage = await stagePanelInputs(view, versions[0].data);
    if (!stage) return undefined;
    seed = stage.seed;
    eligible = stage.eligible;
  } else {
    versions.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    seed = versions[0].cid;
    eligible = versions[0].data.eligibleVoterIds as string[];
  }
  const params = panelParams(eligible.length);
  const key = eligible.every((id) => typeof id === 'string' && !/[,|]/.test(id))
    ? `${seed}|${eligible.length}|${eligible.join(',')}`
    : undefined;
  let pool = key === undefined ? undefined : panelDrawMemo.get(key);
  if (!pool) {
    pool = drawOrder(seed, eligible).slice(0, Math.min(eligible.length, PANEL_POOL));
    if (key !== undefined) panelDrawMemo.set(key, pool);
  }
  return {
    seed, eligible, pool: [...pool],
    shareholders: pool.slice(0, params.shareholders),
    t: params.t, maxRequests: params.maxRequests,
  };
}

/* --------------------------- ballot key --------------------------- */

/** One-time secp256k1 ballot key — the same address scheme devices use
 *  (publicKey fields carry the 0x address, signatures recover to it). */
export function newBallotKey(): { privateKey: string; ballotKey: string } {
  for (;;) {
    const sk = randomBytes(32);
    const pub = secp256k1.getPublicKey(sk, false);
    const address = pubKeyToAddress(bytesToHex(pub));
    if (address) return { privateKey: `0x${bytesToHex(sk)}`, ballotKey: address };
  }
}

/** Coarse ballot timestamp: floor to the hour, clamped into the vote
 *  window — limits timing correlation without leaving the window. */
export function coarseTimestamp(now: number, start: number, end: number): number {
  const hour = Math.floor(now / 3600000) * 3600000;
  return Math.min(Math.max(hour, start), end);
}

/** Coarse reveal timestamp: floored to the hour like ballot timestamps but
 *  always AFTER close — a reveal inside the vote window is invalid, so the
 *  clamp is end + 1, not the window. */
export function revealTimestamp(now: number, end: number): number {
  const hour = Math.floor(now / 3600000) * 3600000;
  return Math.max(hour, end + 1);
}

/* ---------------------------- choice seal ---------------------------- */

const choiceAad = (voteKind: string, voteId: string, ballotKey: string) =>
  utf8ToBytes(`${voteKind}:${voteId}|${ballotKey}`);

export interface HolderSpec { accountId: string; devicePubKeys: string[] }

/** Encrypt the voter's choice under a fresh key; Shamir-split the key to
 *  the shareholders, each share wrapped to EVERY device pubkey of its
 *  holder (AAD = holder accountId, same as community-key wraps). */
export function sealChoice(input: {
  voteKind: string; voteId: string; ballotKey: string;
  choice: { selections?: string[]; ranking?: string[]; note?: string };
  holders: HolderSpec[]; t: number;
}): { fields: { holders: string[]; keyHash: string; nonce: string; ciphertext: string; shares: { holder: string; x: number; wraps: KeyWrap[] }[] }; key: string } {
  const key = bytesToHex(randomSecret());
  const keyHash = bytesToHex(sha256(hexToBytes(key)));
  const nonce = randomBytes(24);
  const ct = xchacha20poly1305(hexToBytes(key), nonce, choiceAad(input.voteKind, input.voteId, input.ballotKey))
    .encrypt(utf8ToBytes(JSON.stringify(input.choice)));
  const parts = split(hexToBytes(key), input.t, input.holders.length);
  const shares = parts.map((s, i) => ({
    holder: input.holders[i].accountId,
    x: s.x,
    wraps: input.holders[i].devicePubKeys.map((pk) => wrapContentKey(input.holders[i].accountId, pk, s.y)),
  }));
  return {
    fields: {
      holders: input.holders.map((h) => h.accountId),
      keyHash,
      nonce: bytesToHex(nonce),
      ciphertext: bytesToHex(ct),
      shares,
    },
    key,
  };
}

/** Open one wrapped share with the holder's device private key. */
export function openShare(
  share: { holder: string; x: number; wraps: KeyWrap[] },
  holderAccountId: string, devicePrivateKey: string,
): { x: number; y: string } | null {
  for (const w of share.wraps ?? []) {
    const y = unwrapContentKey(devicePrivateKey, holderAccountId, w);
    if (y) return { x: share.x, y };
  }
  return null;
}

/* ------------------------ sealed reveal keys ------------------------- */

/** A reveal key sealed to a private community's content key — served
 *  openly like the ballot itself, but only members holding that epoch
 *  can recover `key`. */
export interface SealedRevealKey { epoch: number; nonce: string; ciphertext: string }

const revealAad = (voteKind: string, voteId: string, ballotCid: string) =>
  utf8ToBytes(`${voteKind}:${voteId}|${ballotCid}`);

export function sealRevealKey(input: {
  contentKeyHex: string; epoch: number;
  voteKind: string; voteId: string; ballotCid: string; key: string;
}): SealedRevealKey {
  const nonce = randomBytes(24);
  const ciphertext = xchacha20poly1305(
    hexToBytes(input.contentKeyHex), nonce,
    revealAad(input.voteKind, input.voteId, input.ballotCid),
  ).encrypt(hexToBytes(input.key));
  return { epoch: input.epoch, nonce: bytesToHex(nonce), ciphertext: bytesToHex(ciphertext) };
}

/** Recover a reveal's `key` hex from a sealedKey, or null. */
export function openRevealKey(
  sealed: SealedRevealKey, contentKeyHex: string,
  voteKind: string, voteId: string, ballotCid: string,
): string | null {
  try {
    const pt = xchacha20poly1305(
      hexToBytes(contentKeyHex), hexToBytes(sealed.nonce),
      revealAad(voteKind, voteId, ballotCid),
    ).decrypt(hexToBytes(sealed.ciphertext));
    return bytesToHex(pt);
  } catch {
    return null;
  }
}

/** Host hook: resolves an anon-reveal record to its plaintext `key` hex
 *  when this node holds the material (public `key`, or the private
 *  community's content key for `sealedKey`). Registered by the app's
 *  envelope layer; nodes without it simply can't unlock sealed reveals. */
export type RevealKeyResolver = (
  view: ReplicaView, reveal: SignedObject<any>,
) => Promise<string | null>;
let revealKeyResolver: RevealKeyResolver | null = null;
export function setRevealKeyResolver(fn: RevealKeyResolver | null): void {
  revealKeyResolver = fn;
}

/** Decrypt a sealed choice; checks sha256(key) === keyHash first. */
export function openChoice(
  data: { keyHash: string; nonce: string; ciphertext: string; voteKind: string; voteId: string; ballotKey: string },
  key: string,
): { selections?: string[]; ranking?: string[]; note?: string } | null {
  try {
    if (bytesToHex(sha256(hexToBytes(key))) !== data.keyHash) return null;
    const pt = xchacha20poly1305(
      hexToBytes(key), hexToBytes(data.nonce),
      choiceAad(data.voteKind, data.voteId, data.ballotKey),
    ).decrypt(hexToBytes(data.ciphertext));
    const parsed = JSON.parse(bytesToUtf8(pt));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const note = typeof parsed.note === 'string' ? parsed.note : undefined;
    return { selections: parsed.selections, ranking: parsed.ranking, note };
  } catch {
    return null;
  }
}

/* ------------------------------ tally ------------------------------- */

/** How long after the FIRST seal a later seal may still contribute to
 *  the counted set. The bound is relative to the earliest seal seen —
 *  never to the effective end — so a vote whose panel was offline at
 *  the close can still be counted when its devices come back. */
export const SEAL_WINDOW_MS = 24 * 3600_000;

/** Sealed finality (5b/E): the counted set once the result is final.
 *  A valid decision-close is the whole answer — its list alone counts
 *  and seals cannot add a ballot it never saw. Otherwise the counted
 *  set is the union of valid seals written within SEAL_WINDOW_MS of
 *  the earliest seal's timestamp; it is final once every panel
 *  shareholder has sealed or that window has passed. Until then the
 *  tally stays 'sealing' and shows nothing — published counts must
 *  never move afterwards. */
export async function sealCounted(
  view: ReplicaView, kind: 'poll' | 'election', id: string,
  shareholders: string[] | undefined, end: number, now: number,
): Promise<{ final: boolean; cids: Set<string> }> {
  if (kind === 'poll') {
    const close = await canonicalClose(view, id);
    if (close) {
      return { final: true, cids: new Set((close.data.ballotCids ?? []) as string[]) };
    }
  }
  const seals = (await view.heads('tally-seal',
    (d) => d.voteKind === kind && d.voteId === id))
    .filter((s) =>
      (s.timestamp ?? 0) >= end &&
      (!shareholders || shareholders.includes(s.data.authorId)));
  if (!seals.length) return { final: false, cids: new Set() };
  const firstSealTs = Math.min(...seals.map((s) => s.timestamp ?? Infinity));
  const cutoff = firstSealTs + SEAL_WINDOW_MS;
  const cids = new Set<string>();
  const sealedBy = new Set<string>();
  for (const s of seals) {
    sealedBy.add(s.data.authorId);
    if ((s.timestamp ?? Infinity) <= cutoff) {
      for (const c of (s.data.ballotCids ?? []) as string[]) cids.add(c);
    }
  }
  const allSealed = !!shareholders &&
    shareholders.every((h) => sealedBy.has(h));
  return { final: allSealed || now > cutoff, cids };
}

/** The sealed-finality state of a vote for duties and APIs, or
 *  undefined when the vote is not sealed / not held. `final: false`
 *  before the effective end and while the result is still 'sealing'. */
export async function sealedCountedSet(
  view: ReplicaView, kind: 'poll' | 'election', id: string, now: number,
): Promise<{ final: boolean; cids: Set<string> } | undefined> {
  const parent = await view.head(kind, id);
  const pd = parent?.data;
  if (!pd || pd.finality !== 'sealed') return undefined;
  const end = await effectiveEnd(view, parent);
  const closed = pd.status === 'CLOSED' || pd.status === 'COMPLETED' ||
    (Number.isFinite(end) && now > end);
  if (!closed) return { final: false, cids: new Set() };
  const panel = await votePanel(view, kind, id);
  return sealCounted(view, kind, id, panel?.shareholders, end, now);
}

function tSubsets<T>(arr: T[], t: number): T[][] {
  const out: T[][] = [];
  const idx = arr.map((_, i) => i);
  const rec = (start: number, acc: number[]) => {
    if (acc.length === t) { out.push(acc.map((i) => arr[i])); return; }
    for (let i = start; i < idx.length; i++) rec(i + 1, [...acc, idx[i]]);
  };
  rec(0, []);
  return out;
}

export async function anonTally(
  view: ReplicaView, kind: 'poll' | 'election', id: string, now: number,
): Promise<{
  phase: 'open' | 'closed' | 'sealing';
  ballots: number;
  issued: number;
  disputed: boolean;
  unlocked: number;
  locked: number;
  choices: { cid: string; selections?: string[]; ranking?: string[]; note?: string }[];
}> {
  const parent = await view.head(kind, id);
  const pd = parent?.data ?? {};
  // 5b/D: a valid decision-close moves the end earlier than endDate.
  const end = parent ? await effectiveEnd(view, parent)
    : pd.endDate ? Date.parse(pd.endDate) : NaN;
  const closed = pd.status === 'CLOSED' || pd.status === 'COMPLETED' ||
    (Number.isFinite(end) && now > end);
  const panel = await votePanel(view, kind, id);
  const t = panel?.t ?? 3;

  // Counted ballots: resolved heads per ballot id, unlogged
  // retractions dropped exactly like pollBallots.
  const heads = await view.heads('anon-ballot', (d) => d.voteKind === kind && d.voteId === id);
  const counted: SignedObject<any>[] = [];
  const chains = new Map<string, SignedObject<any>[]>();
  for (const h of heads) {
    if (chains.has(h.data.id)) continue;
    const versions = await dropUnloggedRetractions(view, pd.communityId,
      await view.versions('anon-ballot', h.data.id));
    chains.set(h.data.id, versions);
    const head = resolveHead(versions).head;
    if (head && head.data.withdrawn !== true) counted.push(head);
  }

  /* 5b/E sealed finality: once closed, only ballots in the final
   *  counted set count — the decision-close list alone, or the union
   *  of seals inside the first-seal window. Until the set is final the
   *  phase stays 'sealing' and nothing is shown, so the published
   *  result can never change afterwards. */
  let sealing = false;
  if (closed && pd.finality === 'sealed') {
    const sc = await sealCounted(view, kind, id, panel?.shareholders, end, now);
    if (!sc.final) {
      sealing = true;
      counted.length = 0;
    } else {
      /* Per ballot id the counted version is the latest listed one —
       * a node holding a later unlisted version counts the same ballot
       * as a node holding only the listed version. Unlisted versions
       * are ignored entirely (a decision-close lists exactly one). */
      counted.length = 0;
      for (const versions of chains.values()) {
        const listed = resolveHead(
          versions.filter((v) => sc.cids.has(v.cid))).head;
        if (listed && listed.data.withdrawn !== true) counted.push(listed);
      }
    }
  }

  // issued: voters holding >= t token-issues from distinct pool members.
  const issues = await view.heads('token-issue', (d) => d.voteKind === kind && d.voteId === id);
  const byVoter = new Map<string, Set<string>>();
  for (const i of issues) {
    const voter = i.data.voterId;
    const issuer = i.data.authorId;
    if (typeof voter !== 'string' || typeof issuer !== 'string') continue;
    if (panel && !panel.pool.includes(issuer)) continue;
    let set = byVoter.get(voter);
    if (!set) byVoter.set(voter, (set = new Set()));
    set.add(issuer);
  }
  const issued = [...byVoter.values()].filter((s) => s.size >= t).length;

  if (!closed || sealing) {
    return {
      phase: closed ? 'sealing' : 'open', ballots: counted.length, issued,
      disputed: counted.length > issued,
      unlocked: 0, locked: counted.length, choices: [],
    };
  }

  const reveals = await view.heads('anon-reveal', (d) => d.voteKind === kind && d.voteId === id);
  const revealByCid = new Map(reveals.map((rv) => [rv.data.ballotCid as string, rv]));
  const tallyShares = await view.heads('tally-share', (d) => d.voteKind === kind && d.voteId === id);
  const shareIndexes = tallyShares.map((ts) => {
    const byCid = new Map<string, { x: number; y: string }>();
    for (const share of ts.data.shares ?? []) {
      if (!byCid.has(share.ballotCid)) byCid.set(share.ballotCid, share);
    }
    return { holder: ts.data.authorId, byCid };
  });

  let unlocked = 0;
  const choices: { cid: string; selections?: string[]; ranking?: string[]; note?: string }[] = [];
  for (const b of counted) {
    const d = b.data;
    // Path 1: a published reveal for this ballot. `key` is plaintext on
    // public communities; `sealedKey` needs this node to hold the epoch's
    // content key (resolver hook) — non-members unlock nothing.
    const rv = revealByCid.get(b.cid);
    if (rv) {
      const key = typeof rv.data.key === 'string'
        ? rv.data.key
        : rv.data.sealedKey && revealKeyResolver
          ? await revealKeyResolver(view, rv).catch(() => null)
          : null;
      if (typeof key === 'string') {
        const choice = openChoice(d, key);
        if (choice) {
          unlocked++;
          choices.push({ cid: b.cid, ...choice });
          continue;
        }
      }
    }
    // Path 2: t holder shares whose combine() passes keyHash.
    const shares: { holder: string; x: number; y: string }[] = [];
    for (const { holder, byCid } of shareIndexes) {
      const s = byCid.get(b.cid);
      if (s && typeof s.y === 'string') shares.push({ holder, x: s.x, y: s.y });
    }
    if (shares.length >= t) {
      for (const subset of tSubsets(shares, t)) {
        try {
          const key = combine(subset.map((s) => ({ x: s.x, y: s.y })));
          const keyHex = bytesToHex(key);
          if (keyHex !== '' && bytesToHex(sha256(key)) === d.keyHash) {
            const choice = openChoice(d, keyHex);
            if (choice) {
              unlocked++;
              choices.push({ cid: b.cid, ...choice });
              break;
            }
          }
        } catch { /* bad subset — try the next */ }
      }
    }
  }
  return {
    phase: 'closed', ballots: counted.length, issued,
    disputed: counted.length > issued,
    unlocked, locked: counted.length - unlocked, choices,
  };
}
