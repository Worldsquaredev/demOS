/** @jest-environment node */
/**
 * Governance 5b (ADR 065): dueDecisionPoll derives the next deciding
 * poll per method — consent windows on publish, objection votes after a
 * revealed objection, majority votes after discussion; stage ids are
 * deterministic and the agenda bar gates the first stage.
 */
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { resolveHead } from '../records/heads';
import type { ReplicaView } from '../records/types';
import {
  dueDecisionPoll, stagePollId, stageOfPollId, consentReading,
  stageTally, choiceTally,
} from './flow';
import { effectiveRules } from '../records/views';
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

async function community(rules: Record<string, unknown>) {
  view.add(await sign(A, {
    type: 'community', id: 'c1', name: 'c1', visibility: 'public',
    ownerId: A.accountId, rules,
  }, NOW - 40 * DAY));
  view.add(await sign(A, {
    type: 'membership', id: `c1|${A.accountId}`, communityId: 'c1',
    accountId: A.accountId, status: 'joined',
  }, NOW - 40 * DAY));
  view.add(await sign(A, {
    type: 'membership', id: `c1|${B.accountId}`, communityId: 'c1',
    accountId: B.accountId, status: 'joined',
  }, NOW - 40 * DAY));
}

async function proposal(id = 'p1', ts = NOW - DAY) {
  view.add(await sign(A, {
    type: 'proposal', id, title: 't', status: 'published',
    communityId: 'c1', ownerId: A.accountId, updatedAt: new Date(ts).toISOString(),
  }, ts));
}

/** An anonymous consent/vote poll as the author's device writes it. */
async function stagePoll(id: string, stage: string, options: string[], endTs: number, ts = NOW - DAY) {
  view.add(await sign(A, {
    type: 'poll', id, title: 't', pollType: 'CONSENT', stage,
    options: options.map((text, i) => ({ id: `o${i}`, text })),
    status: 'PUBLISHED', communityId: 'c1', proposalId: 'p1',
    ownerId: A.accountId, anonymous: true,
    eligibleVoterIds: [A.accountId, B.accountId].sort(),
    startDate: new Date(ts).toISOString(),
    endDate: new Date(endTs).toISOString(),
  }, ts));
}

/** A revealed anonymous response choosing option text (fixture: the
 *  real seal, a plaintext reveal — signatures are not checked here). */
async function revealedResponse(pollId: string, optionId: string, note?: string) {
  const ballotKey = `0x${'ab'.repeat(20)}${Math.random().toString(16).slice(2, 6)}`;
  const seal = sealChoice({
    voteKind: 'poll', voteId: pollId, ballotKey,
    choice: { selections: [optionId], ...(note ? { note } : {}) },
    holders: [{ accountId: A.accountId, devicePubKeys: [] }], t: 1,
  });
  const ballot = await sign(A, {
    type: 'anon-ballot', id: `poll:${pollId}|${ballotKey}`,
    voteKind: 'poll', voteId: pollId, ballotKey,
    signers: [A.accountId], aggSig: 'x',
    ...seal.fields,
  }, NOW - 2 * H);
  view.add(ballot);
  view.add(await sign(A, {
    type: 'anon-reveal', id: `poll:${pollId}|${ballot.cid}`,
    voteKind: 'poll', voteId: pollId, ballotKey,
    ballotCid: ballot.cid, key: seal.key,
  }, NOW - H));
}

beforeEach(async () => {
  view = new MemView();
  A = await mkAcct('a'); B = await mkAcct('b');
  view.add(...A.links, ...B.links);
});

it('consent community: the consent poll is due on publish, written by the author', async () => {
  await community({ decisionMethod: 'consent' });
  await proposal();
  const due = await dueDecisionPoll(view, 'p1', NOW);
  expect(due).toMatchObject({
    id: 'p1|consent|1', stage: 'consent', pollType: 'CONSENT',
    writtenBy: 'author', authorId: A.accountId,
    options: ['Consent', 'Object'],
  });
  expect(due!.endMs - NOW).toBeGreaterThanOrEqual(24 * H);
});

it('nothing is due while the consent window is open', async () => {
  await community({ decisionMethod: 'consent' });
  await proposal();
  await stagePoll('p1|consent', 'consent', ['Consent', 'Object'], NOW + DAY);
  expect(await dueDecisionPoll(view, 'p1', NOW)).toBeNull();
});

it('a revealed objection makes the objection vote due, written by any member', async () => {
  await community({ decisionMethod: 'consent' });
  await proposal();
  await stagePoll('p1|consent', 'consent', ['Consent', 'Object'], NOW - H);
  await revealedResponse('p1|consent', 'o1', 'too fast');
  const due = await dueDecisionPoll(view, 'p1', NOW);
  expect(due).toMatchObject({
    id: 'p1|objection', stage: 'objection-vote',
    writtenBy: 'member', options: ['For', 'Against'],
  });
});

it('a consent poll with no objections ends the flow (adopted)', async () => {
  await community({ decisionMethod: 'consent' });
  await proposal();
  await stagePoll('p1|consent', 'consent', ['Consent', 'Object'], NOW - H);
  await revealedResponse('p1|consent', 'o0');
  expect(await dueDecisionPoll(view, 'p1', NOW)).toBeNull();
});

it('an unresolved tally keeps the flow waiting', async () => {
  await community({ decisionMethod: 'consent' });
  await proposal();
  await stagePoll('p1|consent', 'consent', ['Consent', 'Object'], NOW - H);
  // No reveals at all: the tally cannot be read yet.
  expect(await dueDecisionPoll(view, 'p1', NOW)).toBeNull();
});

it('majority community: the vote opens only after the discussion period', async () => {
  await community({ decisionMethod: 'majority', discussionPeriodDays: 7 });
  await proposal('p1', NOW - DAY);
  expect(await dueDecisionPoll(view, 'p1', NOW)).toBeNull();
  const due = await dueDecisionPoll(view, 'p1', NOW + 7 * DAY);
  expect(due).toMatchObject({ id: 'p1|vote', stage: 'vote', writtenBy: 'member' });
});

it('the agenda bar gates the first stage poll', async () => {
  await community({ decisionMethod: 'consent', agendaBar: 'one-second' });
  await proposal();
  expect(await dueDecisionPoll(view, 'p1', NOW)).toBeNull();
  view.add(await sign(B, {
    type: 'second', id: `p1|${B.accountId}`, proposalId: 'p1', active: true,
  }, NOW - H));
  const due = await dueDecisionPoll(view, 'p1', NOW);
  expect(due?.id).toBe('p1|consent|1');
});

it('classic communities and ruleChange proposals never get a due poll', async () => {
  await community({ decisionMethod: 'classic' });
  await proposal();
  expect(await dueDecisionPoll(view, 'p1', NOW)).toBeNull();
  view.add(await sign(A, {
    type: 'proposal', id: 'rp', title: 't', status: 'published',
    communityId: 'c1', ownerId: A.accountId, ruleChange: { quorumPercent: 10 },
  }, NOW - DAY));
  expect(await dueDecisionPoll(view, 'rp', NOW)).toBeNull();
});

