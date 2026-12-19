/** @jest-environment node */
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { validateRecord } from './engine';
import { resolveHead } from './heads';
import { effectiveRuleOverrides, effectiveRules } from './views';
import { checkRulebook, MIN_NOTICE_MS } from './guardrails';
import type { ReplicaView } from './types';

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
    if (!links?.length) {
      const { SigchainError } = await import('../identity');
      throw new SigchainError('no-genesis');
    }
    return resolveSigchain(links);
  }
}

interface Acct { accountId: string; device: DeviceKey; links: SignedObject<SigchainLinkData>[] }
async function mkAcct(label = 'd'): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'other' });
  return { accountId, device, links: [genesis] };
}
async function sign(acct: Acct, data: Record<string, any>, previousCid?: string, ts?: number) {
  const timestamp = ts ?? Date.now();
  const toSign = {
    data: { chainSeq: 0, createdAt: new Date(timestamp).toISOString(), ...data, authorId: acct.accountId },
    publicKey: acct.device.address,
    timestamp,
    vectorClock: {},
    previousCid,
  };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const withCid = { ...toSign, cid };
  const signature = await CryptoUtilsViem.signData(withCid, acct.device.privateKey);
  return { ...withCid, signature } as SignedObject<any>;
}

let view: MemView; let A: Acct; let B: Acct;
beforeEach(async () => {
  view = new MemView();
  A = await mkAcct('a'); B = await mkAcct('b');
  view.add(...A.links, ...B.links);
});
const put = (o: SignedObject<any>) => view.add(o);
const bad = async (o: SignedObject<any>, reason: string, opts?: { local?: boolean }) =>
  expect((await validateRecord(o, view, opts)).ok ? 'OK' : (await validateRecord(o, view, opts)).reason).toBe(reason);
const ok = async (o: SignedObject<any>, opts?: { local?: boolean }) =>
  expect(await validateRecord(o, view, opts)).toEqual({ ok: true });

async function mkCommunity(owner: Acct, id = 'c1') {
  put(await sign(owner, { type: 'community', id, name: id, visibility: 'public', ownerId: owner.accountId }));
  put(await sign(owner, { type: 'membership', id: `${id}|${owner.accountId}`, communityId: id, accountId: owner.accountId, status: 'joined' }));
}
const ruleProposal = (change: any, id = 'rp1') => sign(A, {
  type: 'proposal', id, title: 't', status: 'published',
  communityId: 'c1', ownerId: A.accountId, ruleChange: change,
});
const passedVote = async (id: string, eligible: string[], forVoters: Acct[], against: Acct[] = []) => {
  put(await sign(A, {
    type: 'poll', id, title: 'q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'CLOSED', communityId: 'c1', proposalId: id === 'pv-poll' ? 'pv' : 'rp1',
    ownerId: A.accountId, eligibleVoterIds: eligible,
    endDate: new Date(Date.now() - 1000).toISOString(),
  }));
  for (const v of forVoters) put(await sign(v, { type: 'ballot', id: `${id}|${v.accountId}`, pollId: id, selections: ['o1'] }));
  for (const v of against) put(await sign(v, { type: 'ballot', id: `${id}|${v.accountId}`, pollId: id, selections: ['o2'] }));
};

describe('checkRulebook', () => {
  it('accepts a clean payload', () => {
    expect(checkRulebook({ quorumPercent: 25, responseWindowHours: 48 })).toEqual([]);
    expect(checkRulebook({ decisionMethod: 'majority', attributedVotes: true })).toEqual([]);
  });
  it('rejects unknown keys (weights, exclusion, anything off-spec)', () => {
    for (const key of ['memberWeights', 'excludeMembers', 'ownersOnly', 'madeUpKey']) {
      const v = checkRulebook({ [key]: 2 });
      expect(v[0]?.reason).toBe('guardrail-1');
    }
  });
  it('rejects windows below the 24h minimum', () => {
    expect(checkRulebook({ responseWindowHours: 4 })[0]?.reason).toBe('guardrail-4');
    expect(checkRulebook({ objectionVoteHours: 12 })[0]?.reason).toBe('guardrail-4');
    expect(checkRulebook({ drawRefusalHours: 1 })[0]?.reason).toBe('guardrail-4');
    expect(checkRulebook({ nominationHours: 23 })[0]?.reason).toBe('guardrail-4');
    expect(MIN_NOTICE_MS).toBe(24 * 3600 * 1000);
  });
  it('rejects rule-change bars above the ceiling', () => {
    expect(checkRulebook({ ruleChangeThresholdPercent: 95 })[0]?.reason).toBe('guardrail-3');
    expect(checkRulebook({ ruleChangeSeconds: 2 })[0]?.reason).toBe('guardrail-3');
  });
  it('rejects other out-of-range values', () => {
    expect(checkRulebook({ quorumPercent: 150 })).not.toEqual([]);
    expect(checkRulebook({ secondsPercent: 'lots' })).not.toEqual([]);
    expect(checkRulebook({ decisionMethod: 'unanimity' })).not.toEqual([]);
    expect(checkRulebook({ attributedVotes: 'yes' })).not.toEqual([]);
    expect(checkRulebook('not an object')).not.toEqual([]);
  });
});

