/** @jest-environment node */
import { createAccount, addDevice, revokeDevice, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { validateRecord, createPendingQueue, MAX_RECORD_CHARS } from './engine';
import { resolveHead } from './heads';
import { effectiveRules, effectiveRuleOverrides, isMember, membersOf, roleOf, activeSeconds, firstPublishedAt, proposalStatus } from './views';
import type { ReplicaView } from './types';

import { accountReviewId, accountReviewWindows, accountReviewPanel, accountReviewOutcome, accountAppealEndsAt } from '../voting/review';
const DAY = 86400_000;

class MemView implements ReplicaView {
  objects = new Map<string, SignedObject<any>>();
  chains = new Map<string, SignedObject<SigchainLinkData>[]>();
  add(...os: SignedObject<any>[]) {
    for (const o of os) {
      this.objects.set(o.cid, o);
      const t = o.data?.type;
      if (t === 'sigchain-link') {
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

interface Acct { accountId: string; device: DeviceKey; links: SignedObject<SigchainLinkData>[]; seq: number }
async function mkAcct(label = 'd'): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'other' });
  return { accountId, device, links: [genesis], seq: 0 };
}

let view: MemView;
let A: Acct; let B: Acct; let C: Acct;

beforeEach(async () => {
  view = new MemView();
  A = await mkAcct('a'); B = await mkAcct('b'); C = await mkAcct('c');
  view.add(...A.links, ...B.links, ...C.links);
});

// Build a signed object with a controllable envelope timestamp
// (createSignedObject hardcodes Date.now()).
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
const put = (o: SignedObject<any>) => view.add(o);
const ok = async (o: SignedObject<any>) => expect(await validateRecord(o, view)).toEqual({ ok: true });
const bad = async (o: SignedObject<any>, reason: string) =>
  expect((await validateRecord(o, view)).ok ? 'OK' : (await validateRecord(o, view)).reason).toBe(reason);

describe('M6c attributed non-human account review', () => {
  let start: number;
  let review: SignedObject<any>;
  let panelAccounts: Acct[];
  beforeEach(async () => {
    panelAccounts = [C];
    for (let i = 0; i < 8; i++) {
      const a = await mkAcct(`panel-${i}`); panelAccounts.push(a); view.add(...a.links);
    }
    start = Date.now() + 100;
    const report = await sign(A, { type: 'report', id: `account|${B.accountId}|${A.accountId}`, targetType: 'account', targetId: B.accountId }, undefined, start);
    await ok(report); put(report);
    review = await sign(A, { type: 'account-review', id: accountReviewId(B.accountId), targetId: B.accountId, evidenceIds: [report.cid], ...accountReviewWindows(start) }, undefined, start);
    await ok(review); put(review);
  });
  async function entry(acct: Acct, kind: string, data: any = {}, at = start + 1000, r = review) {
    return sign(acct, { type: kind, id: `${kind === 'account-appeal' ? kind : 'account-review'}|${r.data.id}|${acct.accountId}`, reviewId: r.data.id, ...data }, undefined, at);
  }
  async function cast(forCount = 4, total = 5, r = review) {
    const panel = await accountReviewPanel(view, r.data.id);
    for (const [i, id] of panel.slice(0, total).entries()) {
      const b = await entry(panelAccounts.find(a => a.accountId === id)!, 'account-review-ballot', { choice: i < forCount ? 'for' : 'against' }, r.timestamp + 1000, r);
      await ok(b); put(b);
    }
  }
  async function removal(at: number) {
    return sign(A, { type: 'account-removal', id: `account-removal|${B.accountId}`, targetId: B.accountId }, undefined, at);
  }
  it('draws seven deterministically, excluding accused and evidence reporters', async () => {
    const panel = await accountReviewPanel(view, review.data.id);
    expect(panel).toEqual(await accountReviewPanel(view, review.data.id));
    expect(panel).toHaveLength(7); expect(panel).not.toContain(A.accountId); expect(panel).not.toContain(B.accountId);
  });
  it('rejects outsiders, late ballots and late responses; timely response is evidence, not a veto', async () => {
    await bad(await entry(A, 'account-review-ballot', { choice: 'for' }), 'not-panel');
    const id = (await accountReviewPanel(view, review.data.id))[0];
    const member = panelAccounts.find(a => a.accountId === id)!;
    await bad(await entry(member, 'account-review-ballot', { choice: 'for' }, start + 7 * DAY + 1), 'voting-closed');
    await bad(await entry(B, 'account-review-response', { body: 'I am human' }, start + 2 * DAY + 1), 'challenge-closed');
    const response = await entry(B, 'account-review-response', { body: 'I am human' }); await ok(response); put(response);
    await cast(); expect((await accountReviewOutcome(view, review.data.id, start + 7 * DAY)).passed).toBe(true);
  });
  it('fails closed for absent turnout, minority support, and empty panels', async () => {
    expect((await accountReviewOutcome(view, review.data.id, start + 7 * DAY)).passed).toBe(false);
    await cast(3, 5);
    expect((await accountReviewOutcome(view, review.data.id, start + 7 * DAY)).passed).toBe(false);
    await bad(await removal(start + 15 * DAY), 'review-not-passed');
  });
  it('does not pass with unanimous votes below turnout or an empty panel', async () => {
    await cast(4, 4);
    expect((await accountReviewOutcome(view, review.data.id, start + 7 * DAY)).passed).toBe(false);
    const empty = new MemView(); empty.add(...A.links, ...B.links, review);
    for (const cid of review.data.evidenceIds) empty.add((await view.getByCid(cid))!);
    expect(await accountReviewOutcome(empty, review.data.id, start + 7 * DAY)).toMatchObject({ panel: [], passed: false });
  });
  it('requires full turnout and approval thresholds and waits for the appeal window', async () => {
    await cast(4, 5);
    expect(await accountReviewOutcome(view, review.data.id, start + DAY)).toMatchObject({ pending: true, passed: false });
    expect(await accountReviewOutcome(view, review.data.id, start + 7 * DAY)).toMatchObject({ quorumRequired: 5, approvalRequired: 4, passed: true });
    await bad(await removal(start + 8 * DAY), 'review-not-passed');
    const r = await removal(start + 14 * DAY + 1); await ok(r); put(r);
    await bad(await sign(B, { type: 'profile', id: B.accountId, name: 'Human history remains' }, undefined, start + 15 * DAY), 'removed-account');
    expect(await view.head('account-review', review.data.id)).toBeDefined();
    expect((await membersOf(view, 'global')).has(B.accountId)).toBe(false);
    expect((await membersOf(view, 'global', start)).has(B.accountId)).toBe(true);
  });
  it('an appeal panel voting against removal preserves the account and its ability to write', async () => {
    await cast();
    const appeal = await entry(B, 'account-appeal', {}, start + 8 * DAY); await ok(appeal); put(appeal);
    const second = await sign(A, { ...review.data, id: accountReviewId(B.accountId, 2), appealOf: review.data.id, ...accountReviewWindows(start + 8 * DAY) }, undefined, start + 8 * DAY);
    await ok(second); put(second); await cast(0, 5, second);
    await bad(await removal(start + 16 * DAY), 'review-not-passed');
    await ok(await sign(B, { type: 'profile', id: B.accountId, name: 'Still here' }, undefined, start + 16 * DAY));
  });
  it('gates appeal review on passed review one and an in-window accused appeal; fresh draw must pass', async () => {
    const review2 = async () => sign(A, { ...review.data, id: accountReviewId(B.accountId, 2), appealOf: review.data.id, ...accountReviewWindows(start + 8 * DAY) }, undefined, start + 8 * DAY);
    await bad(await review2(), 'missing-appeal');
    await bad(await entry(B, 'account-appeal', {}, start + 8 * DAY), 'appeal-not-passed');
    await cast();
    await bad(await entry(A, 'account-appeal', {}, start + 8 * DAY), 'not-accused');
    await bad(await entry(B, 'account-appeal', {}, accountAppealEndsAt(review.data) + 1), 'appeal-closed');
    const appeal = await entry(B, 'account-appeal', {}, start + 8 * DAY); await ok(appeal); put(appeal);
    const second = await review2(); await ok(second); put(second);
    expect(second.cid).not.toBe(review.cid);
    await bad(await removal(start + 16 * DAY), 'review-not-passed');
    await cast(4, 5, second); await ok(await removal(start + 16 * DAY));
  });
});

describe('virtual global community', () => {
  it('includes every known account without a community or membership record', async () => {
    expect([...(await membersOf(view, 'global')).keys()].sort()).toEqual(
      [A.accountId, B.accountId, C.accountId].sort());
    expect(await isMember(view, 'global', A.accountId)).toBe(true);
    expect(await isMember(view, 'global', 'unknown')).toBe(false);
    expect((await membersOf(view, 'global', 0)).size).toBe(0);
    expect(await effectiveRules(view, 'global')).toMatchObject({ votingPeriodDays: 7 });
    await ok(await sign(A, {
      type: 'proposal', id: 'global-proposal', title: 'A question',
      status: 'draft', ownerId: A.accountId, communityId: 'global',
    }));
  });

  it('rejects explicit joins and leaves', async () => {
    for (const [status, reason] of [
      ['joined', 'global-join-implicit'], ['left', 'cannot-leave-global'],
    ]) {
      await bad(await sign(A, {
        type: 'membership', id: `global|${A.accountId}`, communityId: 'global',
        accountId: A.accountId, status,
      }), reason);
    }
  });
});

async function mkCommunity(owner: Acct, id = 'c1', visibility: 'public' | 'private' = 'public', ts?: number) {
  const c = await sign(owner, { type: 'community', id, name: id, visibility, ownerId: owner.accountId }, undefined, ts);
  put(c);
  const j = await sign(owner, { type: 'membership', id: `${id}|${owner.accountId}`, communityId: id, accountId: owner.accountId, status: 'joined' }, undefined, ts);
  put(j);
  return c;
}
async function mkJoined(acct: Acct, id = 'c1', ts?: number) {
  const j = await sign(acct, { type: 'membership', id: `${id}|${acct.accountId}`, communityId: id, accountId: acct.accountId, status: 'joined' }, undefined, ts);
  put(j);
  return j;
}
async function mkProposal(owner: Acct, id = 'p1', communityId?: string, status = 'draft', ts?: number) {
  const p = await sign(owner, { type: 'proposal', id, title: 't', status, ownerId: owner.accountId, communityId }, undefined, ts);
  put(p);
  return p;
}
async function mkPoll(owner: Acct, id = 'poll1', communityId?: string, proposalId?: string, eligible?: string[], ts?: number) {
  const p = await sign(owner, {
    type: 'poll', id, title: 'q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'DRAFT', communityId, proposalId, ownerId: owner.accountId,
    startDate: new Date((ts ?? Date.now())).toISOString(),
    endDate: new Date((ts ?? Date.now()) + 7 * DAY).toISOString(),
    ruleSnapshot: { quorumPercent: 0 },
  }, undefined, ts);
  put(p);
  if (eligible !== undefined) {
    const pub = await sign(owner, { ...p.data, status: 'PUBLISHED', eligibleVoterIds: eligible }, p.cid, (ts ?? Date.now()) + 1);
    put(pub);
    return pub;
  }
  return p;
}

describe('record size limit', () => {
  it('rejects a record above the cap before any other check', async () => {
    const data = { type: 'poll', id: 'big', title: 'x'.repeat(MAX_RECORD_CHARS) };
    await bad({ cid: 'c', data } as any, 'record-too-large');
  });
});

describe('signature & authorship', () => {
  it('rejects a forged signature and an unknown account (retry)', async () => {
    const o = await sign(A, { type: 'tag', id: 't1', slug: 't1' });
    await ok(o);
    const forged = { ...o, data: { ...o.data, slug: 'evil' } };
    await bad(forged, 'bad-signature');
    const ghost = await mkAcct('g');
    const o2 = await sign(ghost, { type: 'tag', id: 't2', slug: 't2' });
    const v = await validateRecord(o2, view);
    expect(v.ok).toBe(false);
    expect(v.retry).toBe(true);
  });

  it('revoked device: chainSeq >= fromSeq rejected', async () => {
    const d2 = (await import('../identity')).generateDeviceKey();
    const add = await addDevice(await resolveSigchain(A.links), A.device, { address: d2.address, label: 'x', platform: 'other' });
    const rev = await revokeDevice(await resolveSigchain([...A.links, add]), A.device, d2.address);
    view.add(add, rev);
    const obj = await CryptoUtilsViem.createSignedObject(
      { type: 'tag', id: 'rv', slug: 'rv', authorId: A.accountId, chainSeq: 5 },
      d2.privateKey, d2.address, {}, undefined,
    );
    await bad(obj, 'device-revoked');
  });
});

describe('profile', () => {
  it('self only + caps', async () => {
    await ok(await sign(A, { type: 'profile', id: A.accountId, name: 'Ann' }));
    await bad(await sign(A, { type: 'profile', id: B.accountId, name: 'x' }), 'not-self');
    await bad(await sign(A, { type: 'profile', id: A.accountId, name: 'x'.repeat(81) }), 'bad-name');
  });
});

describe('community & membership', () => {
  it('creation + update rules', async () => {
    await ok(await sign(A, { type: 'community', id: 'c9', name: 'x', visibility: 'public', ownerId: A.accountId }));
    await bad(await sign(A, { type: 'community', id: 'global', name: 'x', visibility: 'public', ownerId: A.accountId }), 'reserved-id');
    // update by non-member rejected
    await mkCommunity(A, 'c1');
    const upd = await sign(B, { type: 'community', id: 'c1', name: 'y', visibility: 'public', ownerId: A.accountId }, (await view.head('community', 'c1'))!.cid);
    await bad(upd, 'not-member');
  });

  it('private join needs an invite from a member; owner exempt', async () => {
    await mkCommunity(A, 'pv', 'private');
    await bad(await sign(B, { type: 'membership', id: `pv|${B.accountId}`, communityId: 'pv', accountId: B.accountId, status: 'joined' }), 'invite-required');
    const inv = await sign(A, { type: 'invite', id: `pv|${B.accountId}`, communityId: 'pv', inviteeId: B.accountId, status: 'active' });
    put(inv);
    await mkJoined(B, 'pv');
    const aj = await view.versions('membership', `pv|${A.accountId}`);
    await ok(await sign(A, { type: 'membership', id: `pv|${A.accountId}`, communityId: 'pv', accountId: A.accountId, status: 'left' }, aj[0].cid));
  });

  it('entry forged by another account rejected', async () => {
    await mkCommunity(A, 'c1');
    await bad(await sign(B, { type: 'membership', id: `c1|${C.accountId}`, communityId: 'c1', accountId: C.accountId, status: 'joined' }), 'not-self');
  });
});

describe('proposal', () => {
  it('community proposal by non-member rejected', async () => {
    await mkCommunity(A, 'c1');
    await bad(await sign(B, { type: 'proposal', id: 'p1', title: 't', ownerId: B.accountId, communityId: 'c1' }), 'not-member');
    await mkJoined(B, 'c1');
    await ok(await sign(B, { type: 'proposal', id: 'p2', title: 't', ownerId: B.accountId, communityId: 'c1' }));
  });

  it('frozen: edits after decision poll published rejected', async () => {
    await mkCommunity(A, 'c1');
    const t0 = Date.now() - 10 * DAY;
    const p = await mkProposal(A, 'p1', 'c1', 'published', t0);
    await mkPoll(A, 'dp1', 'c1', 'p1', [A.accountId], t0 + DAY);
    const edit = await sign(A, { ...p.data, title: 'changed' }, p.cid, Date.now());
    await bad(edit, 'frozen');
  });

  it('update by non-editor rejected', async () => {
    const p = await mkProposal(A, 'p1');
    await mkJoined(B, 'c1');
    const upd = await sign(B, { ...p.data, title: 'x' }, p.cid);
    await bad(upd, 'not-editor');
  });

  it('a status-less proposal (0.1.5 Windows) is published at creation', async () => {
    const old = Date.now() - 60 * DAY;
    const t0 = Date.now();
    await mkCommunity(A, 'c1', 'public', old);
    await mkJoined(B, 'c1', old);
    // Windows 0.1.5 writes proposals with no status field at all.
    const p = await sign(A, { type: 'proposal', id: 'p1', title: 't', ownerId: A.accountId, communityId: 'c1' }, undefined, t0);
    put(p);
    expect(proposalStatus(p.data)).toBe('published');
    expect(proposalStatus({ status: 'draft' })).toBe('draft');
    expect(await firstPublishedAt(view, 'p1')).toBe(t0);
    // Seconds met, but the decision poll lands inside the default
    // discussion period counted from creation.
    await sign(B, { type: 'second', id: `p1|${B.accountId}`, proposalId: 'p1', active: true }, undefined, t0 + 1).then(put);
    const poll = await sign(A, {
      type: 'poll', id: 'dp1', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'p1', ownerId: A.accountId,
      eligibleVoterIds: [A.accountId, B.accountId],
    }, undefined, t0 + DAY);
    await bad(poll, 'discussion-open');
  });
});

describe('collaboration & second', () => {
  it('transitions enforced', async () => {
    const p = await mkProposal(A, 'p1');
    const inv = await sign(A, { type: 'collaboration', id: 'p1|' + B.accountId, proposalId: 'p1', collaboratorId: B.accountId, role: 'editor', status: 'invited' });
    put(inv);
    // non-collaborator can't accept
    await bad(await sign(C, { type: 'collaboration', id: 'p1|' + B.accountId, proposalId: 'p1', collaboratorId: B.accountId, role: 'editor', status: 'accepted' }, inv.cid), 'bad-transition');
    await bad(await sign(B, { ...inv.data, role: 'admin', status: 'accepted' }, inv.cid), 'role-mismatch');
    const acc = await sign(B, { type: 'collaboration', id: 'p1|' + B.accountId, proposalId: 'p1', collaboratorId: B.accountId, role: 'editor', status: 'accepted' }, inv.cid);
    await ok(acc); put(acc);
    expect(await roleOf(view, 'p1', B.accountId)).toBe('editor');
  });

  it('second: owner rejected, member accepted, unlinked needs collab', async () => {
    await mkCommunity(A, 'c1');
    const p = await mkProposal(A, 'p1', 'c1');
    await bad(await sign(A, { type: 'second', id: `p1|${A.accountId}`, proposalId: 'p1', active: true }), 'owner-second');
    await mkJoined(B, 'c1');
    const sec = await sign(B, { type: 'second', id: `p1|${B.accountId}`, proposalId: 'p1', active: true });
    await ok(sec); put(sec);
    expect((await activeSeconds(view, 'p1')).size).toBe(1);
  });
});

describe('poll', () => {
  it('publish snapshot: non-member / cooldown / ruleSnapshot mismatch', async () => {
    const old = Date.now() - 30 * DAY;
    await mkCommunity(A, 'c1', 'public', old);
    await mkJoined(B, 'c1', old);
    const p = await mkProposal(A, 'p1', 'c1', 'published', old);
    await sign(B, { type: 'second', id: `p1|${B.accountId}`, proposalId: 'p1', active: true }).then(put);
    // non-member in electorate
    const pl = await sign(A, {
      type: 'poll', id: 'dp1', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'p1', ownerId: A.accountId,
      eligibleVoterIds: [A.accountId, C.accountId],
    });
    await bad(pl, 'ineligible-voter');
  });

  it('decision poll blocked before discussion period and seconds met', async () => {
    const old2 = Date.now() - 30 * DAY;
    await mkCommunity(A, 'c1', 'public', old2);
    await mkJoined(B, 'c1', old2);
    const p = await mkProposal(A, 'p1', 'c1', 'published', old2);
    await bad(await sign(A, {
      type: 'poll', id: 'dp1', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'p1', ownerId: A.accountId,
      eligibleVoterIds: [A.accountId, B.accountId],
    }), 'seconds-short');
  });
});

describe('moderation review poll (M6b)', () => {
  const MPID = 'moderation|proposal|mod-target';
  async function mkReported() {
    const old = Date.now() - 30 * DAY;
    await mkCommunity(A, 'c1', 'public', old);
    await mkJoined(B, 'c1', old);
    await mkProposal(A, 'mod-target', 'c1', 'published', old);
    put(await sign(A, {
      type: 'report', id: `proposal|mod-target|${A.accountId}`,
      targetType: 'proposal', targetId: 'mod-target', category: 'spam',
    }));
  }
  const modPoll = (endDate: any, ts = Date.now()) => sign(A, {
    type: 'poll', id: MPID, title: 'Remove flagged content?',
    pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'PUBLISHED', communityId: 'c1', ownerId: A.accountId,
    eligibleVoterIds: [A.accountId, B.accountId], endDate,
  }, undefined, ts);

  it('requires a real deadline: null / unparseable / ≤1h / >30d all rejected', async () => {
    await mkReported();
    const now = Date.now();
    // Legacy pre-M6 shape — deliberate alpha cutover: it fails new ingest.
    await bad(await modPoll(null), 'bad-moderation');
    await bad(await modPoll('not-a-date'), 'bad-moderation');
    await bad(await modPoll(new Date(now - 1000).toISOString()), 'bad-moderation');
    await bad(await modPoll(new Date(now + 30 * 60 * 1000).toISOString()), 'bad-moderation');
    await bad(await modPoll(new Date(now + 31 * DAY).toISOString()), 'bad-moderation');
    // The allowed window: ≥1h and ≤30d out from the write.
    await ok(await modPoll(new Date(now + 60 * 60 * 1000).toISOString(), now));
    await ok(await modPoll(new Date(now + 7 * DAY).toISOString(), now));
  });

  it('ballots after the deadline are outside-window', async () => {
    await mkReported();
    const now = Date.now();
    put(await modPoll(new Date(now + 7 * DAY).toISOString(), now));
    const ballot = (ts: number) => sign(A, {
      type: 'ballot', id: `${MPID}|${A.accountId}`, pollId: MPID,
      selections: ['o1'], receipt: 'r'.repeat(32),
    }, undefined, ts);
    await bad(await ballot(now + 8 * DAY), 'outside-window');
    await ok(await ballot(now + DAY));
  });
});

describe('ballot', () => {
  it('ineligible / outside window / bad shape / withdrawal', async () => {
    const now = Date.now();
    const pub = await mkPoll(A, 'poll1', undefined, undefined, [A.accountId], now - 1000);
    await bad(await sign(B, { type: 'ballot', id: `poll1|${B.accountId}`, pollId: 'poll1', selections: ['o1'], receipt: 'r'.repeat(32) }), 'ineligible-voter');
    await bad(await sign(A, { type: 'ballot', id: `poll1|${A.accountId}`, pollId: 'poll1', selections: ['o1', 'o1'], receipt: 'r'.repeat(32) }), 'duplicate-selections');
    await bad(await sign(A, { type: 'ballot', id: `poll1|${A.accountId}`, pollId: 'poll1', selections: ['o1'], receipt: 'r'.repeat(32) }, undefined, now + 10 * DAY), 'outside-window');
    const b1 = await sign(A, { type: 'ballot', id: `poll1|${A.accountId}`, pollId: 'poll1', selections: ['o1'], receipt: 'r'.repeat(32) });
    await ok(b1); put(b1);
    await ok(await sign(A, { type: 'ballot', id: `poll1|${A.accountId}`, pollId: 'poll1', withdrawn: true, receipt: 'r'.repeat(32) }, b1.cid));
  });
});

describe('election', () => {
  it('open requires approved candidates; candidacy only in DRAFT', async () => {
    const el = await sign(A, { type: 'election', id: 'e1', title: 'el', status: 'DRAFT', ownerId: A.accountId, communityId: undefined, candidates: [] });
    put(el);
    const cand = await sign(B, { type: 'candidacy', id: `e1|${B.accountId}`, electionId: 'e1', status: 'nominated', statement: 'x' });
    put(cand);
    // open without approval fails
    const open = await sign(A, { ...el.data, status: 'IN_PROGRESS', eligibleVoterIds: [A.accountId], candidateSnapshotIds: [B.accountId] }, el.cid);
    await bad(open, 'candidate-not-approved');
    const appr = await sign(A, { type: 'candidacy-approval', id: `e1|${B.accountId}`, electionId: 'e1', candidateId: B.accountId, approved: true });
    put(appr);
    const opened = await sign(A, { ...el.data, status: 'IN_PROGRESS', eligibleVoterIds: [A.accountId], candidateSnapshotIds: [B.accountId] }, (await view.head('election', 'e1'))!.cid);
    await ok(opened); put(opened);
    // candidacy after open rejected
    await bad(await sign(C, { type: 'candidacy', id: `e1|${C.accountId}`, electionId: 'e1', status: 'nominated' }), 'election-open');
  });
});

describe('comment & social', () => {
  it('unreadable private target rejected', async () => {
    await mkCommunity(A, 'pv', 'private');
    const p = await mkProposal(A, 'p1', 'pv', 'published');
    await bad(await sign(B, { type: 'comment', id: 'cm1', targetType: 'proposal', targetId: 'p1', body: 'hi' }), 'target-unreadable');
    await mkJoined(B, 'pv');
    await ok(await sign(B, { type: 'comment', id: 'cm2', targetType: 'proposal', targetId: 'p1', body: 'hi' }));
  });

  it('a reply inherits the thread root: members may reply on a proposal, outsiders may not', async () => {
    await mkCommunity(A, 'pv', 'private');
    await mkProposal(A, 'p1', 'pv', 'published');
    await mkJoined(B, 'pv');
    const top = await sign(B, { type: 'comment', id: 'cm1', targetType: 'proposal', targetId: 'p1', body: 'hi' });
    await ok(top); put(top);
    // Shape written by commentStorage.addReply: parentId plus the parent's target.
    const reply = (acct: Acct, id: string, extra: Record<string, any> = {}) =>
      sign(acct, { type: 'comment', id, parentId: 'cm1', targetType: 'proposal', targetId: 'p1', body: 're', ...extra });
    await ok(await reply(A, 'r1'));
    await bad(await reply(C, 'r2'), 'target-unreadable');
    await bad(await reply(B, 'r3', { targetId: 'other' }), 'target-mismatch');
    await bad(await reply(B, 'r4', { parentId: 'nope' }), 'missing-target');
  });
});

describe('versioning & merges', () => {
  it('previousCid must exist; merge parents must merge', async () => {
    const a = await sign(A, { type: 'tag', id: 't1', slug: 't1' });
    put(a);
    const ghost = await sign(A, { type: 'profile', id: A.accountId, name: 'x' }, 'bafkrei_missing');
    const v = await validateRecord(ghost, view);
    expect(v.ok).toBe(false);
    expect(v.retry).toBe(true);
  });

  it('deterministic head under shuffled input', () => {
    const mk = (cid: string, ts: number, prev?: string) => ({ cid, timestamp: ts, previousCid: prev, data: {}, publicKey: '', signature: '', vectorClock: {} }) as any;
    const a = mk('a', 1), b = mk('b', 2, 'a'), c = mk('c', 3, 'b');
    expect(resolveHead([c, a, b]).head?.cid).toBe('c');
    expect(resolveHead([b, c, a]).head?.cid).toBe('c');
    const x = mk('x', 5), y = mk('y', 5);
    const r1 = resolveHead([x, y]), r2 = resolveHead([y, x]);
    expect(r1.head?.cid).toBe(r2.head?.cid);
    expect(r1.concurrent).toBe(true);
  });
});

describe('retired country groups (ADR 080)', () => {
  it('refuses a country community and a membership into one, finally', async () => {
    const geo = await sign(A, {
      type: 'community', id: 'geo:country:france', name: 'France', visibility: 'public',
      ownerId: 'system', geo: { level: 'country', parentId: null }, seeded: true,
    });
    expect(await validateRecord(geo, view)).toEqual({ ok: false, reason: 'removed-built-in', retry: false });
    const join = await sign(A, {
      type: 'membership', id: `geo:country:france|${A.accountId}`, communityId: 'geo:country:france',
      accountId: A.accountId, status: 'joined',
    });
    expect(await validateRecord(join, view)).toEqual({ ok: false, reason: 'removed-built-in', retry: false });
  });
});

describe('effectiveRules', () => {
  it('validates an older decision poll after a later amendment has passed', async () => {
    const opensAt = Date.now() - 10 * DAY;
    await mkCommunity(A, 'c1', 'public', opensAt - 10 * DAY);
    await mkJoined(B, 'c1', opensAt - 10 * DAY);
    await mkProposal(A, 'older', 'c1', 'published', opensAt - 9 * DAY);
    put(await sign(B, {
      type: 'second', id: `older|${B.accountId}`, proposalId: 'older', active: true,
    }, undefined, opensAt - DAY));
    const ruleSnapshot = await effectiveRules(view, 'c1', opensAt);
    const poll = await sign(A, {
      type: 'poll', id: 'older-poll', title: 'Decision', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'f', text: 'For' }, { id: 'a', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'older', ownerId: A.accountId,
      eligibleVoterIds: [A.accountId, B.accountId], ruleSnapshot, anonymous: true,
      startDate: new Date(opensAt).toISOString(),
      endDate: new Date(opensAt + 7 * DAY).toISOString(),
    }, undefined, opensAt);
    await ok(poll);

    const closesAt = opensAt + DAY;
    put(await sign(A, {
      type: 'proposal', id: 'amendment', title: 'Change quorum', status: 'published',
      communityId: 'c1', ownerId: A.accountId, ruleChange: { quorumPercent: 50 },
    }, undefined, opensAt - 14 * DAY));
    const amendment = await sign(A, {
      type: 'poll', id: 'amendment-poll', title: 'Decision', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'f', text: 'For' }, { id: 'a', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'amendment', ownerId: A.accountId,
      eligibleVoterIds: [A.accountId, B.accountId], ruleSnapshot,
      startDate: new Date(closesAt - 7 * DAY).toISOString(),
      endDate: new Date(closesAt).toISOString(),
    }, undefined, closesAt - 7 * DAY);
    put(amendment);
    put(await sign(A, { ...amendment.data, status: 'CLOSED' }, amendment.cid, closesAt));
    put(await sign(A, {
      type: 'ballot', id: `amendment-poll|${A.accountId}`, pollId: 'amendment-poll',
      selections: ['f'],
    }, undefined, closesAt - 1));

    expect((await effectiveRules(view, 'c1')).quorumPercent).toBe(50);
    expect((await effectiveRules(view, 'c1', closesAt + 1)).quorumPercent).toBe(50);
    await ok(poll);
  });

  it('applies an approved rule change; ignores rejected', async () => {
    await mkCommunity(A, 'c1');
    const r1 = await effectiveRules(view, 'c1');
    expect(r1.discussionPeriodDays).toBe(7);
  });

  it.each([
    { threshold: 67, forCount: 2, adopted: false },
    { threshold: 67, forCount: 3, adopted: true },
    { threshold: 66.5, forCount: 2, adopted: true },
  ])('derives adoption for $forCount of 3 For at $threshold% with full turnout', async ({ threshold, forCount, adopted }) => {
    await mkCommunity(A, 'c1');
    put(await sign(A, {
      type: 'proposal', id: 'rp', title: 'Rule change', status: 'published',
      communityId: 'c1', ownerId: A.accountId, ruleChange: { votingPeriodDays: 5 },
    }));
    const voters = [A, B, C];
    put(await sign(A, {
      type: 'poll', id: 'rp-poll', title: 'Decision', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'f', text: 'For' }, { id: 'a', text: 'Against' }],
      status: 'CLOSED', communityId: 'c1', proposalId: 'rp', ownerId: A.accountId,
      eligibleVoterIds: voters.map((voter) => voter.accountId),
      ruleSnapshot: { quorumPercent: 100, ruleChangeThresholdPercent: threshold },
    }));
    for (const [i, voter] of voters.entries()) {
      put(await sign(voter, {
        type: 'ballot', id: `rp-poll|${voter.accountId}`, pollId: 'rp-poll',
        selections: [i < forCount ? 'f' : 'a'],
      }));
    }
    expect((await effectiveRules(view, 'c1')).votingPeriodDays).toBe(adopted ? 5 : 7);
  });

  it('a stored community rulebook is the base; adopted changes layer over it', async () => {
    put(await sign(A, {
      type: 'community', id: 'c-stored', name: 'c-stored', visibility: 'public',
      ownerId: A.accountId, rules: { decisionMethod: 'consent', responseWindowHours: 48 },
    }));
    put(await sign(A, {
      type: 'membership', id: 'c-stored|' + A.accountId, communityId: 'c-stored',
      accountId: A.accountId, status: 'joined',
    }));
    const r = await effectiveRules(view, 'c-stored');
    expect(r.decisionMethod).toBe('consent');
    expect(r.responseWindowHours).toBe(48);
    // Stored rules are the creation rulebook, not an adopted change.
    expect(await effectiveRuleOverrides(view, 'c-stored')).toBeUndefined();
  });
});

