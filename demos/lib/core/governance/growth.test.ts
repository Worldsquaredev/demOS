/** @jest-environment node */
/**
 * Governance 5a (ADR 066): the section 3.9 membership triggers arm only
 * when the joined count has held for 14 days, hide once their payload is
 * already the effective rulebook, and hand off to a proposal that
 * carries their `fromSuggestion` id.
 */
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { resolveHead } from '../records/heads';
import { growthSuggestions, GROWTH_TRIGGERS } from './growth';
import { checkRulebook } from '../records/guardrails';
import type { ReplicaView } from '../records/types';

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

let view: MemView; let owner: Acct;
const NOW = 1_800_000_000_000;
const DAY = 24 * 3600 * 1000;

beforeEach(async () => {
  view = new MemView();
  owner = await mkAcct('o');
  view.add(...owner.links);
  view.add(await sign(owner, {
    type: 'community', id: 'c1', name: 'c1', visibility: 'public', ownerId: owner.accountId,
    // A 72h window so the response-window rate suggestion (168h) is a
    // real change, not already in effect.
    rules: { responseWindowHours: 72 },
  }, NOW - 40 * DAY));
});

/** Joins `n` members (owner included in the count) at `joinedAt`. */
async function join(n: number, joinedAt: number) {
  view.add(await sign(owner, {
    type: 'membership', id: `c1|${owner.accountId}`, communityId: 'c1',
    accountId: owner.accountId, status: 'joined',
  }, joinedAt));
  for (let i = 2; i <= n; i++) {
    view.add(await sign(owner, {
      type: 'membership', id: `c1|m${i}`, communityId: 'c1',
      accountId: `m${i}`, status: 'joined',
    }, joinedAt));
  }
}

it('fires the 10-member trigger only after the count holds 14 days', async () => {
  await join(10, NOW - 7 * DAY);
  expect(await growthSuggestions(view, 'c1', NOW)).toEqual([]);
  const later = await growthSuggestions(view, 'c1', NOW + 8 * DAY);
  const s10 = later.find((s) => s.id === 'growth-10');
  expect(s10).toBeDefined();
  expect(s10?.ruleChange).toEqual({ agendaBar: 'one-second', secondsRequired: 1, responseWindowHours: 168 });
  expect(s10?.summary.length).toBeGreaterThan(0);
  expect(s10?.reason.length).toBeGreaterThan(0);
});

it('does not fire below the level', async () => {
  await join(9, NOW - 30 * DAY);
  expect(await growthSuggestions(view, 'c1', NOW)).toEqual([]);
});

it('offers each armed level once, lowest levels first', async () => {
  await join(25, NOW - 30 * DAY);
  const out = await growthSuggestions(view, 'c1', NOW);
  expect(out.map((s) => s.id)).toEqual(['growth-10', 'growth-25']);
  expect(out[1].ruleChange).toEqual({ decisionMethod: 'majority', discussionPeriodDays: 3 });
});

it('hides a suggestion whose payload is already in effect', async () => {
  // electionCountingMulti resolves to 'stv' by default, so the level-150
  // payload is a no-op and must never be suggested.
  await join(150, NOW - 30 * DAY);
  const out = await growthSuggestions(view, 'c1', NOW);
  expect(out.map((s) => s.id)).toEqual(['growth-10', 'growth-25', 'growth-50']);
  expect(out.some((s) => s.id === 'growth-150')).toBe(false);
});

it('hands off to the proposal that took the suggestion up', async () => {
  await join(10, NOW - 30 * DAY);
  view.add(await sign(owner, {
    type: 'proposal', id: 'p9', title: 't', status: 'published',
    communityId: 'c1', ownerId: owner.accountId,
    ruleChange: { agendaBar: 'one-second' }, fromSuggestion: 'growth-10',
  }, NOW - DAY));
  const out = await growthSuggestions(view, 'c1', NOW);
  expect(out).toEqual([expect.objectContaining({ id: 'growth-10', takenBy: 'p9' })]);
});