it('stagePollId / stageOfPollId round-trip, including consent rounds', () => {
  expect(stagePollId('p', 'consent')).toBe('p|consent|1');
  expect(stagePollId('p', 'consent', 3)).toBe('p|consent|3');
  expect(stagePollId('p', 'objection-vote')).toBe('p|objection');
  expect(stagePollId('p', 'vote')).toBe('p|vote');
  expect(stageOfPollId('p', 'p|consent|3')).toEqual({ stage: 'consent', round: 3 });
  expect(stageOfPollId('p', 'p|vote')).toEqual({ stage: 'vote' });
  expect(stageOfPollId('p', 'p|bogus')).toBeNull();
  expect(stageOfPollId('p', 'other|consent')).toBeNull();
});

it('consentReading maps option ids back to objections and changes', () => {
  const poll = { data: { options: [{ id: 'o0', text: 'Consent' }, { id: 'o1', text: 'Agree with changes' }, { id: 'o2', text: 'Object' }] } } as any;
  const reading = consentReading(poll, [
    { cid: 'c1', selections: ['o0'] },
    { cid: 'c2', selections: ['o1'], note: 'if X' },
    { cid: 'c3', selections: ['o2'], note: 'no' },
  ]);
  expect(reading.responded).toBe(3);
  expect(reading.objections).toEqual([{ cid: 'c3', note: 'no' }]);
  expect(reading.changes).toEqual([{ cid: 'c2', note: 'if X' }]);
});

it('a decision-close record moves the effective end earlier', async () => {
  const { effectiveEnd } = await import('./flow');
  await community({ decisionMethod: 'consent' });
  await proposal();
  await stagePoll('p1|consent', 'consent', ['Consent', 'Object'], NOW + 72 * H);
  const poll = (await view.head('poll', 'p1|consent'))!;
  expect(await effectiveEnd(view, poll)).toBe(NOW + 72 * H);
  view.add(await sign(B, {
    type: 'decision-close', id: 'p1|consent|close', pollId: 'p1|consent',
    ballotCids: ['x', 'y'],
  }, NOW - H));
  expect(await effectiveEnd(view, poll)).toBe(NOW - H);
});

it('countedBallotCids lists resolved non-withdrawn heads, sorted', async () => {
  const { countedBallotCids } = await import('./flow');
  await community({ decisionMethod: 'consent' });
  await proposal();
  await stagePoll('p1|consent', 'consent', ['Consent', 'Object'], NOW + 72 * H);
  const poll = (await view.head('poll', 'p1|consent'))!;
  const seal = sealChoice({
    voteKind: 'poll', voteId: 'p1|consent', ballotKey: '0xk1',
    choice: { selections: ['o0'] },
    holders: [{ accountId: A.accountId, devicePubKeys: [] }], t: 1,
  });
  const b1 = await sign(A, {
    type: 'anon-ballot', id: 'poll:p1|consent|0xk1',
    voteKind: 'poll', voteId: 'p1|consent', ballotKey: '0xk1', ...seal.fields,
  }, NOW - 2 * H);
  view.add(b1);
  expect(await countedBallotCids(view, poll, 'poll')).toEqual([b1.cid]);
  // A withdrawn head drops out of the counted set.
  const withdrawn = await sign(A, {
    type: 'anon-ballot', id: 'poll:p1|consent|0xk1',
    voteKind: 'poll', voteId: 'p1|consent', ballotKey: '0xk1', withdrawn: true,
  }, NOW - H, b1.cid);
  view.add(withdrawn);
  expect(await countedBallotCids(view, poll, 'poll')).toEqual([]);
});

it('sealed polls report phase sealing until a tally-seal exists, then count only sealed ballots', async () => {
  const { anonTally } = await import('../voting/anon');
  await community({ decisionMethod: 'consent' });
  await proposal();
  view.add(await sign(A, {
    type: 'poll', id: 'p1|consent', title: 't', pollType: 'CONSENT', stage: 'consent',
    options: [{ id: 'o0', text: 'Consent' }, { id: 'o1', text: 'Object' }],
    status: 'PUBLISHED', communityId: 'c1', proposalId: 'p1',
    ownerId: A.accountId, anonymous: true, finality: 'sealed',
    eligibleVoterIds: [A.accountId, B.accountId].sort(),
    startDate: new Date(NOW - 3 * DAY).toISOString(),
    endDate: new Date(NOW - DAY).toISOString(),
  }, NOW - 3 * DAY));
  const poll = (await view.head('poll', 'p1|consent'))!;
  const seal = sealChoice({
    voteKind: 'poll', voteId: 'p1|consent', ballotKey: '0xk2',
    choice: { selections: ['o0'] },
    holders: [{ accountId: A.accountId, devicePubKeys: [] }], t: 1,
  });
  const ballot = await sign(A, {
    type: 'anon-ballot', id: 'poll:p1|consent|0xk2',
    voteKind: 'poll', voteId: 'p1|consent', ballotKey: '0xk2', ...seal.fields,
  }, NOW - 2 * DAY);
  view.add(ballot);
  const sealing = await anonTally(view, 'poll', 'p1|consent', NOW);
  expect(sealing.phase).toBe('sealing');
  expect(sealing.ballots).toBe(0);
  view.add(await sign(A, {
    type: 'tally-seal', id: `poll:p1|consent|seal|${A.accountId}`,
    voteKind: 'poll', voteId: 'p1|consent', ballotCids: [ballot.cid],
  }, NOW - DAY + 11 * 60000));
  // One seal is not enough: every shareholder must seal (or the
  // first-seal window must pass) before the count shows.
  expect((await anonTally(view, 'poll', 'p1|consent', NOW)).phase).toBe('sealing');
  view.add(await sign(B, {
    type: 'tally-seal', id: `poll:p1|consent|seal|${B.accountId}`,
    voteKind: 'poll', voteId: 'p1|consent', ballotCids: [ballot.cid],
  }, NOW - DAY + 12 * 60000));
  const closed = await anonTally(view, 'poll', 'p1|consent', NOW);
  expect(closed.phase).toBe('closed');
  expect(closed.ballots).toBe(1);
  // A ballot absent from every seal is dropped from the count.
  const stray = await sign(A, {
    type: 'anon-ballot', id: 'poll:p1|consent|0xzz',
    voteKind: 'poll', voteId: 'p1|consent', ballotKey: '0xzz', ...seal.fields,
  }, NOW - 2 * DAY);
  view.add(stray);
  expect((await anonTally(view, 'poll', 'p1|consent', NOW)).ballots).toBe(1);
  // And a decision-close list counts as a seal source too — on its own
  // it is the whole counted set.
  view.add(await sign(B, {
    type: 'decision-close', id: 'p1|consent|close', pollId: 'p1|consent',
    ballotCids: [ballot.cid, stray.cid],
  }, NOW - 2 * H));
  expect((await anonTally(view, 'poll', 'p1|consent', NOW)).ballots).toBe(2);
});

/* ---------- sealed finality window (5b/E rework) ---------- */

/** Five shareholders: panelParams(5) gives t=3, shareholders=5 — a
 *  plain (non-stage) poll draws every eligible voter into the pool. */
