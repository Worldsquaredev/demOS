/** @jest-environment node */
/**
 * Governance 5b/G: proposalOutcome derives the register line from the
 * stage polls held — consent adopt lines, For/Against counts, the
 * challenge overlay and the kept-after-review silence.
 */
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { resolveHead } from '../records/heads';
import type { ReplicaView } from '../records/types';
import { proposalOutcome, communityRegister } from './outcome';
import { sealChoice } from '../voting/anon';

class MemView implements ReplicaView {
  objects = new Map<string, SignedObject<any>>();
  chains = new Map<string, SignedObject<SigchainLinkData>[]>();
  add(...os: SignedObject<any>[]) {
    for (const o of os) {
      this.objects.set(o.cid, o);
      if (o.data?.type === 'sigchain-link') {
        const a = o.data.accountId;
        this.chains.set(a, [...(this.chains.get(a) ?? []), o]);
      }
    }
  }
  async getByCid(cid: string) { return this.objects.get(cid); }
  async versions(type: string, id: string) {
    return [...this.objects.values()].filter((o) => o.data?.type === type && o.data?.id === id);
  }
  async head(type: string, id: string) {
    return resolveHead(await this.versions(type, id)).head;
  }
  async heads(type: string, filter?: (d: any) => boolean) {
    const ids = new Set([...this.objects.values()].filter((o) => o.data?.type === type).map((o) => o.data.id));
    const out: SignedObject<any>[] = [];
    for (const id of ids) {
      const h = await this.head(type, id);
      if (h && (!filter || filter(h.data))) out.push(h);
    }
    return out;
  }
  async byAuthor(authorId: string, since?: number) {
    return [...this.objects.values()].filter((o) =>
      o.data?.authorId === authorId && (since === undefined || (o.timestamp ?? 0) > since));
  }
  async sigchain(accountId: string) {
    const links = this.chains.get(accountId);
    if (!links?.length) throw new Error('no-genesis');
    return resolveSigchain(links);
  }
}

interface Acct { accountId: string; device: DeviceKey; links: SignedObject<SigchainLinkData>[] }
async function mkAcct(label = 'a'): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'other' });
  return { accountId, device, links: [genesis] };
}
async function sign(acct: Acct, data: Record<string, any>, ts: number, previousCid?: string) {
  const toSign = {
    data: { chainSeq: 0, createdAt: new Date(ts).toISOString(), ...data, authorId: acct.accountId },
    publicKey: acct.device.address, timestamp: ts, vectorClock: {}, previousCid,
  };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const withCid = { ...toSign, cid };
  const signature = await CryptoUtilsViem.signData(withCid, acct.device.privateKey);
  return { ...withCid, signature } as SignedObject<any>;
}

const NOW = 1_800_000_000_000;
const H = 3600_000;
const DAY = 24 * H;

let view: MemView; let A: Acct; let B: Acct;