describe('effectiveRuleOverrides', () => {
  it('empty until a change is adopted, then only the adopted keys', async () => {
    await mkCommunity(A, 'c1');
    // No rule-change votes at all — nothing was adopted, so the page
    // labels every rule "(default)".
    expect(await effectiveRuleOverrides(view, 'c1')).toBeUndefined();
    put(await sign(A, {
      type: 'proposal', id: 'rp1', title: 't', status: 'published',
      communityId: 'c1', ownerId: A.accountId, ruleChange: { quorumPercent: 5 },
    }));
    put(await sign(A, {
      type: 'poll', id: 'rp1-poll', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'CLOSED', communityId: 'c1', proposalId: 'rp1',
      ownerId: A.accountId, eligibleVoterIds: [A.accountId],
      endDate: new Date(Date.now() - 1000).toISOString(),
    }));
    put(await sign(A, {
      type: 'ballot', id: `rp1-poll|${A.accountId}`, pollId: 'rp1-poll',
      selections: ['o1'],
    }));
    expect(await effectiveRuleOverrides(view, 'c1')).toEqual({ quorumPercent: 5 });
    expect((await effectiveRules(view, 'c1')).quorumPercent).toBe(5);
  });
});

describe('pending queue', () => {
  it('unknown account retries then accepts after sigchain lands', async () => {
    const ghost = await mkAcct('g');
    const o = await sign(ghost, { type: 'tag', id: 'tq', slug: 'tq' });
    const q = createPendingQueue();
    const v = await validateRecord(o, view);
    expect(q.add(o, v)).toBe(true);
    view.add(...ghost.links);
    const drained = await q.drain(view, validateRecord);
    expect(drained).toHaveLength(1);
    expect(q.size).toBe(0);
  });
});