async function sealedPoll5(endTs: number) {
  const accts = [A, B];
  for (const l of ['c', 'd', 'e']) {
    const a = await mkAcct(l);
    view.add(...a.links);
    accts.push(a);
  }
  view.add(await sign(A, {
    type: 'poll', id: 'sp1', title: 't', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o0', text: 'For' }, { id: 'o1', text: 'Against' }],
    status: 'PUBLISHED', communityId: 'c1',
    ownerId: A.accountId, anonymous: true, finality: 'sealed',
    eligibleVoterIds: accts.map((a) => a.accountId).sort(),
    startDate: new Date(endTs - 72 * H).toISOString(),
    endDate: new Date(endTs).toISOString(),
  }, endTs - 72 * H));
  const ballots: SignedObject<any>[] = [];
  const keys: string[] = [];
  for (const key of ['0xb1', '0xb2', '0xb3']) {
    const seal = sealChoice({
      voteKind: 'poll', voteId: 'sp1', ballotKey: key,
      choice: { selections: ['o0'] },
      holders: [{ accountId: A.accountId, devicePubKeys: [] }], t: 1,
    });
    keys.push(seal.key);
    const b = await sign(A, {
      type: 'anon-ballot', id: `poll:sp1|${key}`,
      voteKind: 'poll', voteId: 'sp1', ballotKey: key,
      signers: [A.accountId], aggSig: 'x', ...seal.fields,
    }, endTs - H);
    ballots.push(b);
  }
  view.add(...ballots);
  return { accts, ballots, keys };
}

async function sealBy(acct: Acct, cids: string[], ts: number) {
  return sign(acct, {
    type: 'tally-seal', id: `poll:sp1|seal|${acct.accountId}`,
    voteKind: 'poll', voteId: 'sp1', ballotCids: [...cids].sort(),
  }, ts);
}

it('sealed result stays sealing until every shareholder sealed or the first-seal window passed', async () => {
  const { anonTally, votePanel } = await import('../voting/anon');
  const end = NOW - 2 * H;
  const { accts, ballots } = await sealedPoll5(end);
  const panel = (await votePanel(view, 'poll', 'sp1'))!;
  expect(panel.shareholders).toHaveLength(5);
  const byId = new Map(accts.map((a) => [a.accountId, a]));
  const holders = panel.shareholders.map((h) => byId.get(h)!);
  // Four of five seals, inside the window: still sealing.
  for (const h of holders.slice(0, 4)) {
    view.add(await sealBy(h, [ballots[0].cid, ballots[1].cid], end + H));
  }
  let tally = await anonTally(view, 'poll', 'sp1', end + 2 * H);
  expect(tally.phase).toBe('sealing');
  expect(tally.ballots).toBe(0);
  expect(tally.choices).toHaveLength(0);
  // The fifth seal arrives after the 24 h window — its extra ballot
  // must never enter the counted set.
  view.add(await sealBy(holders[4],
    [ballots[0].cid, ballots[1].cid, ballots[2].cid], end + 26 * H));
  tally = await anonTally(view, 'poll', 'sp1', end + 27 * H);
  expect(tally.phase).toBe('closed'); // all shareholders sealed → final
  expect(tally.ballots).toBe(2);
});

it('stage and choice tallies stay pending while the counted set is still sealing', async () => {
  const { anonTally, votePanel } = await import('../voting/anon');
  const end = NOW - 2 * H;
  const { accts, ballots, keys } = await sealedPoll5(end);
  const panel = (await votePanel(view, 'poll', 'sp1'))!;
  const byId = new Map(accts.map((a) => [a.accountId, a]));
  const holders = panel.shareholders.map((h) => byId.get(h)!);
  for (const h of holders.slice(0, 4)) {
    view.add(await sealBy(h, [ballots[0].cid], end + H));
  }
  const poll = (await view.head('poll', 'sp1'))!;
  const rules = await effectiveRules(view, 'c1', end + 2 * H);
  // Partial seals: the tally is not a decided "0 ballots" result.
  expect((await anonTally(view, 'poll', 'sp1', end + 2 * H)).phase).toBe('sealing');
  expect((await stageTally(view, poll, end + 2 * H)).pending).toBe(true);
  expect((await choiceTally(view, poll, rules, end + 2 * H)).pending).toBe(true);
  // The last shareholder seals and the ballot's key is revealed: decided.
  view.add(await sealBy(holders[4], [ballots[0].cid], end + H));
  view.add(await sign(A, {
    type: 'anon-reveal', id: `poll:sp1|${ballots[0].cid}`,
    voteKind: 'poll', voteId: 'sp1', ballotKey: '0xb1',
    ballotCid: ballots[0].cid, key: keys[0],
  }, end + H));
  expect((await stageTally(view, poll, end + 2 * H)).pending).toBe(false);
  expect((await choiceTally(view, poll, rules, end + 2 * H)).pending).toBe(false);
});

it('a sealed result shows once the first-seal window passes, even without every shareholder', async () => {
  const { anonTally, votePanel } = await import('../voting/anon');
  const end = NOW - 2 * H;
  const { accts, ballots } = await sealedPoll5(end);
  const panel = (await votePanel(view, 'poll', 'sp1'))!;
  const byId = new Map(accts.map((a) => [a.accountId, a]));
  const holders = panel.shareholders.map((h) => byId.get(h)!);
  // Only one shareholder ever seals.
  view.add(await sealBy(holders[0], [ballots[0].cid], end + H));
  let tally = await anonTally(view, 'poll', 'sp1', end + 2 * H);
  expect(tally.phase).toBe('sealing');
  expect(tally.ballots).toBe(0);
  // Past firstSeal + 24 h the counted set is frozen and shown.
  tally = await anonTally(view, 'poll', 'sp1', end + 26 * H);
  expect(tally.phase).toBe('closed');
  expect(tally.ballots).toBe(1);
});

it('a vote whose first seal arrives days after the close is still counted', async () => {
  const { anonTally, votePanel } = await import('../voting/anon');
  const end = NOW - 5 * DAY;
  const { accts, ballots } = await sealedPoll5(end);
  const panel = (await votePanel(view, 'poll', 'sp1'))!;
  const byId = new Map(accts.map((a) => [a.accountId, a]));
  const holders = panel.shareholders.map((h) => byId.get(h)!);
  // Every shareholder was offline at the close; they all seal 3 days
  // later. The 24 h bound is on lateness relative to the FIRST seal,
  // not to the end — the vote must not be stuck uncounted forever.
  for (const h of holders) {
    view.add(await sealBy(h, [ballots[0].cid, ballots[1].cid], end + 3 * DAY));
  }
  const tally = await anonTally(view, 'poll', 'sp1', end + 3 * DAY + H);
  expect(tally.phase).toBe('closed');
  expect(tally.ballots).toBe(2);
});

it('a valid decision-close alone is the counted set — seals cannot add to it', async () => {
  const { anonTally, votePanel } = await import('../voting/anon');
  const end = NOW - 2 * H;
  const { accts, ballots } = await sealedPoll5(end);
  const panel = (await votePanel(view, 'poll', 'sp1'))!;
  const byId = new Map(accts.map((a) => [a.accountId, a]));
  const holders = panel.shareholders.map((h) => byId.get(h)!);
  view.add(await sign(B, {
    type: 'decision-close', id: 'sp1|close', pollId: 'sp1',
    ballotCids: [ballots[0].cid],
  }, end - H));
  // A shareholder's seal claims a ballot the close never saw — signed
  // after the early close, stamped back into the window. It must not
  // ride in on the seal.
  view.add(await sealBy(holders[0],
    [ballots[0].cid, ballots[1].cid, ballots[2].cid], end + H));
  const tally = await anonTally(view, 'poll', 'sp1', NOW);
  expect(tally.phase).toBe('closed');
  expect(tally.ballots).toBe(1);
});

