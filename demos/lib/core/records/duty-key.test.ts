/** @jest-environment node */
/**
 * ADR 076: the duty key. A per-device secp256k1 keypair, bound to its
 * device by a `duty-key` record, may author only duty records
 * (DUTY_TYPES) — panel keys, token issues, tally seals/shares,
 * decision closes and governance stage polls — never user records.
 */
import { createAccount, addDevice, revokeDevice, generateDeviceKey, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { validateRecord } from './engine';
import { resolveHead } from './heads';
import { votePanel } from '../voting/anon';
import { panelKeygen, blind, signBlinded, tokenMessage } from '../voting/blind';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import type { ReplicaView } from './types';

const DAY = 86400_000;
const NOW = 1_800_000_000_000;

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

interface Acct { accountId: string; device: DeviceKey; links: SignedObject<SigchainLinkData>[] }
async function mkAcct(label = 'd'): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'other' });
  return { accountId, device, links: [genesis] };
}

async function sign(acct: Acct, data: Record<string, any>, previousCid?: string, ts = NOW) {
  const toSign = {
    data: { chainSeq: 0, createdAt: new Date(ts).toISOString(), ...data, authorId: acct.accountId },
    publicKey: acct.device.address,
    timestamp: ts,
    vectorClock: {},
    previousCid,
  };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const withCid = { ...toSign, cid };
  const signature = await CryptoUtilsViem.signData(withCid, acct.device.privateKey);
  return { ...withCid, signature } as SignedObject<any>;
}

/** Sign with an arbitrary key (the duty key) — publicKey is the key's
 *  own address; authorId/chainSeq still name the account. */
async function signWith(
  key: { privateKey: string; address: string }, acct: Acct,
  data: Record<string, any>, previousCid?: string, ts = NOW, chainSeq = 0,
) {
  const toSign = {
    data: { chainSeq, createdAt: new Date(ts).toISOString(), ...data, authorId: acct.accountId },
    publicKey: key.address,
    timestamp: ts,
    vectorClock: {},
    previousCid,
  };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const withCid = { ...toSign, cid };
  const signature = await CryptoUtilsViem.signData(withCid, key.privateKey);
  return { ...withCid, signature } as SignedObject<any>;
}

const dutyPubKey = (dk: DeviceKey) =>
  bytesToHex(secp256k1.getPublicKey(hexToBytes(dk.privateKey.slice(2)), false));

const dutyKeyData = (acct: Acct, dk: DeviceKey) => ({
  type: 'duty-key',
  id: `duty-key|${acct.device.address}`,
  deviceAddress: acct.device.address,
  dutyAddress: dk.address,
  dutyPubKey: dutyPubKey(dk),
});

/** Minimal consent-stage poll shape: enough for authorship + the first
 *  proposal gates (ownerId/createdById must equal the author). */
const stagePoll = (acct: Acct) => ({
  type: 'poll', id: 'p1|consent|1', stage: 'consent', proposalId: 'p1',
  ownerId: acct.accountId, createdById: acct.accountId,
});

const verdict = (o: SignedObject<any>) => validateRecord(o, view);
const reason = async (o: SignedObject<any>) => (await verdict(o)).ok ? 'OK' : (await verdict(o)).reason!;

let view: MemView;
let A: Acct; let B: Acct;
let dk: DeviceKey;

beforeEach(async () => {
  view = new MemView();
  A = await mkAcct('a'); B = await mkAcct('b');
  view.add(...A.links, ...B.links);
  dk = generateDeviceKey();
});