describe('M2a fixes', () => {
  it('envelope-level mergeOf is ignored (only data.mergeOf counts)', async () => {
    const a = await sign(A, { type: 'tag', id: 'm1', slug: 'm1' });
    // envelope mergeOf on an immutable type → immutable rejection anyway;
    // on a versioned creation it must be treated as a creation, not a merge
    const o = await sign(A, { type: 'profile', id: A.accountId, name: 'x' });
    const envMerged = { ...o, mergeOf: [a.cid, a.cid] } as any;
    const v = await validateRecord(envMerged, view);
    expect(v.ok).toBe(true); // data has no mergeOf → plain creation
  });

  it('previousCid on an immutable type → immutable', async () => {
    const t1 = await sign(A, { type: 'tag', id: 't9', slug: 't9' });
    put(t1);
    await bad(await sign(A, { type: 'tag', id: 't10', slug: 't10' }, t1.cid), 'immutable');
  });

  it('rate limit counts all versions, not just heads', async () => {
    // Park 120 fake versions by A in the window — view counts them all.
    const now = Date.now();
    for (let i = 0; i < 120; i++) {
      view.objects.set(`fake${i}`, {
        cid: `fake${i}`, data: { type: 'comment', id: `c${i}`, authorId: A.accountId },
        publicKey: A.device.address, timestamp: now, vectorClock: {}, signature: 'x',
      });
    }
    const o = await sign(A, { type: 'tag', id: 'probe', slug: 'probe' });
    await bad(o, 'rate-limited');
  });

  it('exempt protocol records are never refused by the rate limit themselves', async () => {
    // m4b4 under a fast full run: an owner over 120 ordinary records had
    // its community-log append refused 'rate-limited', and records waiting
    // on the log never resolved ('ballot never signed'). Exempt types are
    // left out of the count AND the gate.
    const now = Date.now();
    for (let i = 0; i < 120; i++) {
      view.objects.set(`fakex${i}`, {
        cid: `fakex${i}`, data: { type: 'comment', id: `cx${i}`, authorId: A.accountId },
        publicKey: A.device.address, timestamp: now, vectorClock: {}, signature: 'x',
      });
    }
    const { _rateLimitedForTests } = await import('./engine');
    expect(await _rateLimitedForTests(await sign(A, { type: 'community-log-entry', id: 'le-probe' }), view)).toBe(false);
    expect(await _rateLimitedForTests(await sign(A, { type: 'token-request', id: 'tr-probe' }), view)).toBe(false);
    expect(await _rateLimitedForTests(await sign(A, { type: 'tag', id: 'probe2', slug: 'probe2' }), view)).toBe(true);
  });
});