it('tally-seal accepts any timestamp after the effective end', async () => {
  const { validateRecord } = await import('../records/engine');
  const { votePanel } = await import('../voting/anon');
  const end = NOW - 2 * H;
  const { accts, ballots } = await sealedPoll5(end);
  const panel = (await votePanel(view, 'poll', 'sp1'))!;
  const byId = new Map(accts.map((a) => [a.accountId, a]));
  const holders = panel.shareholders.map((h) => byId.get(h)!);
  // A first seal days after the close is valid — an all-offline panel
  // must still be able to count the vote later.
  const late = await sealBy(holders[0], [ballots[0].cid], NOW + 3 * DAY);
  expect((await validateRecord(late, view)).ok).toBe(true);
  // Before the effective end is still refused.
  const early = await sealBy(holders[1], [ballots[0].cid], end - H);
  expect((await validateRecord(early, view)).reason).toBe('outside-seal-window');
});

/* ---------- validators: decision-close + tally-seal (5b/D-E) ---------- */

async function sealedPollWithBallots(endTs: number) {
  await community({ decisionMethod: 'consent' });
  await proposal();
  view.add(await sign(A, {
    type: 'poll', id: 'p1|consent', title: 't', pollType: 'CONSENT', stage: 'consent',
    options: [{ id: 'o0', text: 'Consent' }, { id: 'o1', text: 'Object' }],
    status: 'PUBLISHED', communityId: 'c1', proposalId: 'p1',
    ownerId: A.accountId, anonymous: true, finality: 'sealed',
    ruleSnapshot: { closeWhenAllResponded: true },
    eligibleVoterIds: [A.accountId, B.accountId].sort(),
    startDate: new Date(endTs - 72 * H).toISOString(),
    endDate: new Date(endTs).toISOString(),
  }, endTs - 72 * H));
  const ballots: SignedObject<any>[] = [];
  for (const key of ['0xaa', '0xbb']) {
    ballots.push(await sign(A, {
      type: 'anon-ballot', id: `poll:p1|consent|${key}`,
      voteKind: 'poll', voteId: 'p1|consent', ballotKey: key,
      signers: [A.accountId], aggSig: 'x',
    }, Math.min(endTs - 71 * H, NOW - 30 * 60000))); // in-window, never future-dated
  }
  view.add(...ballots);
  return ballots;
}

it('decision-close validates once this device holds every eligible response', async () => {
  const { validateRecord } = await import('../records/engine');
  const ballots = await sealedPollWithBallots(NOW + 72 * H);
  const cids = ballots.map((b) => b.cid).sort();
  const good = await sign(B, {
    type: 'decision-close', id: 'p1|consent|close', pollId: 'p1|consent',
    ballotCids: cids,
  }, NOW);
  expect((await validateRecord(good, view)).ok).toBe(true);
  // A device that is behind (sees only one ballot) treats it as pending.
  const behind = await sign(B, {
    type: 'decision-close', id: 'p1|consent|close', pollId: 'p1|consent',
    ballotCids: [cids[0]],
  }, NOW);
  const v1 = await validateRecord(behind, view);
  expect(v1.ok).toBe(false);
  expect(v1.reason).toBe('ballots-incomplete');
  // Unsorted / non-member / pre-open all refuse.
  const unsorted = await sign(B, {
    type: 'decision-close', id: 'p1|consent|close', pollId: 'p1|consent',
    ballotCids: [...cids].reverse(),
  }, NOW);
  if (JSON.stringify([...cids].reverse()) === JSON.stringify(cids)) {
    // Degenerate: both cids identical order — skip (sorted either way).
  } else {
    expect((await validateRecord(unsorted, view)).reason).toBe('unsorted');
  }
  const early = await sign(B, {
    type: 'decision-close', id: 'p1|consent|close', pollId: 'p1|consent',
    ballotCids: cids,
  }, NOW - 4 * DAY);
  expect((await validateRecord(early, view)).reason).toBe('before-open');
});

it('decision-close is refused when the rulebook opted out of early close', async () => {
  const { validateRecord } = await import('../records/engine');
  const ballots = await sealedPollWithBallots(NOW + 72 * H);
  // Opted out: flip the snapshot on the held poll record.
  const poll = (await view.head('poll', 'p1|consent'))!;
  view.objects.set(poll.cid, {
    ...poll, data: { ...poll.data, ruleSnapshot: { closeWhenAllResponded: false } },
  });
  const close = await sign(B, {
    type: 'decision-close', id: 'p1|consent|close', pollId: 'p1|consent',
    ballotCids: ballots.map((b) => b.cid).sort(),
  }, NOW);
  expect((await validateRecord(close, view)).reason).toBe('early-close-off');
});

it('tally-seal validates any time after the end and only for shareholders', async () => {
  const { validateRecord } = await import('../records/engine');
  const { votePanel } = await import('../voting/anon');
  const ballots = await sealedPollWithBallots(NOW - 2 * H); // already closed
  const poll = (await view.head('poll', 'p1|consent'))!;
  const panel = (await votePanel(view, 'poll', 'p1|consent'))!;
  const holder = panel.shareholders[0];
  const holderAcct = holder === A.accountId ? A : B;
  const seal = await sign(holderAcct, {
    type: 'tally-seal', id: `poll:p1|consent|seal|${holder}`,
    voteKind: 'poll', voteId: 'p1|consent',
    ballotCids: ballots.map((b) => b.cid).sort(),
  }, NOW - H);
  expect((await validateRecord(seal, view)).ok).toBe(true);
  // A seal well after the close is still valid — the lateness bound is
  // relative to the FIRST seal, not to the end.
  const late = await sign(holderAcct, {
    type: 'tally-seal', id: `poll:p1|consent|seal|${holder}`,
    voteKind: 'poll', voteId: 'p1|consent',
    ballotCids: ballots.map((b) => b.cid).sort(),
  }, NOW + 25 * H);
  expect((await validateRecord(late, view)).ok).toBe(true);
  // A non-shareholder refuses — with a two-member electorate every
  // member is a shareholder, so an outsider signs instead.
  const C = await mkAcct('c');
  view.add(...C.links);
  const notHolder = await sign(C, {
    type: 'tally-seal', id: `poll:p1|consent|seal|${C.accountId}`,
    voteKind: 'poll', voteId: 'p1|consent',
    ballotCids: ballots.map((b) => b.cid).sort(),
  }, NOW - H);
  expect((await validateRecord(notHolder, view)).reason).toBe('not-shareholder');
  // A seal naming a ballot this device does not hold stays retryable.
  const missing = await sign(holderAcct, {
    type: 'tally-seal', id: `poll:p1|consent|seal|${holder}`,
    voteKind: 'poll', voteId: 'p1|consent',
    ballotCids: [...ballots.map((b) => b.cid), 'c1d'].sort(),
  }, NOW - H);
  const v = await validateRecord(missing, view);
  expect(v.reason).toBe('missing-ballot');
  expect(v.retry).toBe(true);
  void poll;
});

