/** @jest-environment node */
/**
 * Sealed-only rule adoption + the bounded honest-lag grace: an
 * anonymous rule-change adoption counts only once its counted set is
 * final (decision-close / seal window) on records stamped <= the poll's
 * own timestamp, and a poll's ruleSnapshot is valid under the sealed
 * rules OR the rules derivable with the last RULE_ADOPTION_GRACE_MS of
 * seals excluded. The lab bug this fixes: poll authors stamped
 * snapshots while their tally chain was still converging, and every
 * replica that validated the poll after the seal landed rejected it
 * for good.
 */
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { resolveHead } from './heads';
import type { ReplicaView } from './types';
import { effectiveRules, RULE_ADOPTION_GRACE_MS } from './views';
import { validateRecord } from './engine';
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

interface Acct { accountId: string; device: DeviceKey; genesis: SignedObject<any> }
async function mkAcct(label: string) {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'other' });
  return { accountId, device, genesis };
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
const COMM = 'c1';
const DPOLL = 'd1'; // the anonymous sealed decision poll
const PROP = 'prc'; // the rule-change proposal

let A: Acct; let B: Acct;

/** Community + proposal + anonymous sealed decision poll (one For
 *  ballot, revealed) — everything except the seal/close record itself,
 *  which each test adds where it wants it. The ballot is built once per
 *  test and shared across replica views (sealChoice is randomised). */
async function adoptionView(
  shared?: { ballot: SignedObject<any>; reveal: SignedObject<any> },
): Promise<MemView> {
  const view = new MemView();
  view.add(A.genesis, B.genesis);
  view.add(await sign(A, {
    type: 'community', id: COMM, name: 'c1', visibility: 'private',
    ownerId: A.accountId, rules: { decisionMethod: 'vote' },
  }, NOW - 40 * DAY));
  for (const m of [A, B]) {
    view.add(await sign(m, {
      type: 'membership', id: `${COMM}|${m.accountId}`, communityId: COMM,
      accountId: m.accountId, status: 'joined',
    }, NOW - 40 * DAY));
  }
  view.add(await sign(A, {
    type: 'proposal', id: PROP, title: 'shorter fuse', status: 'published',
    communityId: COMM, ownerId: A.accountId,
    ruleChange: { drawRefusalHours: 24 },
    updatedAt: new Date(NOW - 11 * DAY).toISOString(),
  }, NOW - 11 * DAY));
  view.add(await sign(A, {
    type: 'poll', id: DPOLL, title: 'Adopt?', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o0', text: 'For' }, { id: 'o1', text: 'Against' }],
    status: 'PUBLISHED', communityId: COMM, proposalId: PROP,
    ownerId: A.accountId, anonymous: true, finality: 'sealed',
    eligibleVoterIds: [A.accountId, B.accountId].sort(),
    startDate: new Date(NOW - 10 * DAY).toISOString(),
    endDate: new Date(NOW - 9 * DAY).toISOString(),
    ruleSnapshot: await effectiveRules(view, COMM, NOW - 10 * DAY),
  }, NOW - 10 * DAY));
  if (shared) {
    view.add(shared.ballot, shared.reveal);
    return view;
  }
  const seal = sealChoice({
    voteKind: 'poll', voteId: DPOLL, ballotKey: '0xk1',
    choice: { selections: ['o0'] },
    holders: [{ accountId: A.accountId, devicePubKeys: [] }], t: 1,
  });
  const ballot = await sign(A, {
    type: 'anon-ballot', id: `poll:${DPOLL}|0xk1`,
    voteKind: 'poll', voteId: DPOLL, ballotKey: '0xk1', ...seal.fields,
  }, NOW - 10 * DAY + H);
  const reveal = await sign(A, {
    type: 'anon-reveal', id: `poll:${DPOLL}|reveal|${A.accountId}`,
    voteKind: 'poll', voteId: DPOLL, ballotCid: ballot.cid, key: seal.key,
  }, NOW - 9 * DAY + H);
  view.add(ballot, reveal);
  return view;
}

async function adoptionParts() {
  const seal = sealChoice({
    voteKind: 'poll', voteId: DPOLL, ballotKey: '0xk1',
    choice: { selections: ['o0'] },
    holders: [{ accountId: A.accountId, devicePubKeys: [] }], t: 1,
  });
  const ballot = await sign(A, {
    type: 'anon-ballot', id: `poll:${DPOLL}|0xk1`,
    voteKind: 'poll', voteId: DPOLL, ballotKey: '0xk1', ...seal.fields,
  }, NOW - 10 * DAY + H);
  const reveal = await sign(A, {
    type: 'anon-reveal', id: `poll:${DPOLL}|reveal|${A.accountId}`,
    voteKind: 'poll', voteId: DPOLL, ballotCid: ballot.cid, key: seal.key,
  }, NOW - 9 * DAY + H);
  return { ballot, reveal };
}

/** The poll whose ruleSnapshot is under test — an ordinary community
 *  poll stamped by a member at `ts`. */