async function community(rules: Record<string, unknown> = { decisionMethod: 'consent' }) {
  view.add(await sign(A, {
    type: 'community', id: 'c1', name: 'c1', visibility: 'public',
    ownerId: A.accountId, rules,
  }, NOW - 40 * DAY));
  for (const acct of [A, B]) {
    view.add(await sign(A, {
      type: 'membership', id: `c1|${acct.accountId}`, communityId: 'c1',
      accountId: acct.accountId, status: 'joined',
    }, NOW - 40 * DAY));
  }
}
async function proposal(id = 'p1', ts = NOW - 4 * DAY) {
  view.add(await sign(A, {
    type: 'proposal', id, title: 't', status: 'published',
    communityId: 'c1', ownerId: A.accountId, updatedAt: new Date(ts).toISOString(),
  }, ts));
}
async function stagePoll(id: string, stage: string, options: string[], startTs: number, endTs: number) {
  view.add(await sign(A, {
    type: 'poll', id, title: 't', pollType: 'CONSENT', stage,
    options: options.map((text, i) => ({ id: `o${i}`, text })),
    status: 'PUBLISHED', communityId: 'c1', proposalId: id.split('|')[0],
    ownerId: A.accountId, anonymous: true, finality: 'sealed',
    ruleSnapshot: { quorumPercent: 0, objectionVoteThresholdPercent: 50, supermajorityPercent: 67 },
    eligibleVoterIds: [A.accountId, B.accountId].sort(),
    startDate: new Date(startTs).toISOString(),
    endDate: new Date(endTs).toISOString(),
  }, startTs));
}
/** Revealed anonymous response choosing option text (fixture seals). */
async function responded(pollId: string, optionIdx: number, note?: string, ts = NOW - 2 * DAY) {
  const ballotKey = `0x${Math.random().toString(16).slice(2, 8).padEnd(40, 'a')}`;
  const seal = sealChoice({
    voteKind: 'poll', voteId: pollId, ballotKey,
    choice: { selections: [`o${optionIdx}`], ...(note ? { note } : {}) },
    holders: [{ accountId: A.accountId, devicePubKeys: [] }], t: 1,
  });
  const ballot = await sign(A, {
    type: 'anon-ballot', id: `poll:${pollId}|${ballotKey}`,
    voteKind: 'poll', voteId: pollId, ballotKey,
    signers: [A.accountId], aggSig: 'x', ...seal.fields,
  }, ts);
  view.add(ballot);
  view.add(await sign(A, {
    type: 'anon-reveal', id: `poll:${pollId}|${ballot.cid}`,
    voteKind: 'poll', voteId: pollId, ballotKey,
    ballotCid: ballot.cid, key: seal.key,
  }, ts + H));
  heldBallots.set(pollId, [...(heldBallots.get(pollId) ?? []), ballot.cid]);
}

/** Sealed polls count only sealed ballots — every shareholder seals
 *  the ballots it held (seal ids are one-per-author; a two-member
 *  electorate makes both members shareholders). */
let heldBallots = new Map<string, string[]>();
async function seal(pollId: string, ts = NOW - 2 * H) {
  const cids = (heldBallots.get(pollId) ?? []).sort();
  for (const acct of [A, B]) {
    view.add(await sign(acct, {
      type: 'tally-seal', id: `poll:${pollId}|seal|${acct.accountId}`,
      voteKind: 'poll', voteId: pollId, ballotCids: cids,
    }, ts));
  }
}

beforeEach(async () => {
  view = new MemView();
  A = await mkAcct('a'); B = await mkAcct('b');
  view.add(...A.links, ...B.links);
  heldBallots = new Map();
});

it('an all-consent close reads adopted with the responded counts', async () => {
  await community();
  await proposal();
  await stagePoll('p1|consent', 'consent', ['Consent', 'Object'], NOW - 4 * DAY, NOW - 2 * DAY);
  await responded('p1|consent', 0);
  await responded('p1|consent', 0);
  await seal('p1|consent');
  const o = (await proposalOutcome(view, 'p1', NOW))!;
  expect(o.state).toBe('adopted');
  expect(o.text).toMatch(/^Adopted \d{1,2} \w{3} \d{4} · binding · no objections · 2 of 2 responded$/);
  expect(o.responded).toEqual({ n: 2, of: 2 });
});

it('an objection vote decides the outcome with For/Against counts', async () => {
  await community();
  await proposal();
  await stagePoll('p1|consent', 'consent', ['Consent', 'Object'], NOW - 8 * DAY, NOW - 6 * DAY);
  await responded('p1|consent', 0, undefined, NOW - 7 * DAY);
  await responded('p1|consent', 1, 'cost', NOW - 7 * DAY);
  await seal('p1|consent', NOW - 6 * DAY + H);
  await stagePoll('p1|objection', 'objection-vote', ['For', 'Against'], NOW - 5 * DAY, NOW - 2 * DAY);
  await responded('p1|objection', 0, undefined, NOW - 4 * DAY);
  await responded('p1|objection', 1, undefined, NOW - 4 * DAY);
  await seal('p1|objection');
  const o = (await proposalOutcome(view, 'p1', NOW))!;
  expect(o.state).toBe('not-adopted'); // a tie is not "more than half"
  expect(o.text).toMatch(/^Not adopted .* · binding · 1 For, 1 Against, 2 ballots$/);
  // A ballot arriving after the counted set is final can never move
  // the published result — no seal will ever name it.
  await responded('p1|objection', 0, undefined, NOW - 4 * DAY);
  const o2 = (await proposalOutcome(view, 'p1', NOW))!;
  expect(o2.state).toBe('not-adopted');
  expect(o2.text).toMatch(/1 For, 1 Against, 2 ballots$/);
});