it('decision-close and tally-seal validate the listed versions, not the heads this node holds', async () => {
  const { validateRecord } = await import('../records/engine');
  const { votePanel } = await import('../voting/anon');
  const end = NOW - 2 * H;
  const ballots = await sealedPollWithBallots(end); // already closed
  const cids = ballots.map((b) => b.cid).sort();
  // This node holds a LATER re-vote of the first ballot — the head it
  // resolves differs from the cid the close/seal list names. Verdicts
  // must come from the record's own content, never the local head.
  const revote = await sign(A, {
    type: 'anon-ballot', id: ballots[0].data.id,
    voteKind: 'poll', voteId: 'p1|consent', ballotKey: '0xaa',
    signers: [A.accountId], aggSig: 'x', withdrawn: true,
  }, end - 30 * 60000, ballots[0].cid);
  view.add(revote);
  const close = await sign(B, {
    type: 'decision-close', id: 'p1|consent|close', pollId: 'p1|consent',
    ballotCids: cids,
  }, NOW);
  expect((await validateRecord(close, view)).ok).toBe(true);
  const panel = (await votePanel(view, 'poll', 'p1|consent'))!;
  const holder = panel.shareholders[0];
  const holderAcct = holder === A.accountId ? A : B;
  // The seal names the earlier version the close listed; the withdrawn
  // head this node holds must not poison the verdict.
  const seal = await sign(holderAcct, {
    type: 'tally-seal', id: `poll:p1|consent|seal|${holder}`,
    voteKind: 'poll', voteId: 'p1|consent', ballotCids: cids,
  }, end + H);
  expect((await validateRecord(seal, view)).ok).toBe(true);
});

it('decision-close checks the record content: distinct ballot ids, timestamps, count', async () => {
  const { validateRecord } = await import('../records/engine');
  const end = NOW - 2 * H;
  const ballots = await sealedPollWithBallots(end);
  const cids = ballots.map((b) => b.cid).sort();
  const mk = (list: string[], ts: number) => sign(B, {
    type: 'decision-close', id: 'p1|consent|close', pollId: 'p1|consent',
    ballotCids: list,
  }, ts);
  // Two versions under one ballot id — the same response listed twice.
  const revote = await sign(A, {
    type: 'anon-ballot', id: ballots[0].data.id,
    voteKind: 'poll', voteId: 'p1|consent', ballotKey: '0xaa',
    signers: [A.accountId], aggSig: 'x',
  }, end - 30 * 60000, ballots[0].cid);
  view.add(revote);
  const dup = await mk([ballots[0].cid, revote.cid].sort(), NOW);
  expect((await validateRecord(dup, view)).reason).toBe('duplicate-ballot');
  // A ballot stamped after the close's own timestamp.
  const futureBallot = await sign(A, {
    type: 'anon-ballot', id: 'poll:p1|consent|0xff',
    voteKind: 'poll', voteId: 'p1|consent', ballotKey: '0xff',
    signers: [A.accountId], aggSig: 'x',
  }, NOW + H);
  view.add(futureBallot);
  const late = await mk([ballots[0].cid, futureBallot.cid].sort(), NOW);
  expect((await validateRecord(late, view)).reason).toBe('late-ballot');
  // A cid that is not an anon-ballot of this poll — unknown stays
  // retryable (it may not have reached this device yet).
  const wrong = await mk([ballots[0].cid, 'zznotacidx'].sort(), NOW);
  const vw = await validateRecord(wrong, view);
  expect(vw.reason).toBe('missing-ballot');
  expect(vw.retry).toBe(true);
  // Right shape still validates.
  expect((await validateRecord(await mk(cids, NOW), view)).ok).toBe(true);
});

it('reveals and tally-shares validate after an early decision-close', async () => {
  const { validateRecord } = await import('../records/engine');
  const { votePanel } = await import('../voting/anon');
  const ballots = await sealedPollWithBallots(NOW + 72 * H);
  // All responses held: a decision-close at NOW moves the effective end
  // to NOW while the stored endDate stays 72 h out. Reveals and shares
  // must validate against the effective end, not endDate.
  view.add(await sign(B, {
    type: 'decision-close', id: 'p1|consent|close', pollId: 'p1|consent',
    ballotCids: ballots.map((b) => b.cid).sort(),
  }, NOW));
  // Anon records carry no authorId and are signed by the ballot key.
  const W = await mkAcct('voter');
  const ballotKey = W.device.address;
  const seal = sealChoice({
    voteKind: 'poll', voteId: 'p1|consent', ballotKey,
    choice: { selections: ['o0'] },
    holders: [{ accountId: A.accountId, devicePubKeys: [] }], t: 1,
  });
  const ballot = await sign(A, {
    type: 'anon-ballot', id: `poll:p1|consent|${ballotKey}`,
    voteKind: 'poll', voteId: 'p1|consent', ballotKey,
    signers: [A.accountId], aggSig: 'x', ...seal.fields,
  }, NOW - H);
  view.add(ballot);
  const signAnon = async (data: Record<string, any>, ts: number) => {
    const toSign = { data, publicKey: ballotKey, timestamp: ts, vectorClock: {} };
    const cid = await CryptoUtilsViem.generateCID(toSign);
    const withCid = { ...toSign, cid };
    const signature = await CryptoUtilsViem.signData(withCid, W.device.privateKey);
    return { ...withCid, signature } as SignedObject<any>;
  };
  const reveal = await signAnon({
    type: 'anon-reveal', id: `poll:p1|consent|${ballot.cid}`,
    voteKind: 'poll', voteId: 'p1|consent', ballotKey,
    ballotCid: ballot.cid, key: seal.key,
  }, NOW + H);
  expect((await validateRecord(reveal, view)).ok).toBe(true);
  const panel = (await votePanel(view, 'poll', 'p1|consent'))!;
  const holder = panel.shareholders[0];
  const holderAcct = holder === A.accountId ? A : B;
  const share = await sign(holderAcct, {
    type: 'tally-share', id: `poll:p1|consent|${holder}`,
    voteKind: 'poll', voteId: 'p1|consent',
    shares: [{ ballotCid: ballots[0].cid, x: 1, y: 'ab'.repeat(32) }],
  }, NOW + H);
  expect((await validateRecord(share, view)).ok).toBe(true);
});

it('stage poll option ids are deterministic across writers', async () => {
  const { stagePollOptions } = await import('./flow');
  const a = stagePollOptions('p1|objection', ['For', 'Against']);
  const b = stagePollOptions('p1|objection', ['For', 'Against']);
  expect(a).toEqual(b);
  expect(a[0]).toEqual({ id: 'p1|objection|opt0', text: 'For' });
});

/* ---------------------- 5c/A: revisions + restarts ---------------------- */

/** A proposal version bumping revision (chains on the previous head). */
async function revision(id: string, rev: number, prev: SignedObject<any>, ts: number, title = 't2') {
  return sign(A, {
    type: 'proposal', id, title, status: 'published',
    communityId: 'c1', ownerId: A.accountId, revision: rev,
    updatedAt: new Date(ts).toISOString(),
  }, ts, prev.cid);
}