describe('duty-key record validation', () => {
  it('accepts a well-formed binding signed by its own device', async () => {
    const rec = await sign(A, dutyKeyData(A, dk));
    expect(await verdict(rec)).toEqual({ ok: true });
  });

  it('refuses an id that does not match the bound device', async () => {
    const rec = await sign(A, { ...dutyKeyData(A, dk), id: `duty-key|${B.device.address}` });
    expect(await reason(rec)).toBe('entry-id-mismatch');
  });

  it('refuses a dutyAddress that does not derive from dutyPubKey', async () => {
    const rec = await sign(A, { ...dutyKeyData(A, dk), dutyAddress: B.device.address });
    expect(await reason(rec)).toBe('bad-duty-key');
  });

  it('refuses a binding signed by another device of the same account', async () => {
    const state = await view.sigchain(A.accountId);
    const second = generateDeviceKey();
    const link = await addDevice(state, A.device, { address: second.address, label: 'laptop', platform: 'other' });
    view.add(link);
    const rec = await signWith(second, A, dutyKeyData(A, dk), undefined, NOW, 1);
    expect(await reason(rec)).toBe('not-device');
  });

  it('refuses a binding whose dutyAddress is a device of the same account', async () => {
    // A device key bound as "duty" would carry device powers under a
    // narrower name — refuse it outright.
    const state = await view.sigchain(A.accountId);
    const second = generateDeviceKey();
    view.add(await addDevice(state, A.device, { address: second.address, label: 'laptop', platform: 'other' }));
    const rec = await sign(A, dutyKeyData(A, second));
    expect(await reason(rec)).toBe('duty-is-device');
  });

  it('refuses a binding signed by another account\'s device', async () => {
    // B's device signs a record authored as A — authorship fails before
    // the type validator sees it (duty-key is not a DUTY_TYPE, so an
    // unknown signer is just an unknown device).
    const rec = await signWith(B.device, A, dutyKeyData(A, dk));
    expect(await reason(rec)).toBe('unknown-device');
  });

  it('a newer version replaces the binding; every bound duty address still authorizes', async () => {
    const v1 = await sign(A, dutyKeyData(A, dk));
    expect(await verdict(v1)).toEqual({ ok: true });
    view.add(v1);
    const dk2 = generateDeviceKey();
    const v2 = await sign(A, { ...dutyKeyData(A, dk2), updatedAt: new Date(NOW).toISOString() }, v1.cid);
    expect(await verdict(v2)).toEqual({ ok: true });
    view.add(v2);
    // Old duty address: a bound duty key still authors duty records —
    // here a stage poll (fails later on missing-proposal, proving
    // authorship passed rather than scope/unknown rejections).
    for (const key of [dk, dk2]) {
      const v = await verdict(await signWith(key, A, stagePoll(A)));
      // Authorship passed: either fully valid or a type-validator reason.
      if (v.ok !== true) {
        expect(['duty-key-scope', 'unknown-duty-key', 'unknown-device']).not.toContain(v.reason);
      }
    }
  });
});

