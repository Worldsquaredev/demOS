/**
 * M4a inclusion tests: logInclusion + countedBallots over real signed
 * records (same harness as logchain.test.ts — no engine calls needed).
 */
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import type { SignedObject } from '../../hybrid/storage/types';
import type { SigchainLinkData } from '../identity/types';
import type { DeviceKey } from '../identity/types';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import { createAccount, resolveSigchain } from '../identity';
import type { ReplicaView } from './types';
import { resolveHead } from './heads';
import { logInclusion, countedBallots } from './inclusion';
import { checkpointHash } from './logchain';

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

let view: MemView;
let A: Acct; let B: Acct; let C: Acct;

beforeEach(async () => {
  view = new MemView();
  A = await mkAcct('a'); B = await mkAcct('b'); C = await mkAcct('c');
  view.add(...A.links, ...B.links, ...C.links);
});

let ts = 0;
async function sign(acct: Acct, data: Record<string, any>, previousCid?: string) {
  const timestamp = ++ts;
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
const put = (...os: SignedObject<any>[]) => view.add(...os);

async function mkCommunity(owner: Acct, id = 'c1') {
  const c = await sign(owner, { type: 'community', id, name: id, visibility: 'public', ownerId: owner.accountId });
  put(c);
  const j = await sign(owner, { type: 'membership', id: `${id}|${owner.accountId}`, communityId: id, accountId: owner.accountId, status: 'joined' });
  put(j);
  return c;
}
async function mkEntry(acct: Acct, communityId: string, seq: number, prevEntryCid: string | null, recordsCids: string[]) {
  return sign(acct, {
    type: 'community-log-entry', id: `${communityId}|${seq}`, communityId,
    seq, prevEntryCid, recordsCids,
  });
}
async function mkCheckpoint(acct: Acct, communityId: string, seq: number, entry: SignedObject<any>, headHash?: string) {
  return sign(acct, {
    type: 'log-checkpoint', id: `${communityId}|${seq}|${acct.accountId}`, communityId,
    seq, entryCid: entry.cid, headHash: headHash ?? (await checkpointHash(entry)),
  });
}
async function mkBallot(acct: Acct, pollId: string, selections: string[], previousCid?: string, extra: any = {}) {
  return sign(acct, {
    type: 'ballot', id: `${pollId}|${acct.accountId}`, pollId, selections, ...extra,
  }, previousCid);
}

describe('logInclusion', () => {
  it('logged ballot → seq/entryCid, chainValid, checkpoints counted', async () => {
    const comm = await mkCommunity(A, 'c1');
    const poll = await sign(A, { type: 'poll', id: 'p1', communityId: 'c1', status: 'PUBLISHED' });
    const ballot = await mkBallot(B, 'p1', ['o1']);
    put(poll, ballot);
    const e0 = await mkEntry(A, 'c1', 0, null, [comm.cid]);
    const e1 = await mkEntry(A, 'c1', 1, e0.cid, [poll.cid]);
    const e2 = await mkEntry(B, 'c1', 2, e1.cid, [ballot.cid]);
    put(e0, e1, e2);
    // own-author checkpoint on seq 2 + another account's on seq 1
    put(await mkCheckpoint(B, 'c1', 2, e2));
    put(await mkCheckpoint(C, 'c1', 2, e2));
    const inc = await logInclusion(view, 'c1', ballot.cid);
    expect(inc).not.toBeNull();
    expect(inc!.seq).toBe(2);
    expect(inc!.entryCid).toBe(e2.cid);
    expect(inc!.chainValid).toBe(true);
    expect(new Set(inc!.witnesses)).toEqual(new Set([B.accountId, C.accountId]));
  });

  it('a checkpoint at a later seq covers an earlier position', async () => {
    const comm = await mkCommunity(A, 'c1');
    const ballot = await mkBallot(B, 'p1', ['o1']);
    put(ballot);
    const e0 = await mkEntry(A, 'c1', 0, null, [comm.cid]);
    const e1 = await mkEntry(A, 'c1', 1, e0.cid, [ballot.cid]);
    const e2 = await mkEntry(A, 'c1', 2, e1.cid, ['unrelated']);
    put(e0, e1, e2);
    put(await mkCheckpoint(C, 'c1', 2, e2));
    const inc = await logInclusion(view, 'c1', ballot.cid);
    expect(inc!.seq).toBe(1);
    expect(inc!.witnesses).toEqual([C.accountId]);
  });

  it('broken prevEntryCid → chainValid false, witnesses beyond the break excluded', async () => {
    const comm = await mkCommunity(A, 'c1');
    const ballot = await mkBallot(B, 'p1', ['o1']);
    put(ballot);
    const e0 = await mkEntry(A, 'c1', 0, null, [comm.cid]);
    const e1 = await mkEntry(A, 'c1', 1, e0.cid, [ballot.cid]);
    // seq 2 chains to a bogus previous cid.
    const e2 = await mkEntry(A, 'c1', 2, 'bogus-cid', ['x']);
    put(e0, e1, e2);
    put(await mkCheckpoint(C, 'c1', 1, e1)); // before the break: counts
    put(await mkCheckpoint(A, 'c1', 2, e2)); // beyond the break: excluded
    const inc = await logInclusion(view, 'c1', ballot.cid);
    expect(inc!.seq).toBe(1);
    expect(inc!.chainValid).toBe(false);
    expect(inc!.witnesses).toEqual([C.accountId]);
  });

  it('checkpoints with a wrong entryCid or headHash are not counted', async () => {
    const comm = await mkCommunity(A, 'c1');
    const ballot = await mkBallot(B, 'p1', ['o1']);
    put(ballot);
    const e0 = await mkEntry(A, 'c1', 0, null, [comm.cid]);
    const e1 = await mkEntry(A, 'c1', 1, e0.cid, [ballot.cid]);
    put(e0, e1);
    put(await mkCheckpoint(C, 'c1', 1, e0)); // wrong entryCid
    put(await mkCheckpoint(B, 'c1', 1, e1, 'bogus-hash')); // wrong headHash
    const inc = await logInclusion(view, 'c1', ballot.cid);
    expect(inc!.chainValid).toBe(true);
    expect(inc!.witnesses).toEqual([]);
  });

  it('unlogged record → null', async () => {
    await mkCommunity(A, 'c1');
    const ballot = await mkBallot(B, 'p1', ['o1']);
    put(ballot);
    expect(await logInclusion(view, 'c1', ballot.cid)).toBeNull();
  });
});

describe('countedBallots', () => {
  async function setup() {
    const comm = await mkCommunity(A, 'c1');
    const poll = await sign(A, { type: 'poll', id: 'p1', communityId: 'c1', status: 'PUBLISHED' });
    put(poll);
    const e0 = await mkEntry(A, 'c1', 0, null, [comm.cid]);
    put(e0);
    return { comm, poll, e0 };
  }

  it('a changed vote counts only the new cid; withdrawn excluded', async () => {
    const { e0 } = await setup();
    const b1 = await mkBallot(B, 'p1', ['o1']);
    const b2 = await mkBallot(B, 'p1', ['o2'], b1.cid);
    put(b1, b2);
    let { counted } = await countedBallots(view, 'poll', 'p1');
    expect(counted.map((c) => c.cid)).toEqual([b2.cid]);

    const e1 = await mkEntry(A, 'c1', 1, e0.cid, [b2.cid]);
    put(e1);
    ({ counted } = await countedBallots(view, 'poll', 'p1'));
    expect(counted[0].logSeq).toBe(1);

    // A withdrawal is a retractive version: it only takes effect once
    // it is itself logged (M3a effective-status).
    const w = await mkBallot(B, 'p1', [], b2.cid, { withdrawn: true });
    put(w);
    ({ counted } = await countedBallots(view, 'poll', 'p1'));
    expect(counted.map((c) => c.cid)).toEqual([b2.cid]);
    const e2 = await mkEntry(A, 'c1', 2, e1.cid, [w.cid]);
    put(e2);
    ({ counted } = await countedBallots(view, 'poll', 'p1'));
    expect(counted).toEqual([]);
  });

  it('digest is independent of insertion order', async () => {
    const { poll } = await setup();
    const b1 = await mkBallot(B, 'p1', ['o1']);
    const b2 = await mkBallot(C, 'p1', ['o2']);
    put(b1, b2);
    const d1 = (await countedBallots(view, 'poll', 'p1')).digest;

    // A fresh view holding the same objects in the other order.
    const view2 = new MemView();
    view2.add(...A.links, ...B.links, ...C.links);
    for (const o of view.objects.values()) if (o !== b1 && o !== b2) view2.add(o);
    view2.add(b2, b1);
    const d2 = (await countedBallots(view2, 'poll', 'p1')).digest;
    expect(d1).toBe(d2);
    expect(d1).toBe(bytesToHex(sha256([b1.cid, b2.cid].sort().join('\n'))));
  });

  it('empty → digest of the empty string', async () => {
    await setup();
    const { counted, digest } = await countedBallots(view, 'poll', 'p1');
    expect(counted).toEqual([]);
    expect(digest).toBe(bytesToHex(sha256('')));
  });
});
