/** @jest-environment node */
/**
 * M3c — private-community sealed records (D39) + minimal share (D31).
 * Engine validators for community-key / private-envelope, the XChaCha20
 * envelope roundtrip, ephemeral-ECDH key wraps, and deterministic share
 * assignment.
 */
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { validateRecord } from './engine';
import { resolveHead } from './heads';
import {
  generateContentKey, sealPayload, openPayload,
  wrapContentKey, unwrapContentKey, recoverSignerPubKey,
  fnv1a32, shareIndex, inShare, groupShare, SHARE_MOD, pubKeyToAddress,
} from './sealed';
import { shouldHold, communityScopePending } from './share';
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
  async byAuthor(authorId: string) {
    return [...this.objects.values()].filter((o) => o.data?.authorId === authorId);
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

let view: MemView;
let A: Acct; let B: Acct; let C: Acct;

beforeEach(async () => {
  view = new MemView();
  A = await mkAcct('a'); B = await mkAcct('b'); C = await mkAcct('c');
  view.add(...A.links, ...B.links, ...C.links);
});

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

async function mkPrivateCommunity(owner: Acct, id = 'pc1') {
  const c = await sign(owner, { type: 'community', id, name: id, visibility: 'private', ownerId: owner.accountId });
  put(c);
  const j = await sign(owner, { type: 'membership', id: `${id}|${owner.accountId}`, communityId: id, accountId: owner.accountId, status: 'joined' });
  put(j);
  return c;
}

const WRAP = { accountId: 'x', ephPub: 'aa'.repeat(65), wrapNonce: 'bb'.repeat(24), wrappedKey: 'cc'.repeat(48) };
const keyData = (communityId: string, seq: number, epoch: number, wraps: any[] = [WRAP]) =>
  ({ type: 'community-key', id: `${communityId}|${seq}`, communityId, seq, epoch, wraps });

async function mkKey(owner: Acct, communityId = 'pc1', seq = 0, epoch = 1) {
  const k = await sign(owner, keyData(communityId, seq, epoch));
  put(k);
  return k;
}

const envData = (communityId: string, seq: number, epoch: number, over: Record<string, any> = {}) =>
  ({ type: 'private-envelope', id: `${communityId}|${seq}`, communityId, seq, epoch, nonce: 'ab'.repeat(24), ciphertext: 'cd'.repeat(40), ...over });

describe('community-key validator', () => {
  it('accepts the owner-signed seq 0 key and rejects non-owners', async () => {
    await mkPrivateCommunity(A);
    const k = await sign(A, keyData('pc1', 0, 1));
    await ok(k);
    const forged = await sign(B, keyData('pc1', 1, 1));
    await bad(forged, 'not-owner');
  });

  it('requires contiguous seq and non-decreasing epoch', async () => {
    await mkPrivateCommunity(A);
    await mkKey(A);
    const gap = await sign(A, keyData('pc1', 3, 1));
    await bad(gap, 'bad-seq-order');
    await mkKey(A, 'pc1', 1, 2);
    const regressed = await sign(A, keyData('pc1', 2, 1));
    await bad(regressed, 'epoch-regression');
    const next = await sign(A, keyData('pc1', 2, 2));
    await ok(next);
  });

  it('rejects a conflicting version at the same id and malformed wraps', async () => {
    await mkPrivateCommunity(A);
    await mkKey(A);
    // Same-author same-seq re-write resolves canonically: refused
    // unless its cid undercuts the held one — the surviving wrap is
    // the lowest-cid record on every replica.
    const held0 = (await view.versions('community-key', 'pc1|0'))[0];
    const alt = await sign(A, keyData('pc1', 0, 1, [{ ...WRAP, wrappedKey: 'dd'.repeat(48) }]));
    const altV = await validateRecord(alt, view);
    expect(altV.ok ?? false).toBe(alt.cid < held0.cid);
    if (!altV.ok) expect((altV as { reason?: string }).reason).toBe('conflicting-version');
    const malformed = await sign(A, keyData('pc1', 1, 1, [{ accountId: 'x' }]));
    await bad(malformed, 'bad-wraps');
  });

  it('retries when the community is not held', async () => {
    const k = await sign(A, keyData('nope', 0, 1));
    await bad(k, 'missing-community');
  });
});

describe('private-envelope validator', () => {
  it('accepts a well-formed envelope at a held epoch; retries on missing/future key', async () => {
    await mkPrivateCommunity(A);
    const env = await sign(A, envData('pc1', 0, 1));
    await bad(env, 'missing-key');
    await mkKey(A);
    await ok(env);
    const future = await sign(A, envData('pc1', 1, 9));
    await bad(future, 'future-epoch');
  });

  it('accepts envelopes under an older still-held epoch; rejects unknown epoch', async () => {
    await mkPrivateCommunity(A);
    await mkKey(A, 'pc1', 0, 1);
    await mkKey(A, 'pc1', 1, 2);
    const old = await sign(A, envData('pc1', 0, 1));
    await ok(old);
    const unknown = await sign(A, envData('pc1', 1, 3));
    await bad(unknown, 'future-epoch');
  });

  it('requires a private community, shape, and immutability', async () => {
    const pub = await sign(A, { type: 'community', id: 'pub1', name: 'p', visibility: 'public', ownerId: A.accountId });
    put(pub);
    await mkKey(A, 'pub1' as any).catch(() => {}); // no key needed for the check below
    const e1 = await sign(A, envData('pub1', 0, 1));
    await bad(e1, 'not-private');

    await mkPrivateCommunity(A);
    await mkKey(A);
    const badNonce = await sign(A, envData('pc1', 0, 1, { nonce: 'zz' }));
    await bad(badNonce, 'bad-nonce');
    const badCt = await sign(A, envData('pc1', 0, 1, { ciphertext: 'x' }));
    await bad(badCt, 'bad-ciphertext');
    const env = await sign(A, envData('pc1', 0, 1));
    await ok(env);
    const clash = await sign(A, envData('pc1', 0, 1, { ciphertext: 'ef'.repeat(40) }));
    put(env);
    await bad(clash, 'conflicting-envelope');
  });
});

describe('envelope crypto (seal/open, wrap/unwrap)', () => {
  it('seals a record and opens it with the same content key only', async () => {
    const key = generateContentKey();
    const inner = { type: 'poll', id: 'q1', communityId: 'pc1', title: 'secret lunch' };
    const sealed = sealPayload(key, 'pc1', 1, { d: inner, p: null, v: {}, ts: 123 });
    const opened = openPayload(key, { communityId: 'pc1', epoch: 1, ...sealed });
    expect(opened?.d).toEqual(inner);
    expect(openPayload(generateContentKey(), { communityId: 'pc1', epoch: 1, ...sealed })).toBeNull();
    // AAD: the ciphertext is bound to community+epoch.
    expect(openPayload(key, { communityId: 'pc1', epoch: 2, ...sealed })).toBeNull();
    expect(openPayload(key, { communityId: 'other', epoch: 1, ...sealed })).toBeNull();
    // No plaintext leaks into the sealed fields.
    expect(sealed.ciphertext).not.toContain('secret lunch');
  });

  it('wraps a content key to a device pubkey recovered from a signed record; wrong key cannot unwrap', async () => {
    const rec = await sign(B, { type: 'node-note', id: 'n1', text: 'hi' });
    const pub = await recoverSignerPubKey(rec);
    expect(pub).toMatch(/^0x04[0-9a-fA-F]{128}$/);
    const key = generateContentKey();
    const wrap = wrapContentKey(B.accountId, pub!, key);
    expect(unwrapContentKey(B.device.privateKey, B.accountId, wrap)).toBe(key);
    // C's device key cannot open B's wrap.
    expect(unwrapContentKey(C.device.privateKey, B.accountId, wrap)).toBeNull();
    // The accountId is AAD — a wrap rebound to another member fails.
    expect(unwrapContentKey(B.device.privateKey, 'did:demos:someone-else', wrap)).toBeNull();
  });

  it('recovered pubkey maps to the signer device address', async () => {
    const rec = await sign(A, { type: 'node-note', id: 'n2', text: 'x' });
    const pub = await recoverSignerPubKey(rec);
    expect(pubKeyToAddress(pub!)).toBe(A.device.address);
  });
});

describe('minimal share (D31)', () => {
  it('shareIndex is deterministic from the node did and splits cids', () => {
    const didA = 'did:ethr:0x' + 'a'.repeat(40);
    expect(shareIndex(didA)).toBe(shareIndex(didA.toUpperCase().replace('X', 'x')));
    const idx = shareIndex(didA);
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(idx).toBeLessThan(SHARE_MOD);
    const cids = Array.from({ length: 40 }, (_, i) => `cid-${i}`);
    const mine = cids.filter((c) => inShare(c, idx));
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.length).toBeLessThan(cids.length);
    // Two nodes agree on which records a given index holds.
    expect(mine).toEqual(cids.filter((c) => fnv1a32(c) % SHARE_MOD === idx));
  });

  it('holds exempt + own + member records regardless of share', async () => {
    await mkPrivateCommunity(A, 'pc2');
    const self = { did: 'did:ethr:0x' + 'b'.repeat(40), accountId: B.accountId };
    const link = B.links[0];
    expect(await shouldHold(link, view, self)).toBe(true);
    const ownNote = await sign(B, { type: 'report', id: 'r1', targetType: 'proposal', targetId: 'none' });
    // report references a missing target but shouldHold doesn't validate —
    // own-account records always hold.
    expect(await shouldHold(ownNote, view, self)).toBe(true);
    // B joins A's private community → its envelopes become "member" records.
    const joinB = await sign(B, { type: 'membership', id: `pc2|${B.accountId}`, communityId: 'pc2', accountId: B.accountId, status: 'joined' });
    put(joinB); // held even before validation for this view-level check
    const env = await sign(A, envData('pc2', 0, 1));
    expect(await shouldHold(env, view, self)).toBe(true);
    // A foreign poll in an unrelated public community holds when that
    // group falls in this node's share (ADR 085: shares by group).
    const foreign = await sign(C, { type: 'poll', id: 'fq1', communityId: 'other', title: 'q' });
    expect(await shouldHold(foreign, view, self)).toBe(groupShare('other') === shareIndex(self.did));
    // The share index comes from the network DID when one is given.
    const netSelf = { ...self, shareDid: 'did:ethr:0x' + 'c'.repeat(40) };
    expect(await shouldHold(foreign, view, netSelf)).toBe(groupShare('other') === shareIndex(netSelf.shareDid));
  });

  it('always holds the account-review family and account-targeted reports', async () => {
    const self = { did: 'did:ethr:0x' + 'd'.repeat(40), accountId: A.accountId };
    const idx = shareIndex(self.did);
    // Vary the id until the cid lands outside self's share — these cases
    // must hold even when the share filter would drop them.
    const foreignNotInShare = async (data: Record<string, any>) => {
      for (let i = 0; ; i++) {
        const rec = await sign(C, { ...data, id: `${data.id}-${i}` });
        if (!inShare(rec.cid, idx)) return rec;
      }
    };
    for (const type of ['account-review', 'account-review-response', 'account-review-ballot', 'account-appeal', 'account-removal']) {
      expect(await shouldHold(await foreignNotInShare({ type, id: `hold-${type}` }), view, self)).toBe(true);
    }
    // The review validator needs the reporter's report head and every
    // evidence report, so reports on accounts are always held too.
    expect(await shouldHold(await foreignNotInShare({ type: 'report', id: 'hold-ar', targetType: 'account', targetId: 'did:demos:someone' }), view, self)).toBe(true);
    // Reports on ordinary content stay share-filtered.
    expect(await shouldHold(await foreignNotInShare({ type: 'report', id: 'hold-cr', targetType: 'proposal', targetId: 'none' }), view, self)).toBe(false);
  });

  it('a suggestion-response is held by member nodes even outside their share (5c)', async () => {
    // The response carries only suggestionId — communityIdOf must walk
    // suggestion → proposal → community or member nodes share-drop it.
    await mkPrivateCommunity(A, 'pc2');
    const joinB = await sign(B, { type: 'membership', id: `pc2|${B.accountId}`, communityId: 'pc2', accountId: B.accountId, status: 'joined' });
    put(joinB);
    const self = { did: 'did:ethr:0x' + 'f'.repeat(40), accountId: B.accountId };
    const idx = shareIndex(self.did);
    const prop = await sign(A, { type: 'proposal', id: 'pp1', communityId: 'pc2', title: 't' });
    put(prop);
    const sug = await sign(B, { type: 'suggestion', id: 'sg1', proposalId: 'pp1', body: 'x' });
    put(sug);
    // Vary the response id's chain input until its cid is outside B's
    // share — member scoping, not luck, must keep it.
    let resp: SignedObject<any> | undefined;
    for (let i = 0; ; i++) {
      const cand = await sign(A, {
        type: 'suggestion-response', id: `sg1|response`,
        suggestionId: 'sg1', accepted: true, marker: i,
      });
      if (!inShare(cand.cid, idx)) { resp = cand; break; }
    }
    expect(await shouldHold(resp!, view, self)).toBe(true);
  });

  it('always holds poll-key and gpoll-answer regardless of share (ADR 046)', async () => {
    const self = { did: 'did:ethr:0x' + 'e'.repeat(40), accountId: A.accountId };
    const idx = shareIndex(self.did);
    const foreignNotInShare = async (data: Record<string, any>) => {
      for (let i = 0; ; i++) {
        const rec = await sign(C, { ...data, id: `${data.id}-${i}` });
        if (!inShare(rec.cid, idx)) return rec;
      }
    };
    for (const type of ['poll-key', 'gpoll-answer']) {
      expect(await shouldHold(await foreignNotInShare({ type, id: `hold-${type}` }), view, self)).toBe(true);
    }
  });

  it('communityScopePending flags records whose scope parent is not yet held', async () => {
    const self = { did: 'did:ethr:0x' + '0'.repeat(40), accountId: B.accountId };
    // A member ballot whose poll is still inside an undecryptable (or
    // simply not-yet-served) envelope looks unscoped to communityIdOf —
    // skipping it permanently is what stranded a late joiner's ballots.
    const orphanBallot = await sign(C, { type: 'anon-ballot', id: 'ob1', pollId: 'poll:missing' });
    expect(await shouldHold(orphanBallot, view, self)).toBe(inShare(orphanBallot.cid, shareIndex(self.did)));
    expect(await communityScopePending(view, orphanBallot.data)).toBe(true);
    // The other scope references behave the same way.
    expect(await communityScopePending(view, { type: 'vote', proposalId: 'proposal:missing' })).toBe(true);
    expect(await communityScopePending(view, { type: 'anon-ballot', id: 'x', voteKind: 'gpoll', voteId: 'gp:missing' })).toBe(true);
    expect(await communityScopePending(view, { type: 'comment', id: 'c1', targetType: 'proposal', targetId: 'proposal:missing' })).toBe(true);
    // A record whose scope resolves already has a final verdict.
    const pubPoll = await sign(A, { type: 'poll', id: 'poll:pub1', communityId: 'other', title: 'q' });
    put(pubPoll);
    const resolvedBallot = await sign(C, { type: 'anon-ballot', id: 'ob2', pollId: 'poll:pub1' });
    expect(await communityScopePending(view, resolvedBallot.data)).toBe(false);
    // Direct scoping and unscoped records are final too.
    expect(await communityScopePending(view, { type: 'post', id: 'p1', communityId: 'pc-x' })).toBe(false);
    expect(await communityScopePending(view, { type: 'community', id: 'pc-x' })).toBe(false);
    expect(await communityScopePending(view, { type: 'post', id: 'p2', body: 'hi' })).toBe(false);
    // A held suggestion that chains to a missing proposal stays pending.
    const sug = await sign(A, { type: 'suggestion', id: 'sg-m', proposalId: 'proposal:gone', body: 'x' });
    put(sug);
    expect(await communityScopePending(view, { type: 'suggestion-response', id: 'r1', suggestionId: 'sg-m' })).toBe(true);
    // …while a suggestion whose chain resolves is final.
    await mkPrivateCommunity(A, 'pc9');
    const prop = await sign(A, { type: 'proposal', id: 'proposal:ok', communityId: 'pc9', title: 't' });
    put(prop);
    const sug2 = await sign(A, { type: 'suggestion', id: 'sg-ok', proposalId: 'proposal:ok', body: 'x' });
    put(sug2);
    expect(await communityScopePending(view, { type: 'suggestion-response', id: 'r2', suggestionId: 'sg-ok' })).toBe(false);
  });
});

describe('overlapping shares by group (ADR 085)', () => {
  it('keeps every record of a group in the same share, and splits groups across shares', () => {
    const groups = Array.from({ length: 400 }, (_, i) => `g-${i}`);
    const buckets = new Map<number, number>();
    for (const g of groups) buckets.set(groupShare(g), (buckets.get(g === '' ? 0 : groupShare(g)) ?? 0) + 1);
    expect(groupShare('g-1')).toBe(groupShare('g-1'));
    expect(buckets.size).toBe(SHARE_MOD);
    for (const n of buckets.values()) expect(n).toBeGreaterThan(400 / SHARE_MOD / 2);
  });
});