describe('duty-signed authorship', () => {
  let dkRec: SignedObject<any>;
  beforeEach(async () => {
    dkRec = await sign(A, dutyKeyData(A, dk));
    view.add(dkRec);
  });

  it('accepts each DUTY_TYPE (authorship passes; inner rules may still judge)', async () => {
    // Each record is deliberately under-specified: the point is that the
    // verdict comes from the TYPE validator (any reason), never from
    // duty-key-scope / unknown-duty-key / unknown-device.
    const cases: Record<string, any>[] = [
      { type: 'panel-key', id: 'poll:p1|x', voteKind: 'poll', voteId: 'p1' },
      { type: 'token-issue', id: 'poll:p1|v|p', voteKind: 'poll', voteId: 'p1' },
      { type: 'tally-seal', id: 'poll:p1|seal|x', voteKind: 'poll', voteId: 'p1' },
      { type: 'tally-share', id: 'poll:p1|x', voteKind: 'poll', voteId: 'p1' },
      { type: 'decision-close', id: 'p1|close', pollId: 'p1' },
      stagePoll(A),
    ];
    for (const data of cases) {
      const r = await reason(await signWith(dk, A, data));
      expect(['duty-key-scope', 'unknown-duty-key', 'unknown-device']).not.toContain(r);
    }
  });

  it('5d: election and removal stage polls are in scope; role records are not', async () => {
    // Stage ids a duty key may sign (5d): election + removal polls.
    for (const data of [
      { type: 'poll', id: 'r1|t1|election', stage: 'election', proposalId: 'r1' },
      { type: 'poll', id: 'p1|removal', stage: 'removal', proposalId: 'p1' },
    ]) {
      const r = await reason(await signWith(dk, A, data));
      expect(['duty-key-scope', 'unknown-duty-key', 'unknown-device']).not.toContain(r);
    }
    // Role records are user records — never duty work.
    for (const type of ['role-volunteer', 'draw-response', 'resignation',
      'role-report', 'nomination', 'nomination-response', 'candidate-statement',
      'candidate-question', 'candidate-answer', 'pin', 'selection-open']) {
      const r = await reason(await signWith(dk, A, { type, id: 'x|y' }));
      expect(r).toBe('duty-key-scope');
    }
  });

  it('rejects user records signed by a bound duty key', async () => {
    for (const data of [
      { type: 'membership', id: 'm1', communityId: 'c', status: 'joined' },
      { type: 'proposal', id: 'p1', communityId: 'c', title: 't', text: 'x' },
      { type: 'profile', id: A.accountId, name: 'n' },
      { type: 'token-request', id: 'poll:p1|v|p', voteKind: 'poll', voteId: 'p1' },
      { type: 'poll', id: 'free-poll', title: 'q' },       // non-stage poll
      { type: 'poll', id: 'p1|consent|1', proposalId: 'p1' }, // stage id but no stage field
      { type: 'poll', id: 'p1|consent|1', stage: 'vote', proposalId: 'p1' }, // stage ≠ id
      { type: 'duty-key', id: `duty-key|${A.device.address}` }, // duty can't bind duty keys
    ]) {
      const r = await reason(await signWith(dk, A, data));
      expect(r).toBe('duty-key-scope');
    }
  });

  it('a duty-signed record before its binding arrives retries, then validates', async () => {
    const fresh = new MemView();
    fresh.add(...A.links);
    const rec = await signWith(dk, A, stagePoll(A));
    const v1 = await validateRecord(rec, fresh);
    expect(v1.ok).toBe(false);
    expect((v1 as any).reason).toBe('unknown-duty-key');
    expect((v1 as any).retry).toBe(true);
    fresh.add(dkRec);
    // Now bound: authorship passes — the record validates or fails on
    // a type-validator reason, never on duty authorship.
    const v2 = await validateRecord(rec, fresh);
    if (v2.ok !== true) {
      expect(['duty-key-scope', 'unknown-duty-key', 'unknown-device'])
        .not.toContain((v2 as any).reason);
    }
  });

  it('a chainSeq before the binding is out of scope', async () => {
    // Fresh view where dk's ONLY binding sits at chainSeq 1 (the device
    // add bumps headSeq to 1 first): a duty record stamped at 0 fails.
    view = new MemView();
    A = await mkAcct('a2'); B = await mkAcct('b2');
    view.add(...A.links, ...B.links);
    const state = await view.sigchain(A.accountId);
    const extra = generateDeviceKey();
    view.add(await addDevice(state, A.device,
      { address: extra.address, label: 'laptop', platform: 'other' }));
    const hi = await sign(A, { ...dutyKeyData(A, dk), chainSeq: 1 });
    expect(await verdict(hi)).toEqual({ ok: true });
    view.add(hi);
    const rec = await signWith(dk, A, {
      type: 'decision-close', id: 'p1|close', pollId: 'p1',
    }, undefined, NOW, 0);
    expect(await reason(rec)).toBe('duty-key-scope');
    const rec2 = await signWith(dk, A, {
      type: 'decision-close', id: 'p1|close', pollId: 'p1',
    }, undefined, NOW, 1);
    const r2 = await reason(rec2);
    expect(['duty-key-scope', 'unknown-duty-key', 'unknown-device']).not.toContain(r2);
  });

  it('a revoked device\'s duty key is refused', async () => {
    let state = await view.sigchain(A.accountId);
    const second = generateDeviceKey();
    view.add(await addDevice(state, A.device,
      { address: second.address, label: 'laptop', platform: 'other' }));
    state = await view.sigchain(A.accountId);
    view.add(await revokeDevice(state, A.device, A.device.address));
    // Duty work at a seq the revocation already covers is refused; a
    // pre-revocation seq stays valid (it was written while authorized).
    const rec = await signWith(dk, A, stagePoll(A), undefined, NOW, 2);
    expect(await reason(rec)).toBe('duty-key-scope');
    const early = await signWith(dk, A, stagePoll(A), undefined, NOW, 0);
    const ev = await verdict(early);
    if (ev.ok !== true) {
      expect(['duty-key-scope', 'unknown-duty-key', 'unknown-device']).not.toContain((ev as any).reason);
    }
  });

  it('non-duty types signed by an unknown key stay non-retryable', async () => {
    const rogue = generateDeviceKey();
    const rec = await signWith(rogue, A, { type: 'membership', id: 'm1', communityId: 'c', status: 'joined' });
    const v = await verdict(rec);
    expect(v.ok).toBe(false);
    expect((v as any).reason).toBe('unknown-device');
    expect((v as any).retry).not.toBe(true);
  });
});