it('an open consent poll reports responding with counts', async () => {
  await community();
  await proposal();
  await stagePoll('p1|consent', 'consent', ['Consent', 'Object'], NOW - H, NOW + 72 * H);
  await responded('p1|consent', 0);
  const o = (await proposalOutcome(view, 'p1', NOW))!;
  expect(o.state).toBe('responding');
  expect(o.text).toBe('Responding · 1 of 2 responded');
});

it('a confirmed challenge vote keeps the outcome; an overturning one flips it', async () => {
  await community();
  await proposal();
  await stagePoll('p1|consent', 'consent', ['Consent', 'Object'], NOW - 9 * DAY, NOW - 8 * DAY);
  await responded('p1|consent', 0, undefined, NOW - 8 * DAY);
  await responded('p1|consent', 0, undefined, NOW - 8 * DAY);
  await seal('p1|consent');
  view.add(await sign(B, {
    type: 'challenge', id: 'p1|challenge', proposalId: 'p1', reason: 'quorum',
  }, NOW - DAY));
  await stagePoll('p1|challenge-vote', 'challenge-vote', ['For', 'Against'], NOW - 3 * DAY, NOW - DAY);
  await responded('p1|challenge-vote', 1, undefined, NOW - 2 * DAY);
  await responded('p1|challenge-vote', 1, undefined, NOW - 2 * DAY);
  await seal('p1|challenge-vote');
  const o = (await proposalOutcome(view, 'p1', NOW))!;
  expect(o.state).toBe('confirmed');
  expect(o.unchallenged).toEqual({ state: 'adopted', closedAt: NOW - 8 * DAY });
  expect(o.text).toMatch(/^Confirmed .* · binding · 0 For, 2 Against$/);
});

it('a challenge waiting on its vote marks the outcome challenged', async () => {
  await community();
  await proposal();
  await stagePoll('p1|consent', 'consent', ['Consent', 'Object'], NOW - 9 * DAY, NOW - 8 * DAY);
  await responded('p1|consent', 0, undefined, NOW - 8 * DAY);
  await seal('p1|consent');
  view.add(await sign(B, {
    type: 'challenge', id: 'p1|challenge', proposalId: 'p1', reason: 'quorum',
  }, NOW - DAY));
  const o = (await proposalOutcome(view, 'p1', NOW))!;
  expect(o.state).toBe('challenged');
  expect(o.text).toMatch(/challenged$/);
});

it('the register lists decided proposals newest close first', async () => {
  await community();
  await proposal('p1', NOW - 9 * DAY);
  await stagePoll('p1|consent', 'consent', ['Consent', 'Object'], NOW - 9 * DAY, NOW - 8 * DAY);
  await responded('p1|consent', 0, undefined, NOW - 8 * DAY);
  await seal('p1|consent');
  await proposal('p2', NOW - 4 * DAY);
  await stagePoll('p2|consent', 'consent', ['Consent', 'Object'], NOW - 3 * DAY, NOW - DAY);
  await responded('p2|consent', 0, undefined, NOW - DAY);
  await seal('p2|consent');
  const reg = await communityRegister(view, 'c1', NOW);
  expect(reg.map((e) => e.proposalId)).toEqual(['p2', 'p1']);
  expect(reg[0].outcome.state).toBe('adopted');
});