/** A 5c consent round poll (`|consent|n`, proposalRevision recorded). */
async function consentRound(id: string, rev: number, endTs: number, ts = NOW - DAY) {
  view.add(await sign(A, {
    type: 'poll', id, title: 't', pollType: 'CONSENT', stage: 'consent',
    proposalRevision: rev,
    options: [{ id: 'o0', text: 'Consent' }, { id: 'o1', text: 'Object' }],
    status: 'PUBLISHED', communityId: 'c1', proposalId: 'p1',
    ownerId: A.accountId, anonymous: true,
    eligibleVoterIds: [A.accountId, B.accountId].sort(),
    startDate: new Date(ts).toISOString(),
    endDate: new Date(endTs).toISOString(),
  }, ts));
}

it('a revision while the round is open supersedes it and the next round is due', async () => {
  const { consentRounds, proposalOutcome } = { consentRounds: undefined as any, proposalOutcome: undefined as any };
  const { consentRounds: cr } = await import('./flow');
  await community({ decisionMethod: 'consent' });
  await proposal();
  await consentRound('p1|consent|1', 0, NOW + DAY);
  // The author revises while the round is open.
  const p1v1 = (await view.head('proposal', 'p1'))!;
  view.add(await revision('p1', 1, p1v1, NOW - H));
  const rounds = await cr(view, 'p1');
  expect(rounds.map((r) => [r.round, r.superseded])).toEqual([[1, true]]);
  const due = await dueDecisionPoll(view, 'p1', NOW);
  expect(due).toMatchObject({
    id: 'p1|consent|2', stage: 'consent', round: 2, proposalRevision: 1,
  });
});

it('a revision after the round ended does not supersede it', async () => {
  const { consentRounds } = await import('./flow');
  await community({ decisionMethod: 'consent' });
  await proposal();
  await consentRound('p1|consent|1', 0, NOW - H);
  await revealedResponse('p1|consent|1', 'o0');
  const p1v1 = (await view.head('proposal', 'p1'))!;
  view.add(await revision('p1', 1, p1v1, NOW));
  const rounds = await consentRounds(view, 'p1');
  expect(rounds[0].superseded).toBe(false);
  // Adopted by consent — nothing more is due.
  expect(await dueDecisionPoll(view, 'p1', NOW)).toBeNull();
});

it('the superseded round is ignored by the outcome and the next round drives the state', async () => {
  const { proposalOutcome } = await import('./outcome');
  await community({ decisionMethod: 'consent' });
  await proposal();
  await consentRound('p1|consent|1', 0, NOW + DAY);
  const p1v1 = (await view.head('proposal', 'p1'))!;
  view.add(await revision('p1', 1, p1v1, NOW - H));
  // Round 1 was superseded — it must not count as an open round.
  const before = await proposalOutcome(view, 'p1', NOW);
  expect(before?.text).toBe('Waiting for a deciding poll');
  await consentRound('p1|consent|2', 1, NOW + 2 * DAY, NOW - 30 * 60000);
  const after = await proposalOutcome(view, 'p1', NOW);
  expect(after?.state).toBe('responding');
});

it('consensus-fallback: a round closed with objections needs revision+1 for the next round', async () => {
  await community({ decisionMethod: 'consensus-fallback', consensusRounds: 3 });
  await proposal();
  await consentRound('p1|consent|1', 0, NOW - H);
  await revealedResponse('p1|consent|1', 'o1', 'no');
  // No revision yet — nothing is due.
  expect(await dueDecisionPoll(view, 'p1', NOW)).toBeNull();
  const p1v1 = (await view.head('proposal', 'p1'))!;
  view.add(await revision('p1', 1, p1v1, NOW - 30 * 60000));
  const due = await dueDecisionPoll(view, 'p1', NOW);
  expect(due).toMatchObject({ id: 'p1|consent|2', round: 2, proposalRevision: 1 });
});

it('consensus-fallback counts only rounds that closed with objections', async () => {
  await community({ decisionMethod: 'consensus-fallback', consensusRounds: 2 });
  await proposal();
  // Round 1 superseded — must not count toward the limit.
  await consentRound('p1|consent|1', 0, NOW + DAY);
  const p1v1 = (await view.head('proposal', 'p1'))!;
  view.add(await revision('p1', 1, p1v1, NOW - H));
  await consentRound('p1|consent|2', 1, NOW - H, NOW - 30 * 60000);
  await revealedResponse('p1|consent|2', 'o1', 'still no');
  // One objection round so far — a revise can still start round 3.
  view.add(await revision('p1', 2, (await view.head('proposal', 'p1'))!, NOW - 10 * 60000));
  const due = await dueDecisionPoll(view, 'p1', NOW);
  expect(due).toMatchObject({ id: 'p1|consent|3', round: 3 });
});

it('the round after a superseded round starts at the revision bump', async () => {
  const { votePanel } = await import('../voting/anon');
  await community({ decisionMethod: 'consent' });
  await proposal();
  await consentRound('p1|consent|1', 0, NOW + DAY);
  const p1v1 = (await view.head('proposal', 'p1'))!;
  // B joined only NOW - 30min; the bump is NOW - H (before B joined).
  const bumpTs = NOW - H;
  view.add(await revision('p1', 1, p1v1, bumpTs));
  view.add(await sign(A, {
    type: 'membership', id: `c1|${'0xc9'.repeat(10)}`, communityId: 'c1',
    accountId: '0x' + 'c9'.repeat(20), status: 'joined',
  }, NOW - 30 * 60000));
  const newMember = '0x' + 'c9'.repeat(20);
  await consentRound('p1|consent|2', 1, NOW + 2 * DAY, NOW - 50 * 60000);
  const panel = await votePanel(view, 'poll', 'p1|consent|2');
  // Electorate at the bump: the member who joined after must be absent.
  expect(panel?.eligible).not.toContain(newMember);
  expect(panel?.eligible).toEqual([A.accountId, B.accountId].sort());
});

/* --------------- 5c B-F: suggestions, alternatives, choice --------------- */

async function suggestion(id: string, over: Record<string, any> = {}, ts = NOW - 2 * H, signer = B) {
  view.add(await sign(signer, {
    type: 'suggestion', id, proposalId: 'p1',
    title: 't-sug', body: 'replacement text', ...over,
  }, ts));
  return (await view.head('suggestion', id))!;
}
async function response(sugId: string, accepted: boolean, ts = NOW - H) {
  view.add(await sign(A, {
    type: 'suggestion-response', id: `${sugId}|response`,
    suggestionId: sugId, accepted,
  }, ts));
}
async function alternative(sugId: string, ts = NOW - H, signer = B) {
  view.add(await sign(signer, {
    type: 'alternative', id: `${sugId}|alternative`,
    proposalId: 'p1', suggestionId: sugId,
  }, ts));
}

it('a suggestion with no response counts as declined after 48 h', async () => {
  const { suggestionDeclined } = await import('./flow');
  await community({ decisionMethod: 'consent' });
  await proposal();
  const sug = await suggestion('s1', {}, NOW - 50 * H);
  expect(await suggestionDeclined(view, sug, NOW - 2 * DAY)).toBe(false);
  expect(await suggestionDeclined(view, sug, NOW)).toBe(true);
  await response('s1', true, NOW - 49 * H);
  expect(await suggestionDeclined(view, sug, NOW + DAY)).toBe(false);
});