it('retires the level when the taking proposal is archived', async () => {
  await join(10, NOW - 30 * DAY);
  view.add(await sign(owner, {
    type: 'proposal', id: 'p9', title: 't', status: 'archived',
    communityId: 'c1', ownerId: owner.accountId,
    ruleChange: { agendaBar: 'one-second' }, fromSuggestion: 'growth-10',
  }, NOW - DAY));
  expect(await growthSuggestions(view, 'c1', NOW)).toEqual([]);
});

it('retires the level when the taking proposal\'s vote closed unadopted', async () => {
  await join(10, NOW - 30 * DAY);
  view.add(await sign(owner, {
    type: 'proposal', id: 'p9', title: 't', status: 'published',
    communityId: 'c1', ownerId: owner.accountId,
    ruleChange: { agendaBar: 'one-second' }, fromSuggestion: 'growth-10',
  }, NOW - 10 * DAY));
  view.add(await sign(owner, {
    type: 'poll', id: 'p9-poll', title: 'q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'CLOSED', communityId: 'c1', proposalId: 'p9',
    ownerId: owner.accountId, eligibleVoterIds: ['m1'],
    endDate: new Date(NOW - 2 * DAY).toISOString(),
  }, NOW - 9 * DAY));
  expect(await growthSuggestions(view, 'c1', NOW)).toEqual([]);
});

it('still hands off while the vote on it is open', async () => {
  await join(10, NOW - 30 * DAY);
  view.add(await sign(owner, {
    type: 'proposal', id: 'p9', title: 't', status: 'published',
    communityId: 'c1', ownerId: owner.accountId,
    ruleChange: { agendaBar: 'one-second' }, fromSuggestion: 'growth-10',
  }, NOW - 10 * DAY));
  view.add(await sign(owner, {
    type: 'poll', id: 'p9-poll', title: 'q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'PUBLISHED', communityId: 'c1', proposalId: 'p9',
    ownerId: owner.accountId, eligibleVoterIds: ['m1'],
    endDate: new Date(NOW + 2 * DAY).toISOString(),
  }, NOW - 9 * DAY));
  const out = await growthSuggestions(view, 'c1', NOW);
  expect(out).toEqual([expect.objectContaining({ id: 'growth-10', takenBy: 'p9' })]);
});

it('never suggests in the global community and every payload passes the guardrails', async () => {
  expect(await growthSuggestions(view, 'global', NOW)).toEqual([]);
  for (const t of GROWTH_TRIGGERS) expect(checkRulebook(t.ruleChange)).toEqual([]);
});

/* --------------------------- 5b/K: rate triggers --------------------------- */

/** Six voter accounts (ballots dedupe by authorId). */
async function voters(n = 6): Promise<Acct[]> {
  const out: Acct[] = [];
  for (let i = 0; i < n; i++) {
    const a = await mkAcct(`v${i}`);
    view.add(...a.links);
    out.push(a);
  }
  return out;
}

/** A closed consent poll whose counted ballots are signed per voter. */
async function consentPoll(
  id: string, eligible: Acct[], ballots: { text: string; note?: string }[], closedAt: number,
) {
  const options = [
    { id: 'o-consent', text: 'Consent' },
    { id: 'o-object', text: 'Object' },
  ];
  view.add(await sign(owner, {
    type: 'poll', id, title: 'consent', pollType: 'CONSENT', stage: 'consent',
    proposalId: `prop-${id}`, communityId: 'c1', status: 'CLOSED',
    options, ownerId: owner.accountId,
    eligibleVoterIds: eligible.map((a) => a.accountId),
    endDate: new Date(closedAt).toISOString(),
  }, closedAt - 3 * DAY));
  for (let i = 0; i < ballots.length; i++) {
    const opt = options.find((o) => o.text === ballots[i].text)!;
    view.add(await sign(eligible[i], {
      type: 'ballot', id: `${id}|${eligible[i].accountId}`, pollId: id,
      selections: [opt.id], ...(ballots[i].note ? { note: ballots[i].note } : {}),
    }, closedAt - DAY));
  }
}