describe('duty-signed records on a live anonymous vote', () => {
  const START = NOW - DAY;
  const END = NOW + DAY;
  let poll: SignedObject<any>;
  let panel: { pool: string[]; shareholders: string[]; t: number; maxRequests: number; eligible: string[] };
  let accts: Acct[];

  beforeEach(async () => {
    accts = [A, B, await mkAcct('c'), await mkAcct('d'), await mkAcct('e'), await mkAcct('f')];
    for (const a of accts.slice(2)) view.add(...a.links);
    const owner = accts[0];
    const draft = await sign(owner, {
      type: 'poll', id: 'poll-anon', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'DRAFT', ownerId: owner.accountId,
      startDate: new Date(START).toISOString(), endDate: new Date(END).toISOString(),
    }, undefined, START);
    view.add(draft);
    poll = await sign(owner, {
      ...draft.data, status: 'PUBLISHED', anonymous: true,
      eligibleVoterIds: accts.map((a) => a.accountId),
    }, draft.cid, START + 1);
    view.add(poll);
    panel = await votePanel(view, 'poll', 'poll-anon') as any;
  });

  it('a panel member\'s duty key publishes its panel key and issues tokens', async () => {
    const member = accts.find((a) => panel.pool.includes(a.accountId))!;
    const mdk = generateDeviceKey();
    const bind = await sign(member, dutyKeyData(member, mdk), undefined, START + 10);
    expect(await verdict(bind)).toEqual({ ok: true });
    view.add(bind);
    const kg = panelKeygen();
    const keyRec = await signWith(mdk, member, {
      type: 'panel-key', id: `poll:poll-anon|${member.accountId}`,
      voteKind: 'poll', voteId: 'poll-anon', blsPk: kg.pk, pop: kg.pop,
    }, undefined, START + 20);
    expect(await verdict(keyRec)).toEqual({ ok: true });
    view.add(keyRec);

    // A voter requests a token; the same duty key answers it.
    const voter = accts.find((a) => a.accountId !== member.accountId &&
      panel.eligible.includes(a.accountId))!;
    const { blinded } = blind(tokenMessage('poll-anon', 'ballotkey1'));
    const req = await sign(voter, {
      type: 'token-request', id: `poll:poll-anon|${voter.accountId}|${member.accountId}`,
      voteKind: 'poll', voteId: 'poll-anon', voterId: voter.accountId,
      panelId: member.accountId, blinded,
    }, undefined, START + 30);
    expect(await verdict(req)).toEqual({ ok: true });
    view.add(req);
    const issue = await signWith(mdk, member, {
      type: 'token-issue', id: req.data.id,
      voteKind: 'poll', voteId: 'poll-anon',
      voterId: voter.accountId, blindSig: signBlinded(kg.sk, blinded),
    }, undefined, START + 40);
    expect(await verdict(issue)).toEqual({ ok: true });
  });

  it('a duty-signed panel-key retries until the binding lands', async () => {
    const member = accts.find((a) => panel.pool.includes(a.accountId))!;
    const mdk = generateDeviceKey();
    const kg = panelKeygen();
    const keyRec = await signWith(mdk, member, {
      type: 'panel-key', id: `poll:poll-anon|${member.accountId}`,
      voteKind: 'poll', voteId: 'poll-anon', blsPk: kg.pk, pop: kg.pop,
    }, undefined, START + 20);
    const v1 = await verdict(keyRec);
    expect((v1 as any).reason).toBe('unknown-duty-key');
    expect((v1 as any).retry).toBe(true);
    const bind = await sign(member, dutyKeyData(member, mdk), undefined, START + 10);
    view.add(bind);
    expect(await verdict(keyRec)).toEqual({ ok: true });
  });
});