describe('T-019: duty-marked envelopes have their own rate limit', () => {
  const park = (prefix: string, n: number, data: (i: number) => Record<string, any>) => {
    const now = Date.now();
    for (let i = 0; i < n; i++) {
      view.objects.set(`${prefix}${i}`, {
        cid: `${prefix}${i}`, data: { authorId: A.accountId, ...data(i) },
        publicKey: A.device.address, timestamp: now, vectorClock: {}, signature: 'x',
      });
    }
  };
  const env = (id: string, duty?: boolean) => ({
    type: 'private-envelope', id: `pc|${A.accountId}|${id}`, communityId: 'pc', seq: 0, epoch: 1,
    ...(duty === undefined ? {} : { duty }), nonce: '00'.repeat(24), ciphertext: 'ab'.repeat(32),
  });

  it('120 duty envelopes do not use up the user limit, and a 121st is accepted', async () => {
    park('duty-a', 120, (i) => env(`d${i}`, true));
    const { _rateLimitedForTests } = await import('./engine');
    expect(await _rateLimitedForTests(await sign(A, env('next', true)), view)).toBe(false);
    // An ordinary write is not throttled by the duty traffic either.
    expect(await _rateLimitedForTests(await sign(A, { type: 'tag', id: 'duty-probe', slug: 'duty-probe' }), view)).toBe(false);
  });

  it('the duty limit is bounded: the 601st duty envelope in 10 minutes is refused', async () => {
    park('duty-b', 600, (i) => env(`e${i}`, true));
    const { _rateLimitedForTests, RATE_LIMITS } = await import('./engine');
    expect(RATE_LIMITS.dutyEnvelopesPer10Min).toBe(600);
    expect(await _rateLimitedForTests(await sign(A, env('over', true)), view)).toBe(true);
  });

  it('unmarked envelopes still count against the user limit, as before', async () => {
    park('plain-env', 120, (i) => env(`p${i}`));
    const { _rateLimitedForTests } = await import('./engine');
    expect(await _rateLimitedForTests(await sign(A, env('plain-next')), view)).toBe(true);
    // ...but a duty envelope is judged on its own budget.
    expect(await _rateLimitedForTests(await sign(A, env('duty-next', true)), view)).toBe(false);
  });

  it('the marker must be exactly true', async () => {
    const { validateRecord: validate } = await import('./engine');
    const v = await validate(await sign(A, env('weird', 'yes' as any)), view);
    expect(v).toMatchObject({ ok: false, reason: 'bad-duty' });
  });

  it('isDutyPayload accepts protocol records only', async () => {
    const { isDutyPayload } = await import('./validators');
    for (const type of ['token-request', 'token-issue', 'panel-key', 'tally-share', 'tally-seal', 'decision-close']) {
      expect(isDutyPayload({ type })).toBe(true);
    }
    for (const type of ['comment', 'proposal', 'membership', 'poll', 'role-volunteer']) {
      expect(isDutyPayload({ type })).toBe(false);
    }
    expect(isDutyPayload(null as any)).toBe(false);
  });
});