it('a response stamped past 48 h counts as no answer', async () => {
  const { suggestionDeclined } = await import('./flow');
  await community({ decisionMethod: 'consent' });
  await proposal();
  const sug = await suggestion('s1', {}, NOW - 60 * H);
  // An accept arriving after the 48 h window is response-late: the
  // implicit decline stands.
  await response('s1', true, NOW - 11 * H);
  expect(await suggestionDeclined(view, sug, NOW)).toBe(true);
});

it('counted alternatives: declined only, before the cutoff, at most 3', async () => {
  const { countedAlternatives } = await import('./flow');
  await community({ decisionMethod: 'consent' });
  await proposal();
  // declined (explicit)
  await suggestion('s1'); await response('s1', false);
  await alternative('s1', NOW - 5 * H);
  // declined (48 h silence)
  await suggestion('s2', {}, NOW - 60 * H);
  await alternative('s2', NOW - 4 * H);
  // still open — does not count
  await suggestion('s3'); await response('s3', true);
  await alternative('s3', NOW - 3 * H);
  // past the cutoff — does not count
  await suggestion('s4'); await response('s4', false);
  await alternative('s4', NOW + H);
  // three more declined → the cap keeps the earliest three
  for (const [i, name] of ['s5', 's6', 's7'].entries()) {
    await suggestion(name); await response(name, false);
    await alternative(name, NOW - (2 - i) * H);
  }
  const counted = await countedAlternatives(view, 'p1', NOW);
  expect(counted.map((a) => a.data.id)).toEqual([
    's1|alternative', 's2|alternative', 's5|alternative',
  ]);
});

it('a counted alternative makes the choice poll due instead of the objection vote', async () => {
  await community({ decisionMethod: 'consent' });
  await proposal();
  await consentRound('p1|consent|1', 0, NOW - H);
  await revealedResponse('p1|consent|1', 'o1', 'no');
  await suggestion('s1', {}, NOW - 4 * H);
  await response('s1', false);
  await alternative('s1', NOW - 2 * H);
  const due = await dueDecisionPoll(view, 'p1', NOW);
  expect(due).toMatchObject({
    id: 'p1|choice', stage: 'choice', pollType: 'RANKED_CHOICE',
    writtenBy: 'member', options: ['Original', 'Neither'],
  });
  expect(due?.eligibleAtMs).toBe(NOW - H);
});

it('alternatives outrank adoption too: choice is due even with no objections', async () => {
  await community({ decisionMethod: 'consent' });
  await proposal();
  await consentRound('p1|consent|1', 0, NOW - H);
  await revealedResponse('p1|consent|1', 'o0');
  await suggestion('s1', {}, NOW - 4 * H);
  await response('s1', false);
  await alternative('s1', NOW - 2 * H);
  expect((await dueDecisionPoll(view, 'p1', NOW))?.id).toBe('p1|choice');
});

it('a proposal with options goes straight to the choice poll', async () => {
  await community({ decisionMethod: 'consent' });
  view.add(await sign(A, {
    type: 'proposal', id: 'p1', title: 't', status: 'published',
    communityId: 'c1', ownerId: A.accountId,
    options: ['Plan A', 'Plan B'],
    updatedAt: new Date(NOW - DAY).toISOString(),
  }, NOW - DAY));
  const due = await dueDecisionPoll(view, 'p1', NOW);
  expect(due).toMatchObject({
    id: 'p1|choice', stage: 'choice', pollType: 'RANKED_CHOICE',
    options: ['Plan A', 'Plan B', 'Neither'],
  });
});