async function stampedPoll(snapshot: unknown, ts: number, id = 'q1') {
  return sign(A, {
    type: 'poll', id, title: 'q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'p0', text: 'yes' }, { id: 'p1', text: 'no' }],
    status: 'PUBLISHED', communityId: COMM,
    ownerId: A.accountId,
    eligibleVoterIds: [A.accountId, B.accountId].sort(),
    startDate: new Date(ts).toISOString(),
    endDate: new Date(ts + DAY).toISOString(),
    ruleSnapshot: snapshot,
  }, ts);
}

beforeEach(async () => {
  A = await mkAcct('a'); B = await mkAcct('b');
});

describe('sealed-only rule adoption', () => {
  it('(d) an unsealed adoption never changes effectiveRules, whatever the tally shows', async () => {
    const view = await adoptionView(await adoptionParts());
    // Ballot + reveal held, no close and no seals: partial tallies
    // change nothing, for authors or validators.
    expect((await effectiveRules(view, COMM, NOW)).drawRefusalHours).toBe(72);
    expect((await effectiveRules(view, COMM, NOW - 4 * DAY)).drawRefusalHours).toBe(72);
  });

  it('(a) a poll stamped before the seal is held validates on replicas both without and with the seal', async () => {
    const T = NOW;
    const closeTs = T - H; // sealed inside the grace window (T-24h, T]
    const parts = await adoptionParts();
    const close = await sign(B, {
      type: 'decision-close', id: `${DPOLL}|close|${B.accountId}`, pollId: DPOLL,
      ballotCids: [parts.ballot.cid],
    }, closeTs);
    const viewX = await adoptionView(parts);
    const oldRules = JSON.parse(JSON.stringify(await effectiveRules(viewX, COMM, T)));
    expect(oldRules.drawRefusalHours).toBe(72);
    const poll = await stampedPoll(oldRules, T);
    // Replica X never held the seal: snapshot matches the unsealed rules.
    expect(await validateRecord(poll, viewX)).toEqual({ ok: true });
    // Replica Y holds the seal: rules@T moved, but the lagged rules
    // (seals newer than T-24h excluded) still match — the grace covers
    // an author whose seal was in transit.
    const viewY = await adoptionView(parts);
    viewY.add(close);
    expect((await effectiveRules(viewY, COMM, T)).drawRefusalHours).toBe(24);
    expect(await validateRecord(poll, viewY)).toEqual({ ok: true });
  });

  it('(b) a poll stamped with the new rules is retryable before the seal and accepted after', async () => {
    const T = NOW;
    const parts = await adoptionParts();
    const close = await sign(B, {
      type: 'decision-close', id: `${DPOLL}|close|${B.accountId}`, pollId: DPOLL,
      ballotCids: [parts.ballot.cid],
    }, T - H);
    const viewY = await adoptionView(parts);
    viewY.add(close);
    const newRules = JSON.parse(JSON.stringify(await effectiveRules(viewY, COMM, T)));
    expect(newRules.drawRefusalHours).toBe(24);
    const poll = await stampedPoll(newRules, T);
    // Replica X, no seal yet: 24 matches neither the sealed rules nor
    // the lagged rules — retryable rules-mismatch, never terminal.
    const viewX = await adoptionView(parts);
    const early = await validateRecord(poll, viewX);
    expect(early.ok).toBe(false);
    expect((early as { reason?: string }).reason).toBe('rules-mismatch');
    expect((early as { retry?: boolean }).retry).toBe(true);
    // The seal arrives: now 24 is the sealed derivation.
    viewX.add(close);
    expect(await validateRecord(poll, viewX)).toEqual({ ok: true });
  });

  it('(c) a poll stamped with the old rules more than 24h after the seal is rejected on every replica', async () => {
    const T = NOW;
    const parts = await adoptionParts();
    const close = await sign(B, {
      type: 'decision-close', id: `${DPOLL}|close|${B.accountId}`, pollId: DPOLL,
      ballotCids: [parts.ballot.cid],
    }, T - RULE_ADOPTION_GRACE_MS - H); // sealed >24h before T
    const viewY = await adoptionView(parts);
    viewY.add(close);
    const viewNoSeal = await adoptionView(parts);
    const oldRules = JSON.parse(JSON.stringify(await effectiveRules(viewNoSeal, COMM, T)));
    expect(oldRules.drawRefusalHours).toBe(72);
    const poll = await stampedPoll(oldRules, T);
    const v1 = await validateRecord(poll, viewY);
    expect(v1.ok).toBe(false);
    expect((v1 as { reason?: string }).reason).toBe('rules-mismatch');
    const viewZ = await adoptionView(parts);
    viewZ.add(close);
    const v2 = await validateRecord(poll, viewZ);
    expect(v2.ok).toBe(false);
    expect((v2 as { reason?: string }).reason).toBe('rules-mismatch');
  });

  it('refuses a new anonymous rule-change decision poll that omits finality', async () => {
    // 0.1.6 closes the carve-out: without `finality: 'sealed'` the poll
    // would fall back to the convergence-dependent legacy tally path —
    // every writer stamps it, and ingest enforces it.
    const view = await adoptionView(await adoptionParts());
    const legacy = await sign(A, {
      type: 'poll', id: 'd-legacy', title: 'Adopt?', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o0', text: 'For' }, { id: 'o1', text: 'Against' }],
      status: 'PUBLISHED', communityId: COMM, proposalId: PROP,
      ownerId: A.accountId, anonymous: true, // no finality
      eligibleVoterIds: [A.accountId, B.accountId].sort(),
      startDate: new Date(NOW - 10 * DAY).toISOString(),
      endDate: new Date(NOW - 9 * DAY).toISOString(),
      ruleSnapshot: await effectiveRules(view, COMM, NOW - 10 * DAY),
    }, NOW - 10 * DAY);
    const v = await validateRecord(legacy, view);
    expect(v.ok).toBe(false);
    expect((v as { reason?: string }).reason).toBe('finality-required');
    // A non-anonymous decision poll on the same proposal is unaffected.
    const attributed = await sign(A, {
      type: 'poll', id: 'd-attr', title: 'Adopt?', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o0', text: 'For' }, { id: 'o1', text: 'Against' }],
      status: 'PUBLISHED', communityId: COMM, proposalId: PROP,
      ownerId: A.accountId, anonymous: false,
      eligibleVoterIds: [A.accountId, B.accountId].sort(),
      startDate: new Date(NOW - 10 * DAY).toISOString(),
      endDate: new Date(NOW - 9 * DAY).toISOString(),
      ruleSnapshot: await effectiveRules(view, COMM, NOW - 10 * DAY),
    }, NOW - 10 * DAY);
    const v2 = await validateRecord(attributed, view);
    expect((v2 as { reason?: string }).reason).not.toBe('finality-required');
  });

  it('applies the adoption when a decision-close ends a poll before its raw endDate', async () => {
    // closeWhenAllResponded early close: the counted set is final via the
    // close even though raw endDate is days out — overrides must follow.
    const base = async () => {
      const view = new MemView();
      view.add(A.genesis, B.genesis);
      view.add(await sign(A, {
        type: 'community', id: 'c2', name: 'c2', visibility: 'private',
        ownerId: A.accountId, rules: { decisionMethod: 'vote' },
      }, NOW - 40 * DAY));
      for (const m of [A, B]) {
        view.add(await sign(m, {
          type: 'membership', id: `c2|${m.accountId}`, communityId: 'c2',
          accountId: m.accountId, status: 'joined',
        }, NOW - 40 * DAY));
      }
      view.add(await sign(A, {
        type: 'proposal', id: 'rp2', title: 'shorter fuse', status: 'published',
        communityId: 'c2', ownerId: A.accountId,
        ruleChange: { drawRefusalHours: 24 },
      }, NOW - 11 * DAY));
      view.add(await sign(A, {
        type: 'poll', id: 'd2', title: 'Adopt?', pollType: 'SINGLE_CHOICE',
        options: [{ id: 'o0', text: 'For' }, { id: 'o1', text: 'Against' }],
        status: 'PUBLISHED', communityId: 'c2', proposalId: 'rp2',
        ownerId: A.accountId, anonymous: true, finality: 'sealed',
        eligibleVoterIds: [A.accountId, B.accountId].sort(),
        startDate: new Date(NOW - 2 * DAY).toISOString(),
        endDate: new Date(NOW + 5 * DAY).toISOString(), // still "open" by date
        ruleSnapshot: await effectiveRules(view, 'c2', NOW - 2 * DAY),
      }, NOW - 2 * DAY));
      const seal = sealChoice({
        voteKind: 'poll', voteId: 'd2', ballotKey: '0xk2',
        choice: { selections: ['o0'] },
        holders: [{ accountId: A.accountId, devicePubKeys: [] }], t: 1,
      });
      const ballot = await sign(A, {
        type: 'anon-ballot', id: `poll:d2|0xk2`,
        voteKind: 'poll', voteId: 'd2', ballotKey: '0xk2', ...seal.fields,
      }, NOW - DAY);
      const reveal = await sign(A, {
        type: 'anon-reveal', id: `poll:d2|reveal|${A.accountId}`,
        voteKind: 'poll', voteId: 'd2', ballotCid: ballot.cid, key: seal.key,
      }, NOW - DAY + H);
      view.add(ballot, reveal);
      return { view, ballot };
    };
    // No close: still nominally open — nothing adopted yet.
    const open = await base();
    expect((await effectiveRules(open.view, 'c2', NOW)).drawRefusalHours).toBe(72);
    // Both members' ballots are in the close; adoption applies NOW.
    const { view, ballot } = await base();
    view.add(await sign(B, {
      type: 'decision-close', id: `d2|close|${B.accountId}`, pollId: 'd2',
      ballotCids: [ballot.cid],
    }, NOW - H));
    expect((await effectiveRules(view, 'c2', NOW)).drawRefusalHours).toBe(24);
  });
});