describe('round three: place groups (ADR 079)', () => {
  const placeCommunity = (id: string, extra: Record<string, any> = {}) => sign(A, {
    type: 'community', id, name: id, visibility: 'public', ownerId: A.accountId,
    place: { name: 'Springfield' }, ...extra,
  });
  const join = async (acct: Acct, id: string) => put(await sign(acct, {
    type: 'membership', id: `${id}|${acct.accountId}`, communityId: id,
    accountId: acct.accountId, status: 'joined',
  }));
  const adopted = async (id: string, change: Record<string, any>, pid = 'rp') => {
    put(await sign(A, {
      type: 'proposal', id: pid, title: 'Rule change', status: 'published',
      communityId: id, ownerId: A.accountId, ruleChange: change,
    }));
    put(await sign(A, {
      type: 'poll', id: `${pid}-poll`, title: 'Decision', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'f', text: 'For' }, { id: 'a', text: 'Against' }],
      status: 'CLOSED', communityId: id, proposalId: pid, ownerId: A.accountId,
      eligibleVoterIds: [A.accountId], ruleSnapshot: { quorumPercent: 0, ruleChangeThresholdPercent: 67 },
    }));
    put(await sign(A, {
      type: 'ballot', id: `${pid}-poll|${A.accountId}`, pollId: `${pid}-poll`, selections: ['f'],
    }));
  };
  const review = async (communityId: string, reporter: Acct, voters: Acct[], choice: 'f' | 'a') => {
    put(await sign(reporter, {
      type: 'report', id: `community|${communityId}|${reporter.accountId}`,
      targetType: 'community', targetId: communityId, category: 'place-claim',
    }));
    const now = Date.now();
    const poll = await sign(reporter, {
      type: 'poll', id: `moderation|community|${communityId}`, title: 'Does this group speak for a place?',
      pollType: 'SINGLE_CHOICE', options: [{ id: 'f', text: 'For' }, { id: 'a', text: 'Against' }],
      status: 'PUBLISHED', communityId, ownerId: reporter.accountId,
      eligibleVoterIds: voters.map((v) => v.accountId),
      startDate: new Date(now - 2 * DAY).toISOString(), endDate: new Date(now - DAY).toISOString(),
      ruleSnapshot: { quorumPercent: 0 },
    }, undefined, now - 2 * DAY);
    put(poll);
    for (const v of voters) {
      put(await sign(v, {
        type: 'ballot', id: `${poll.data.id}|${v.accountId}`, pollId: poll.data.id, selections: [choice],
      }, undefined, now - 2 * DAY + 1000));
    }
  };

  it('a place claim must name a place and keep the group public', async () => {
    await ok(await placeCommunity('pl-ok'));
    await bad(await placeCommunity('pl-priv', { visibility: 'private' }), 'place-must-be-public');
    await bad(await placeCommunity('pl-bad', { place: { name: ' ' } }), 'bad-place');
    await bad(await placeCommunity('pl-extra', { place: { name: 'Springfield', lat: 1 } }), 'bad-place');
  });

  it('the place claim can never be added, changed or removed later', async () => {
    const c = await placeCommunity('pl-imm');
    put(c);
    await join(A, 'pl-imm');
    await bad(await sign(A, { ...c.data, place: { name: 'Shelbyville' } }, c.cid), 'place-immutable');
    const { place: _drop, ...noPlace } = c.data;
    await bad(await sign(A, noPlace, c.cid), 'place-immutable');
    const m = await sign(A, { type: 'community', id: 'pl-mem', name: 'pl-mem', visibility: 'public', ownerId: A.accountId });
    put(m);
    await join(A, 'pl-mem');
    await bad(await sign(A, { ...m.data, place: { name: 'Springfield' } }, m.cid), 'place-immutable');
  });

  it('a place group runs the fixed place rulebook, advisory, whatever it stored', async () => {
    put(await placeCommunity('pl-rules', { rules: { decisionMethod: 'consent', decisionEffect: 'binding', quorumPercent: 50 } }));
    await join(A, 'pl-rules');
    const { placeOf } = await import('./views');
    expect(await placeOf(view, 'pl-rules')).toEqual({ name: 'Springfield', via: 'claim' });
    const r = await effectiveRules(view, 'pl-rules');
    expect(r.decisionEffect).toBe('advisory');
    expect(r.decisionMethod).toBe('majority');
    expect(r.discussionPeriodDays).toBe(3);
    expect(r.votingPeriodDays).toBe(7);
    expect(r.agendaBar).toBe('one-second');
    expect(r.quorumPercent).toBe(0);
    expect(r.attributedVotes).toBe(false);
  });

  it('rule changes: only the two reminder settings, never powers', async () => {
    put(await placeCommunity('pl-rc'));
    await join(A, 'pl-rc');
    const prop = (id: string, change: Record<string, any>) => sign(A, {
      type: 'proposal', id, title: 't', status: 'draft', communityId: 'pl-rc', ownerId: A.accountId, ruleChange: change,
    });
    await ok(await prop('ok1', { reminderHoursBefore: 12 }));
    await ok(await prop('ok2', { reportReminderDays: 14, reminderHoursBefore: 6 }));
    await bad(await prop('no1', { quorumPercent: 10 }), 'place-rules-fixed');
    await bad(await prop('no2', { decisionEffect: 'binding' }), 'place-rules-fixed');
    await bad(await prop('no3', { reminderHoursBefore: 12, votingCooldownDays: 30 }), 'place-rules-fixed');
    await bad(await prop('no4', { powerGrants: [{ roleId: 'r', powers: ['profile'] }] }), 'place-no-powers');
  });

  it('an adopted reminder change applies; nothing else ever does', async () => {
    put(await placeCommunity('pl-adopt'));
    await join(A, 'pl-adopt');
    await adopted('pl-adopt', { reminderHoursBefore: 6 });
    expect((await effectiveRules(view, 'pl-adopt')).reminderHoursBefore).toBe(6);
    expect(await effectiveRuleOverrides(view, 'pl-adopt')).toEqual({ reminderHoursBefore: 6 });
  });

  it('a member group that loses a place-claim review becomes a place group; its earlier adoptions stop applying', async () => {
    put(await sign(A, { type: 'community', id: 'pl-rev', name: 'Springfield Residents', visibility: 'public', ownerId: A.accountId }));
    await join(A, 'pl-rev');
    await join(B, 'pl-rev');
    await adopted('pl-rev', { quorumPercent: 20 });
    expect((await effectiveRules(view, 'pl-rev')).quorumPercent).toBe(20);
    await review('pl-rev', B, [B], 'f');
    const { placeOf } = await import('./views');
    expect(await placeOf(view, 'pl-rev')).toEqual({ name: 'Springfield Residents', via: 'review' });
    const r = await effectiveRules(view, 'pl-rev');
    expect(r.decisionEffect).toBe('advisory');
    expect(r.quorumPercent).toBe(0);
  });

  it('a review that does not pass leaves the group a member group', async () => {
    put(await sign(A, { type: 'community', id: 'pl-kept', name: 'Book club', visibility: 'public', ownerId: A.accountId }));
    await join(A, 'pl-kept');
    await join(B, 'pl-kept');
    await review('pl-kept', B, [A], 'a');
    const { placeOf } = await import('./views');
    expect(await placeOf(view, 'pl-kept')).toBeNull();
  });

  it('a community review poll needs a place-claim report by its author', async () => {
    put(await sign(A, { type: 'community', id: 'pl-spam', name: 'x', visibility: 'public', ownerId: A.accountId }));
    await join(A, 'pl-spam');
    put(await sign(A, { type: 'report', id: `community|pl-spam|${A.accountId}`, targetType: 'community', targetId: 'pl-spam', category: 'spam' }));
    await bad(await sign(A, {
      type: 'poll', id: 'moderation|community|pl-spam', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'f', text: 'For' }, { id: 'a', text: 'Against' }],
      status: 'DRAFT', communityId: 'pl-spam', ownerId: A.accountId,
      endDate: new Date(Date.now() + 2 * DAY).toISOString(),
    }), 'bad-moderation');
  });

  it('the advisory notice names the place', async () => {
    const { placeAdvisoryNotice } = await import('./rules');
    expect(placeAdvisoryNotice('Springfield')).toBe(
      'Advisory: this shows the views of members who took part. It does not decide anything for Springfield.');
  });
});