/** A sealed ranked ballot + plaintext reveal fixture. */
async function rankedBallot(pollId: string, ballotKey: string, ranking: string[], ts = NOW - 2 * H) {
  const seal = sealChoice({
    voteKind: 'poll', voteId: pollId, ballotKey,
    choice: { ranking },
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
}

async function choicePollFixture(endTs = NOW - H) {
  view.add(await sign(A, {
    type: 'poll', id: 'p1|choice', title: 'Choose: t', pollType: 'RANKED_CHOICE',
    stage: 'choice',
    options: [
      { id: 'p1|choice|opt0', text: 'Original' },
      { id: 'p1|choice|neither', text: 'Neither' },
    ],
    status: 'PUBLISHED', communityId: 'c1', proposalId: 'p1',
    ownerId: A.accountId, anonymous: true,
    eligibleVoterIds: [A.accountId, B.accountId].sort(),
    startDate: new Date(NOW - 3 * DAY).toISOString(),
    endDate: new Date(endTs).toISOString(),
  }, NOW - 3 * DAY));
}

it('choiceTally: the ranked winner is adopted; Neither and no winner are not', async () => {
  const { choiceTally, countedAlternatives } = await import('./flow');
  const { effectiveRules } = await import('../records/views');
  await community({ decisionMethod: 'consent' });
  await proposal();
  await suggestion('s1', {}, NOW - 4 * DAY);
  await response('s1', false);
  await alternative('s1', NOW - 3 * DAY);
  await consentRound('p1|consent|1', 0, NOW - 2 * DAY, NOW - 4 * DAY);
  await choicePollFixture(NOW - H);
  const rules = await effectiveRules(view, 'c1', NOW);
  const poll = (await view.head('poll', 'p1|choice'))!;
  // Ballot ranks the alternative above Original; Neither last.
  await rankedBallot('p1|choice', '0x' + 'aa'.repeat(20), ['s1|alternative', 'p1|choice|opt0', 'p1|choice|neither']);
  await rankedBallot('p1|choice', '0x' + 'bb'.repeat(20), ['p1|choice|opt0', 'p1|choice|neither']);
  await rankedBallot('p1|choice', '0x' + 'cc'.repeat(20), ['s1|alternative', 'p1|choice|neither']);
  const ct = await choiceTally(view, poll, rules, NOW);
  expect(ct.options.map((o) => o.id)).toEqual([
    'p1|choice|opt0', 's1|alternative', 'p1|choice|neither']);
  expect(ct.options[1].label).toBe('Alternative 1');
  expect(ct.winnerId).toBe('s1|alternative');
  expect(ct.adopted).toBe(true);
  // Neither sweeping every first choice is not adopted.
  const view2 = new MemView();
  const keep = { A, B };
  view2.add(...keep.A.links, ...keep.B.links);
  // rebuild a Neither-wins ballot set on a second scenario below instead.
});

it('choiceTally: Neither winning is not adopted; outcome text says so', async () => {
  const { choiceTally } = await import('./flow');
  const { proposalOutcome } = await import('./outcome');
  const { effectiveRules } = await import('../records/views');
  await community({ decisionMethod: 'consent' });
  await proposal();
  await consentRound('p1|consent|1', 0, NOW - 2 * DAY, NOW - 4 * DAY);
  await choicePollFixture(NOW - H);
  const rules = await effectiveRules(view, 'c1', NOW);
  const poll = (await view.head('poll', 'p1|choice'))!;
  await rankedBallot('p1|choice', '0x' + 'd1'.repeat(10), ['p1|choice|neither']);
  await rankedBallot('p1|choice', '0x' + 'd2'.repeat(10), ['p1|choice|opt0', 'p1|choice|neither']);
  await rankedBallot('p1|choice', '0x' + 'd3'.repeat(10), ['p1|choice|neither', 'p1|choice|opt0']);
  const ct = await choiceTally(view, poll, rules, NOW);
  expect(ct.winnerId).toBe('p1|choice|neither');
  expect(ct.adopted).toBe(false);
  const o = await proposalOutcome(view, 'p1', NOW);
  expect(o?.state).toBe('not-adopted');
  expect(o?.text).toContain('ranked choice');
});

it('choiceTally: supermajority needs the pairwise win over Neither', async () => {
  const { choiceTally } = await import('./flow');
  const { effectiveRules } = await import('../records/views');
  await community({ decisionMethod: 'supermajority', supermajorityPercent: 67 });
  await proposal();
  await choicePollFixture(NOW - H);
  const rules = await effectiveRules(view, 'c1', NOW);
  const poll = (await view.head('poll', 'p1|choice'))!;
  // 2 of 3 rank Original above Neither — 67% needed, not adopted.
  await rankedBallot('p1|choice', '0x' + 'e1'.repeat(10), ['p1|choice|opt0', 'p1|choice|neither']);
  await rankedBallot('p1|choice', '0x' + 'e2'.repeat(10), ['p1|choice|opt0', 'p1|choice|neither']);
  await rankedBallot('p1|choice', '0x' + 'e3'.repeat(10), ['p1|choice|neither', 'p1|choice|opt0']);
  const ct = await choiceTally(view, poll, rules, NOW);
  expect(ct.winnerId).toBe('p1|choice|opt0');
  expect(ct.adopted).toBe(false);
  await rankedBallot('p1|choice', '0x' + 'e4'.repeat(10), ['p1|choice|opt0', 'p1|choice|neither']);
  const ct2 = await choiceTally(view, poll, rules, NOW);
  expect(ct2.adopted).toBe(true);
});

it('raced choice poll versions tally and panel identically', async () => {
  const { votePanel } = await import('../voting/anon');
  await community({ decisionMethod: 'consent' });
  await proposal();
  await choicePollFixture(NOW + DAY);
  // A second raced version: different author and timestamp, same content.
  view.add(await sign(B, {
    type: 'poll', id: 'p1|choice', title: 'Choose: t', pollType: 'RANKED_CHOICE',
    stage: 'choice',
    options: [
      { id: 'p1|choice|opt0', text: 'Original' },
      { id: 'p1|choice|neither', text: 'Neither' },
    ],
    status: 'PUBLISHED', communityId: 'c1', proposalId: 'p1',
    ownerId: B.accountId, anonymous: true,
    eligibleVoterIds: [A.accountId, B.accountId].sort(),
    startDate: new Date(NOW - 3 * DAY).toISOString(),
    endDate: new Date(NOW + DAY).toISOString(),
  }, NOW - 3 * DAY + 5));
  const panel = await votePanel(view, 'poll', 'p1|choice');
  expect(panel?.seed).toContain('p1|choice');
  expect(panel?.eligible).toEqual([A.accountId, B.accountId].sort());
});

/* ---------- per-writer decision-close convergence (5d) ---------- */

it('per-writer closes converge on the lowest-cid canonical close regardless of arrival order', async () => {
  const { validateRecord } = await import('../records/engine');
  const { canonicalClose, effectiveEnd } = await import('./flow');
  const { proposalOutcome } = await import('./outcome');
  const ballots = await sealedPollWithBallots(NOW + 72 * H);
  const cids = ballots.map((b) => b.cid).sort();
  const closeA = await sign(A, {
    type: 'decision-close', id: `p1|consent|close|${A.accountId}`,
    pollId: 'p1|consent', ballotCids: cids,
  }, NOW);
  const closeB = await sign(B, {
    type: 'decision-close', id: `p1|consent|close|${B.accountId}`,
    pollId: 'p1|consent', ballotCids: cids,
  }, NOW + 1);
  expect((await validateRecord(closeA, view)).ok).toBe(true);
  expect((await validateRecord(closeB, view)).ok).toBe(true);
  const want = [closeA, closeB].sort((x, y) => (x.cid < y.cid ? -1 : 1))[0];
  const base = [...view.objects.values()];
  // Two replicas ingesting the same closes in opposite order converge.
  const v1 = new MemView(); v1.add(...base, closeA, closeB);
  const v2 = new MemView(); v2.add(...base, closeB, closeA);
  expect((await canonicalClose(v1, 'p1|consent'))!.cid).toBe(want.cid);
  expect((await canonicalClose(v2, 'p1|consent'))!.cid).toBe(want.cid);
  const p1 = await v1.head('poll', 'p1|consent');
  const p2 = await v2.head('poll', 'p1|consent');
  expect(await effectiveEnd(v1, p1!)).toBe(await effectiveEnd(v2, p2!));
  const o1 = await proposalOutcome(v1, 'p1', NOW + 3 * H);
  const o2 = await proposalOutcome(v2, 'p1', NOW + 3 * H);
  expect(o1?.text).toBe(o2?.text);
});

it('a legacy shared-id decision-close still validates and is canonical', async () => {
  const { validateRecord } = await import('../records/engine');
  const { canonicalClose } = await import('./flow');
  const ballots = await sealedPollWithBallots(NOW + 72 * H);
  const cids = ballots.map((b) => b.cid).sort();
  const legacy = await sign(B, {
    type: 'decision-close', id: 'p1|consent|close', pollId: 'p1|consent',
    ballotCids: cids,
  }, NOW);
  expect((await validateRecord(legacy, view)).ok).toBe(true);
  view.add(legacy);
  expect((await canonicalClose(view, 'p1|consent'))!.cid).toBe(legacy.cid);
});

it('a member may write at most one close per poll; a mistargeted writer id is refused', async () => {
  const { validateRecord } = await import('../records/engine');
  const ballots = await sealedPollWithBallots(NOW + 72 * H);
  const cids = ballots.map((b) => b.cid).sort();
  const first = await sign(A, {
    type: 'decision-close', id: `p1|consent|close|${A.accountId}`,
    pollId: 'p1|consent', ballotCids: cids,
  }, NOW);
  view.add(first);
  // Same member, second close → same deterministic id. Canonical
  // raced-id rule: refused unless its cid undercuts the held one —
  // the surviving close is the lowest-cid write on every replica.
  const second = await sign(A, {
    type: 'decision-close', id: `p1|consent|close|${A.accountId}`,
    pollId: 'p1|consent', ballotCids: cids,
  }, NOW + 1000);
  const v = await validateRecord(second, view);
  expect(v.ok ?? false).toBe(second.cid < first.cid);
  if (!v.ok) expect((v as { reason?: string }).reason).toBe('conflicting-decision-close');
  // An id naming a different member than the author is refused.
  const wrong = await sign(A, {
    type: 'decision-close', id: `p1|consent|close|${B.accountId}`,
    pollId: 'p1|consent', ballotCids: cids,
  }, NOW + 2000);
  const v2 = await validateRecord(wrong, view);
  expect(v2.ok).toBe(false);
  expect(v2.reason).toBe('entry-id-mismatch');
});