describe('guardrail enforcement on records', () => {
  it('rejects a rule-change proposal that breaks each guardrail, at write', async () => {
    await mkCommunity(A);
    const local = { local: true };
    await bad(await ruleProposal({ memberWeights: { [A.accountId]: 2 } }), 'guardrail-1', local);
    await bad(await ruleProposal({ ruleChangeThresholdPercent: 91 }), 'guardrail-3', local);
    await bad(await ruleProposal({ ruleChangeSeconds: 5 }), 'guardrail-3', local);
    await bad(await ruleProposal({ responseWindowHours: 2 }), 'guardrail-4', local);
    await ok(await ruleProposal({ quorumPercent: 10, attributedVotes: true }), local);
    await ok(await ruleProposal({ decisionMethod: 'consent', responseWindowHours: 72 }, 'rp2'), local);
  });
  it('rejects bad rules on a community record the same way', async () => {
    const local = { local: true };
    await bad(await sign(A, {
      type: 'community', id: 'cx', name: 'cx', visibility: 'public',
      ownerId: A.accountId, rules: { responseWindowHours: 1 },
    }), 'guardrail-4', local);
    await ok(await sign(A, {
      type: 'community', id: 'cy', name: 'cy', visibility: 'public',
      ownerId: A.accountId, rules: { decisionMethod: 'consent' },
    }), local);
  });
});

describe('0.1.5 ingest compatibility (D13)', () => {
  // 0.1.5 never validated ruleChange, so a 0.1.5-written record can hold
  // values the guardrails now refuse — a 0.1.6 device must still ingest
  // it (it is stored, never applied: effectiveRuleOverrides skips it).
  it('stores a legacy-keyed payload that fails the guardrails', async () => {
    await mkCommunity(A);
    await ok(await ruleProposal({ secondsPercent: 500 }, 'legacy1'));
    await ok(await ruleProposal(
      { ruleChangeThresholdPercent: 99, quorumPercent: 10 }, 'legacy2'));
    await ok(await sign(A, {
      type: 'community', id: 'cx', name: 'cx', visibility: 'public',
      ownerId: A.accountId, rules: { quorumPercent: 150 },
    }));
  });
  it('rejects an invalid payload carrying any post-0.1.5 key at ingest', async () => {
    await mkCommunity(A);
    await bad(await ruleProposal(
      { secondsPercent: 500, decisionMethod: 'king' }, 'mixed1'), 'guardrail-1');
    await bad(await ruleProposal({ responseWindowHours: 2 }, 'mixed2'), 'guardrail-4');
    await bad(await sign(A, {
      type: 'community', id: 'cx', name: 'cx', visibility: 'public',
      ownerId: A.accountId, rules: { quorumPercent: 150, agendaBar: 'lottery' },
    }), 'guardrail-1');
  });
  it('still enforces the guardrails on local writes', async () => {
    await mkCommunity(A);
    await bad(await ruleProposal({ secondsPercent: 500 }, 'local1'), 'guardrail-1', { local: true });
    await bad(await sign(A, {
      type: 'community', id: 'cx', name: 'cx', visibility: 'public',
      ownerId: A.accountId, rules: { quorumPercent: 150 },
    }), 'guardrail-1', { local: true });
    await ok(await ruleProposal(
      { secondsPercent: 50, responseWindowHours: 72 }, 'local2'), { local: true });
  });
});

describe('adoption: guardrail 5 needs every member', () => {
  it('a named-votes payload fails to apply on an ordinary pass', async () => {
    await mkCommunity(A);
    put(await sign(B, { type: 'membership', id: `c1|${B.accountId}`, communityId: 'c1', accountId: B.accountId, status: 'joined' }));
    put(await ruleProposal({ attributedVotes: true }));
    // Passes 1 For / 0 Against of 2 eligible — not every member.
    await passedVote('rp1-poll', [A.accountId, B.accountId], [A]);
    expect(await effectiveRuleOverrides(view, 'c1')).toEqual({});
    expect((await effectiveRules(view, 'c1')).attributedVotes).toBe(false);
  });
  it('applies when every member votes For', async () => {
    await mkCommunity(A);
    put(await sign(B, { type: 'membership', id: `c1|${B.accountId}`, communityId: 'c1', accountId: B.accountId, status: 'joined' }));
    put(await ruleProposal({ attributedVotes: true, quorumPercent: 10 }));
    await passedVote('rp1-poll', [A.accountId, B.accountId], [A, B]);
    expect(await effectiveRuleOverrides(view, 'c1')).toEqual({ attributedVotes: true, quorumPercent: 10 });
  });
  it('skips a stored payload that fails checkRulebook', async () => {
    await mkCommunity(A);
    // Written before guardrails existed (or by a hostile client): held,
    // but never applies.
    const hostile = await sign(A, {
      type: 'proposal', id: 'rp1', title: 't', status: 'published',
      communityId: 'c1', ownerId: A.accountId, ruleChange: { ruleChangeThresholdPercent: 99 },
    });
    view.objects.set(hostile.cid, hostile);
    await passedVote('rp1-poll', [A.accountId], [A]);
    expect(await effectiveRuleOverrides(view, 'c1')).toBeUndefined();
  });
});