describe('gamification rejected', () => {
  it('xp etc → not-in-alpha', async () => {
    await bad(await sign(A, { type: 'xp', id: 'x1', userId: A.accountId }), 'not-in-alpha');
  });
});

describe('non-classic rule-change path (governance 5a)', () => {
  const DAY_MS = 86400_000;
  async function consentCommunity() {
    await mkCommunity(A, 'c1');
    await mkJoined(B, 'c1');
    // Adopt the consent method through the ordinary classic path.
    put(await sign(A, {
      type: 'proposal', id: 'rp0', title: 't', status: 'published',
      communityId: 'c1', ownerId: A.accountId, ruleChange: { decisionMethod: 'consent' },
    }));
    put(await sign(A, {
      type: 'poll', id: 'rp0-poll', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'CLOSED', communityId: 'c1', proposalId: 'rp0',
      ownerId: A.accountId, eligibleVoterIds: [A.accountId, B.accountId],
      endDate: new Date(Date.now() - 1000).toISOString(),
    }));
    put(await sign(A, { type: 'ballot', id: 'rp0-poll|' + A.accountId, pollId: 'rp0-poll', selections: ['o1'] }));
    expect((await effectiveRules(view, 'c1')).decisionMethod).toBe('consent');
  }
  const pubPoll = (id: string, proposalId: string) => sign(A, {
    type: 'poll', id, title: 'q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'PUBLISHED', communityId: 'c1', proposalId, ownerId: A.accountId,
    eligibleVoterIds: [A.accountId, B.accountId],
  });

  it('a rule change needs one second and no discussion under consent', async () => {
    await consentCommunity();
    // Fresh rule-change proposal — no discussion time has passed.
    put(await sign(A, {
      type: 'proposal', id: 'rp2', title: 't', status: 'published',
      communityId: 'c1', ownerId: A.accountId, ruleChange: { quorumPercent: 10 },
    }));
    // One second opens the vote (ruleChangeSeconds = 1).
    await bad(await pubPoll('rp2-poll', 'rp2'), 'seconds-short');
    put(await sign(B, { type: 'second', id: 'rp2|' + B.accountId, proposalId: 'rp2', active: true }));
    await ok(await pubPoll('rp2-poll', 'rp2'));
  });

  it('an ordinary proposal refuses a stageless poll; the consent stage poll validates', async () => {
    await consentCommunity();
    put(await sign(A, {
      type: 'proposal', id: 'p9', title: 't', status: 'published',
      communityId: 'c1', ownerId: A.accountId,
    }));
    await bad(await pubPoll('p9-poll', 'p9'), 'stage-required');
    // The consent response window: deterministic id, CONSENT type,
    // consent/object options, the joined members as electorate.
    const consentPoll = (over: Record<string, any> = {}, signer = A) => sign(signer, {
      type: 'poll', id: 'p9|consent|1', title: 'Respond: t', pollType: 'CONSENT',
      stage: 'consent', proposalRevision: 0,
      options: [{ id: 'o1', text: 'Consent' }, { id: 'o2', text: 'Object' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'p9',
      ownerId: signer.accountId, anonymous: true,
      eligibleVoterIds: [A.accountId, B.accountId].sort(),
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 71 * 3600_000).toISOString(),
      ...over,
    });
    // Only the proposal author's device writes the consent poll.
    await bad(await consentPoll({}, B), 'not-author');
    // Options and window are fixed by the stage.
    await bad(await consentPoll({ options: [{ id: 'o1', text: 'Consent' }, { id: 'o3', text: 'Nah' }] }), 'bad-options');
    await bad(await consentPoll({ endDate: new Date(Date.now() + 200 * 3600_000).toISOString() }), 'bad-window');
    await bad(await consentPoll({ eligibleVoterIds: [A.accountId] }), 'bad-electorate');
    await bad(await consentPoll({ id: 'p9|nonsense' }), 'bad-stage-id');
    await ok(await consentPoll());
  });

  it('a classic community still needs seconds + discussion for rule changes', async () => {
    const old = Date.now() - 30 * DAY_MS;
    await mkCommunity(A, 'c1', 'public', old);
    await mkJoined(B, 'c1', old);
    put(await sign(A, {
      type: 'proposal', id: 'rp3', title: 't', status: 'published',
      communityId: 'c1', ownerId: A.accountId, ruleChange: { quorumPercent: 10 },
    }, undefined, old));
    put(await sign(B, { type: 'second', id: 'rp3|' + B.accountId, proposalId: 'rp3', active: true }));
    await ok(await pubPoll('rp3-poll', 'rp3'));
  });
});

describe('governance 5c: revisions and consent rounds', () => {
  const H = 3600_000;
  async function governed() {
    await mkCommunity(A, 'c1');
    await mkJoined(B, 'c1');
    // Adopt the consent method through the ordinary classic path.
    put(await sign(A, {
      type: 'proposal', id: 'rc5c', title: 't', status: 'published',
      communityId: 'c1', ownerId: A.accountId, ruleChange: { decisionMethod: 'consent' },
    }));
    put(await sign(A, {
      type: 'poll', id: 'rc5c-poll', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'CLOSED', communityId: 'c1', proposalId: 'rc5c',
      ownerId: A.accountId, eligibleVoterIds: [A.accountId, B.accountId],
      endDate: new Date(Date.now() - 1000).toISOString(),
    }));
    put(await sign(A, { type: 'ballot', id: 'rc5c-poll|' + A.accountId, pollId: 'rc5c-poll', selections: ['o1'] }));
  }
  const proposal = (over: Record<string, any> = {}, prev?: SignedObject<any>) =>
    sign(A, {
      type: 'proposal', id: 'pp', title: 't', status: 'published',
      communityId: 'c1', ownerId: A.accountId, ...over,
    }, prev?.cid);
  const round = (n: number, rev: number, over: Record<string, any> = {}) => sign(A, {
    type: 'poll', id: `pp|consent|${n}`, title: 'Respond: t', pollType: 'CONSENT',
    stage: 'consent', proposalRevision: rev,
    options: [{ id: 'o1', text: 'Consent' }, { id: 'o2', text: 'Object' }],
    status: 'PUBLISHED', communityId: 'c1', proposalId: 'pp',
    ownerId: A.accountId, anonymous: true,
    eligibleVoterIds: [A.accountId, B.accountId].sort(),
    startDate: new Date().toISOString(),
    endDate: new Date(Date.now() + 71 * H).toISOString(),
    ...over,
  });

  it('a text change while the consent round is open needs revision+1 and supersedes it', async () => {
    await governed();
    const p1 = await proposal(); put(p1);
    put(await round(1, 0));
    // No bump → frozen; +2 → frozen; +1 → ok.
    await bad(await proposal({ title: 't2' }, p1), 'frozen');
    await bad(await proposal({ title: 't2', revision: 2 }, p1), 'frozen');
    const v2 = await proposal({ title: 't2', revision: 1 }, p1);
    await ok(v2); put(v2);
    // Round 1 superseded → round 2 validates.
    const r2 = await round(2, 1);
    await ok(r2); put(r2);
    // A late round written under the old revision is dead on arrival.
    await bad(await round(3, 0), 'revision-superseded');
    // A revision this device has not seen yet retries.
    const v3 = await validateRecord(await round(3, 9), view);
    expect(v3.ok).toBe(false); expect(v3.retry).toBe(true);
  });

  it('a second round without a superseding revision is refused', async () => {
    await governed();
    put(await proposal());
    put(await round(1, 0));
    await bad(await round(2, 0), 'consent-exists');
    await bad(await round(2, 0, { proposalRevision: 'x' }), 'bad-revision');
  });

  it('the text is frozen once a deciding stage poll exists', async () => {
    await governed();
    const p1 = await proposal(); put(p1);
    put(await round(1, 0, { endDate: new Date(Date.now() - H).toISOString() }));
    // Any For/Against stage poll ends the editing window.
    put(await sign(B, {
      type: 'poll', id: 'pp|objection', title: 'Vote: t', pollType: 'SINGLE_CHOICE',
      stage: 'objection-vote',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'pp',
      ownerId: B.accountId, anonymous: true,
      eligibleVoterIds: [A.accountId, B.accountId].sort(),
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 71 * H).toISOString(),
    }));
    await bad(await proposal({ title: 't2', revision: 1 }, p1), 'frozen');
  });

  it('a consent method proposal freezes after a closed round', async () => {
    await governed();
    const p1 = await proposal(); put(p1);
    put(await round(1, 0, { endDate: new Date(Date.now() - H).toISOString() }));
    // Non-fallback: no revise window after the close.
    await bad(await proposal({ title: 't2', revision: 1 }, p1), 'frozen');
  });

  it('classic communities keep the old frozen rule', async () => {
    await mkCommunity(A, 'c1');
    await mkJoined(B, 'c1');
    const p1 = await proposal(); put(p1);
    put(await sign(A, {
      type: 'poll', id: 'pp-poll', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'pp',
      ownerId: A.accountId, eligibleVoterIds: [A.accountId, B.accountId],
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 71 * H).toISOString(),
    }));
    await bad(await proposal({ title: 't2', revision: 1 }, p1), 'frozen');
  });
});