it('suggests a longer window and majority after three low-response consent polls', async () => {
  await join(6, NOW - 60 * DAY);
  const vs = await voters();
  for (let i = 0; i < 3; i++) {
    await consentPoll(`cp${i}`, vs,
      [{ text: 'Consent' }, { text: 'Consent' }], NOW - (10 - i) * DAY);
  }
  const out = await growthSuggestions(view, 'c1', NOW);
  const ids = out.map((s) => s.id);
  expect(ids).toContain('growth-response-window');
  expect(ids).toContain('growth-response-method');
  expect(out.find((s) => s.id === 'growth-response-window')?.ruleChange)
    .toEqual({ responseWindowHours: 168 });
  expect(out.find((s) => s.id === 'growth-response-method')?.ruleChange)
    .toEqual({ decisionMethod: 'majority' });
});

it('does not fire when half or more responded, nor below three polls', async () => {
  await join(6, NOW - 60 * DAY);
  const vs = await voters();
  // 3 of 6 responded — exactly half — in two polls only.
  for (let i = 0; i < 2; i++) {
    await consentPoll(`cp${i}`, vs,
      [{ text: 'Consent' }, { text: 'Consent' }, { text: 'Consent' }],
      NOW - (10 - i) * DAY);
  }
  const out = await growthSuggestions(view, 'c1', NOW);
  expect(out.some((s) => s.id.startsWith('growth-response'))).toBe(false);
});

it('suggests agreement-then-vote after three objected consent rounds', async () => {
  await join(6, NOW - 60 * DAY);
  const vs = await voters();
  for (let i = 0; i < 3; i++) {
    await consentPoll(`cp${i}`, vs,
      [{ text: 'Consent' }, { text: 'Consent' }, { text: 'Object', note: 'no' }],
      NOW - (10 - i) * DAY);
  }
  const out = await growthSuggestions(view, 'c1', NOW);
  const s = out.find((x) => x.id === 'growth-objection-turn');
  expect(s).toBeDefined();
  expect(s?.ruleChange).toEqual({ decisionMethod: 'agreement-then-vote' });
});

it('a fully responded clean round breaks both streaks', async () => {
  await join(6, NOW - 60 * DAY);
  const vs = await voters();
  await consentPoll('cp0', vs, [{ text: 'Consent' }, { text: 'Consent' }], NOW - 10 * DAY);
  await consentPoll('cp1', vs, [{ text: 'Consent' }, { text: 'Object', note: 'x' }], NOW - 9 * DAY);
  // Newest is fully consented — both streaks are 1, not 3.
  await consentPoll('cp2', vs,
    [{ text: 'Consent' }, { text: 'Consent' }, { text: 'Consent' }, { text: 'Consent' }],
    NOW - 8 * DAY);
  const out = await growthSuggestions(view, 'c1', NOW);
  expect(out.some((s) => s.id.startsWith('growth-response') || s.id === 'growth-objection-turn')).toBe(false);
});

it('hands a rate suggestion off to its proposal', async () => {
  await join(6, NOW - 60 * DAY);
  const vs = await voters();
  for (let i = 0; i < 3; i++) {
    await consentPoll(`cp${i}`, vs, [{ text: 'Consent' }], NOW - (10 - i) * DAY);
  }
  view.add(await sign(owner, {
    type: 'proposal', id: 'p-rate', title: 't', status: 'published',
    communityId: 'c1', ownerId: owner.accountId,
    ruleChange: { responseWindowHours: 168 }, fromSuggestion: 'growth-response-window',
  }, NOW - DAY));
  const out = await growthSuggestions(view, 'c1', NOW);
  expect(out.find((s) => s.id === 'growth-response-window')?.takenBy).toBe('p-rate');
  expect(out.find((s) => s.id === 'growth-response-method')).toBeDefined();
});