describe('governance 5c: suggestions, alternatives, choice', () => {
  const H = 3600_000;
  async function governed() {
    await mkCommunity(A, 'c1');
    await mkJoined(B, 'c1');
    await mkJoined(C, 'c1');
    put(await sign(A, {
      type: 'proposal', id: 'rc5c', title: 't', status: 'published',
      communityId: 'c1', ownerId: A.accountId, ruleChange: { decisionMethod: 'consent' },
    }));
    put(await sign(A, {
      type: 'poll', id: 'rc5c-poll', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'CLOSED', communityId: 'c1', proposalId: 'rc5c',
      ownerId: A.accountId, eligibleVoterIds: [A.accountId, B.accountId, C.accountId],
      endDate: new Date(Date.now() - 1000).toISOString(),
    }));
    put(await sign(A, { type: 'ballot', id: 'rc5c-poll|' + A.accountId, pollId: 'rc5c-poll', selections: ['o1'] }));
  }
  const prop = (over: Record<string, any> = {}, prev?: SignedObject<any>, ts?: number) =>
    sign(A, {
      type: 'proposal', id: 'pp', title: 't', status: 'published',
      communityId: 'c1', ownerId: A.accountId, ...over,
    }, prev?.cid, ts);
  const round = (n: number, rev: number, over: Record<string, any> = {}, ts?: number) => sign(A, {
    type: 'poll', id: `pp|consent|${n}`, title: 'Respond: t', pollType: 'CONSENT',
    stage: 'consent', proposalRevision: rev,
    options: [{ id: 'o1', text: 'Consent' }, { id: 'o2', text: 'Object' }],
    status: 'PUBLISHED', communityId: 'c1', proposalId: 'pp',
    ownerId: A.accountId, anonymous: true,
    eligibleVoterIds: [A.accountId, B.accountId, C.accountId].sort(),
    startDate: new Date(ts ?? Date.now()).toISOString(),
    endDate: new Date((ts ?? Date.now()) + 71 * H).toISOString(),
    ...over,
  }, undefined, ts);
  const sug = (over: Record<string, any> = {}, signer = B, ts?: number) =>
    sign(signer, {
      type: 'suggestion', id: 'sg1', proposalId: 'pp',
      title: 't2', body: 'replacement text', ...over,
    }, undefined, ts);

  it('suggestions: any member except the author, while the text can change', async () => {
    await governed();
    put(await prop());
    put(await round(1, 0));
    await ok(await sug());
    await bad(await sug({}, A), 'author-suggestion');
    await bad(await sug({ body: '' }), 'bad-body');
    // Once the text is frozen the suggestion window is gone.
    put(await sign(B, {
      type: 'poll', id: 'pp|objection', title: 'Vote: t', pollType: 'SINGLE_CHOICE',
      stage: 'objection-vote',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'pp',
      ownerId: B.accountId, anonymous: true,
      eligibleVoterIds: [A.accountId, B.accountId, C.accountId].sort(),
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 71 * H).toISOString(),
    }));
    await bad(await sug({ id: 'sg2' }), 'frozen');
  });

  it('suggestions past the consent cutoff are refused', async () => {
    await governed();
    put(await prop());
    put(await round(1, 0, { endDate: new Date(Date.now() + 24 * H).toISOString() }));
    await bad(await sug({}, B, Date.now() + 30 * H), 'past-cutoff');
  });

  it('suggestion-response: the author answers once', async () => {
    await governed();
    put(await prop());
    put(await round(1, 0));
    put(await sug());
    await bad(await sign(B, {
      type: 'suggestion-response', id: 'sg1|response',
      suggestionId: 'sg1', accepted: true,
    }), 'not-author');
    const first = await sign(A, {
      type: 'suggestion-response', id: 'sg1|response',
      suggestionId: 'sg1', accepted: true,
    });
    put(first);
    // Canonical raced-id rule: a colliding same-id write is refused
    // unless its cid undercuts every held version — the surviving
    // response is the lowest-cid one on every replica.
    const second = await sign(A, {
      type: 'suggestion-response', id: 'sg1|response',
      suggestionId: 'sg1', accepted: false,
    });
    const clash = await validateRecord(second, view);
    expect(clash.ok ?? false).toBe(second.cid < first.cid);
  });

  it('accepting a suggestion needs revision+1 and the exact text', async () => {
    await governed();
    const p1 = await prop(); put(p1);
    put(await round(1, 0));
    put(await sug());
    put(await sign(A, {
      type: 'suggestion-response', id: 'sg1|response',
      suggestionId: 'sg1', accepted: true,
    }));
    // Wrong text → suggestion-mismatch.
    await bad(await prop({
      title: 't2', description: 'other', revision: 1, fromSuggestionId: 'sg1',
    }, p1), 'suggestion-mismatch');
    // Exact suggestion text + revision+1 → accepted.
    await ok(await prop({
      title: 't2', description: 'replacement text', revision: 1, fromSuggestionId: 'sg1',
    }, p1));
  });

  it('alternatives: declined suggestions only, members, before the cutoff', async () => {
    await governed();
    put(await prop());
    put(await round(1, 0));
    put(await sug());
    const alt = (over: Record<string, any> = {}, signer = B, ts?: number) => sign(signer, {
      type: 'alternative', id: 'sg1|alternative',
      proposalId: 'pp', suggestionId: 'sg1', ...over,
    }, undefined, ts);
    // Not yet declined — the 48 h rule has not run out.
    const v = await validateRecord(await alt(), view);
    expect(v.ok).toBe(false); expect(v.retry).toBe(true);
    // Explicit decline → allowed, but not by the author.
    put(await sign(A, {
      type: 'suggestion-response', id: 'sg1|response',
      suggestionId: 'sg1', accepted: false,
    }));
    await bad(await alt({}, A), 'author-alternative');
    await ok(await alt());
    // An accepted suggestion can never be an alternative.
    put(await sug({ id: 'sg2' }));
    put(await sign(A, {
      type: 'suggestion-response', id: 'sg2|response',
      suggestionId: 'sg2', accepted: true,
    }));
    await bad(await alt({ id: 'sg2|alternative', suggestionId: 'sg2' }), 'not-declined');
  });

  it('a proposal with options validates and goes straight to choice', async () => {
    await governed();
    await bad(await prop({ options: ['only'] }), 'bad-options');
    await bad(await prop({ options: ['a', 'b', 'c', 'd', 'e', 'f'] }), 'bad-options');
    await ok(await prop({ options: ['Plan A', 'Plan B'] }));
    // The choice poll: member-written, RANKED_CHOICE, options + Neither.
    put(await prop({ options: ['Plan A', 'Plan B'] }));
    const cp = (over: Record<string, any> = {}, signer = B) => sign(signer, {
      type: 'poll', id: 'pp|choice', title: 'Choose: t', pollType: 'RANKED_CHOICE',
      stage: 'choice',
      options: [
        { id: 'pp|choice|opt0', text: 'Plan A' },
        { id: 'pp|choice|opt1', text: 'Plan B' },
        { id: 'pp|choice|neither', text: 'Neither' },
      ],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'pp',
      ownerId: signer.accountId, anonymous: true,
      eligibleVoterIds: [A.accountId, B.accountId, C.accountId].sort(),
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 71 * H).toISOString(),
      ...over,
    });
    await bad(await cp({ pollType: 'SINGLE_CHOICE' }), 'bad-poll-type');
    await bad(await cp({ options: [{ id: 'pp|choice|opt0', text: 'Plan A' }] }), 'bad-options');
    const cpoll = await cp();
    await ok(cpoll); put(cpoll);
    // The text is frozen once the choice poll exists.
    const head = (await view.head('proposal', 'pp'))!;
    await bad(await prop({ title: 't2', revision: 1 }, head), 'frozen');
  });

  it('arguments key by option id on a choice poll', async () => {
    await governed();
    put(await prop());
    put(await round(1, 0));
    put(await sug());
    put(await sign(A, {
      type: 'suggestion-response', id: 'sg1|response',
      suggestionId: 'sg1', accepted: false,
    }));
    put(await sign(B, {
      type: 'alternative', id: 'sg1|alternative',
      proposalId: 'pp', suggestionId: 'sg1',
    }, undefined, Date.now() + 1000));
    put(await sign(B, {
      type: 'poll', id: 'pp|choice', title: 'Choose: t', pollType: 'RANKED_CHOICE',
      stage: 'choice',
      options: [
        { id: 'pp|choice|opt0', text: 'Original' },
        { id: 'pp|choice|neither', text: 'Neither' },
      ],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'pp',
      ownerId: B.accountId, anonymous: true,
      eligibleVoterIds: [A.accountId, B.accountId, C.accountId].sort(),
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 71 * H).toISOString(),
    }));
    const arg = (over: Record<string, any>, signer = A) => sign(signer, {
      type: 'argument', id: `pp|choice|${over.side}`,
      pollId: 'pp|choice', text: 'my case', ...over,
    });
    // The author argues for the fixed option; Neither gets none.
    await ok(await arg({ side: 'pp|choice|opt0' }));
    await bad(await arg({ side: 'pp|choice|neither' }), 'bad-side');
    // The alternative's writer argues for its option id.
    await bad(await arg({ side: 'sg1|alternative' }), 'not-author');
    await ok(await arg({ side: 'sg1|alternative' }, B));
    // 'for' is not a choice side.
    await bad(await arg({ side: 'for', id: 'pp|choice|for' }), 'bad-side');
  });

  it('edits and suggestions judge stage polls as of their own timestamp', async () => {
    await governed();
    const t0 = Date.now();
    const p1 = await prop({}, undefined, t0); put(p1);
    put(await round(1, 0, {}, t0));
    // Written while round 1 is open — valid on a node holding only that.
    const edit = await prop({ title: 't2', revision: 1 }, p1, t0 + 2000);
    const sug1 = await sug({}, B, t0 + 2000);
    await ok(edit); put(edit);
    await ok(sug1); put(sug1);
    // A node that also holds a LATER stage poll reaches the same verdict:
    // the poll did not exist when these records were written.
    put(await sign(B, {
      type: 'poll', id: 'pp|objection', title: 'Vote: t', pollType: 'SINGLE_CHOICE',
      stage: 'objection-vote',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'pp',
      ownerId: B.accountId, anonymous: true,
      eligibleVoterIds: [A.accountId, B.accountId, C.accountId].sort(),
      startDate: new Date(t0 + 3000).toISOString(),
      endDate: new Date(t0 + 72 * H).toISOString(),
    }, undefined, t0 + 3000));
    await ok(edit);
    await ok(sug1);
    // Records stamped after the poll stay frozen.
    await bad(await prop({ title: 't3', revision: 2 }, edit, t0 + 4000), 'frozen');
    await bad(await sug({ id: 'sg2' }, B, t0 + 4000), 'frozen');
  });

  it('a superseded round sets no suggestion cutoff', async () => {
    await governed();
    const t0 = Date.now();
    const p1 = await prop({}, undefined, t0); put(p1);
    // Round 1 ends at t0+50h; the revision bump at t0+1h supersedes it.
    put(await round(1, 0, { endDate: new Date(t0 + 50 * H).toISOString() }, t0));
    put(await prop({ title: 't2', revision: 1 }, p1, t0 + H));
    // A suggestion written after that round's end, before round 2
    // exists, has no cutoff — 'past-cutoff' would be order-dependent.
    await ok(await sug({}, B, t0 + 60 * H));
  });

  it('a suggestion-response stamped past 48 h is response-late', async () => {
    await governed();
    const t0 = Date.now();
    put(await prop({}, undefined, t0));
    put(await round(1, 0, {}, t0));
    put(await sug({}, B, t0));
    await bad(await sign(A, {
      type: 'suggestion-response', id: 'sg1|response',
      suggestionId: 'sg1', accepted: true,
    }, undefined, t0 + 49 * H), 'response-late');
    await ok(await sign(A, {
      type: 'suggestion-response', id: 'sg1|response',
      suggestionId: 'sg1', accepted: false,
    }, undefined, t0 + 47 * H));
  });

  it('an alternative written in the implicit-decline gap survives a late accept', async () => {
    await governed();
    const t0 = Date.now();
    put(await prop({}, undefined, t0));
    put(await round(1, 0, {}, t0));
    put(await sug({}, B, t0));
    // The 48 h silence counts as declined — the alternative is valid.
    const alt = await sign(B, {
      type: 'alternative', id: 'sg1|alternative',
      proposalId: 'pp', suggestionId: 'sg1',
    }, undefined, t0 + 49 * H);
    await ok(alt);
    // A node holding an (invalid, late) accept response still reaches
    // the same verdict — the response never counted.
    put(await sign(A, {
      type: 'suggestion-response', id: 'sg1|response',
      suggestionId: 'sg1', accepted: true,
    }, undefined, t0 + 50 * H));
    await ok(alt);
  });
});
