/** @jest-environment node */
/**
 * M3a engine tests: community-log-entry + log-checkpoint validators,
 * log helpers, and revokedAfterLogPosition backdating enforcement.
 */
import { createAccount, addDevice, revokeDevice, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { validateRecord } from './engine';
import { resolveHead } from './heads';
import type { ReplicaView } from './types';
import { logEntries, logHead, logHeads, logPosition, recordLogged, checkpointHash, headsHash } from './logchain';

const DAY = 86400_000;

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

async function sign(acct: Acct, data: Record<string, any>, previousCid?: string, ts?: number, dev?: DeviceKey) {
  const device = dev ?? acct.device;
  const timestamp = ts ?? Date.now();
  const toSign = {
    data: { chainSeq: 0, createdAt: new Date(timestamp).toISOString(), ...data, authorId: acct.accountId },
    publicKey: device.address,
    timestamp,
    vectorClock: {},
    previousCid,
  };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const withCid = { ...toSign, cid };
  const signature = await CryptoUtilsViem.signData(withCid, device.privateKey);
  return { ...withCid, signature } as SignedObject<any>;
}
const put = (o: SignedObject<any>) => view.add(o);
const ok = async (o: SignedObject<any>) => expect(await validateRecord(o, view)).toEqual({ ok: true });
const bad = async (o: SignedObject<any>, reason: string) =>
  expect((await validateRecord(o, view)).ok ? 'OK' : (await validateRecord(o, view)).reason).toBe(reason);

/** Community + owner membership (no log yet — tests build it manually). */
async function mkCommunity(owner: Acct, id = 'c1', visibility: 'public' | 'private' = 'public') {
  const c = await sign(owner, { type: 'community', id, name: id, visibility, ownerId: owner.accountId });
  put(c);
  const j = await sign(owner, { type: 'membership', id: `${id}|${owner.accountId}`, communityId: id, accountId: owner.accountId, status: 'joined' });
  put(j);
  return c;
}
async function mkJoined(acct: Acct, id = 'c1') {
  const j = await sign(acct, { type: 'membership', id: `${id}|${acct.accountId}`, communityId: id, accountId: acct.accountId, status: 'joined' });
  put(j);
  return j;
}
let rand = 0;
const randHex = () => (++rand).toString(16).padStart(16, '0');
/** ADR 038 DAG entry: id `${communityId}|${authorId}|${rand16}`,
 * prevEntryCids = the writer's heads. */
async function mkEntry(acct: Acct, communityId: string, seq: number, prevEntryCids: string[], recordsCids: string[], ts?: number, dev?: DeviceKey, id?: string) {
  return sign(acct, {
    type: 'community-log-entry',
    id: id ?? `${communityId}|${acct.accountId}|${randHex()}`, communityId,
    seq, prevEntryCids: [...prevEntryCids].sort(), recordsCids,
  }, undefined, ts, dev);
}
/** Legacy linear entry (still validates under the old rules). */
async function mkLegacyEntry(acct: Acct, communityId: string, seq: number, prevEntryCid: string | null, recordsCids: string[]) {
  return sign(acct, {
    type: 'community-log-entry', id: `${communityId}|${seq}`, communityId,
    seq, prevEntryCid, recordsCids,
  });
}
/** ADR 038 per-witness LWW checkpoint: `${communityId}|${authorId}`. */
async function mkCheckpoint(acct: Acct, communityId: string, headCids: string[], hash?: string) {
  const heads = [...headCids].sort();
  return sign(acct, {
    type: 'log-checkpoint', id: `${communityId}|${acct.accountId}`, communityId,
    headCids: heads, headsHash: hash ?? (await headsHash(communityId, heads)),
  });
}
async function mkLegacyCheckpoint(acct: Acct, communityId: string, seq: number, entryCid: string, headHash: string) {
  return sign(acct, {
    type: 'log-checkpoint', id: `${communityId}|${seq}|${acct.accountId}`, communityId,
    seq, entryCid, headHash,
  });
}

describe('community-log-entry', () => {
  it('seq 0 only by the community owner; chain then extends', async () => {
    const comm = await mkCommunity(A, 'c1');
    await bad(await mkEntry(B, 'c1', 0, [], [comm.cid]), 'not-owner');
    const e0 = await mkEntry(A, 'c1', 0, [], [comm.cid]);
    await ok(e0); put(e0);
    expect((await logHead(view, 'c1'))?.cid).toBe(e0.cid);
    expect(await logPosition(view, 'c1', comm.cid)).toBe(0);
    expect(await recordLogged(view, 'c1', comm.cid)).toBe(true);
    // a member extends the chain
    await mkJoined(B, 'c1');
    const m = await view.head('membership', `c1|${B.accountId}`);
    const e1 = await mkEntry(B, 'c1', 1, [e0.cid], [m!.cid]);
    await ok(e1); put(e1);
    expect((await logEntries(view, 'c1')).map((e) => e.data.seq)).toEqual([0, 1]);
  });

  it('seq skip retries until the parent arrives', async () => {
    const comm = await mkCommunity(A, 'c1');
    const e0 = await mkEntry(A, 'c1', 0, [], [comm.cid]);
    put(e0);
    // seq 2 arrives before seq 1 — retry-able
    const e1 = await mkEntry(A, 'c1', 1, [e0.cid], []);
    const e2 = await mkEntry(A, 'c1', 2, [e1.cid], []);
    const v = await validateRecord(e2, view);
    expect(v.ok).toBe(false);
    expect(v.retry).toBe(true);
    expect(v.ok ? '' : v.reason).toBe('missing-prev-entry');
    put(e1);
    await ok(e2);
  });

  it('tampered prevEntryCid rejected', async () => {
    const comm = await mkCommunity(A, 'c1');
    const e0 = await mkEntry(A, 'c1', 0, [], [comm.cid]);
    put(e0);
    // an unheld parent retries rather than rejects outright
    const dangling = await mkEntry(A, 'c1', 1, ['bafkrei_fake'], []);
    const dv = await validateRecord(dangling, view);
    expect(dv.ok).toBe(false);
    expect(dv.retry).toBe(true);
    expect(dv.ok ? '' : dv.reason).toBe('missing-prev-entry');
    // a parent that is held but not a same-community log entry
    await bad(await mkEntry(A, 'c1', 1, [comm.cid], []), 'bad-prev-cid');
    // same entry id, different contents → conflict (self-harm only, ids
    // are author-bound so peers can never collide with it)
    const e0b = await mkEntry(A, 'c1', 0, [], ['different'], undefined, undefined, e0.data.id);
    expect(e0b.cid).not.toBe(e0.cid);
    await bad(e0b, 'conflicting-entry');
  });

  it('non-member cannot extend the log', async () => {
    const comm = await mkCommunity(A, 'c1');
    const e0 = await mkEntry(A, 'c1', 0, [], [comm.cid]);
    put(e0);
    await bad(await mkEntry(C, 'c1', 1, [e0.cid], []), 'not-member');
  });

  it('references: banned types, cross-community, revoked-device', async () => {
    const comm = await mkCommunity(A, 'c1');
    await mkCommunity(B, 'c2');
    const e0 = await mkEntry(A, 'c1', 0, [], [comm.cid]);
    put(e0);
    // sigchain-link ref
    await bad(await mkEntry(A, 'c1', 1, [e0.cid], [A.links[0].cid]), 'banned-ref');
    // cross-community ref (held record belongs to c2)
    const p2 = await sign(B, { type: 'proposal', id: 'p2', title: 't', ownerId: B.accountId, communityId: 'c2' });
    put(p2);
    await bad(await mkEntry(A, 'c1', 1, [e0.cid], [p2.cid]), 'cross-community-ref');
    // missing refs are allowed — the entry is a promise to hold them
    await ok(await mkEntry(A, 'c1', 1, [e0.cid], ['bafkrei_not_yet_held']));
    // record signed by a since-revoked device cannot newly enter the log
    const d2 = (await import('../identity')).generateDeviceKey();
    const add = await addDevice(await resolveSigchain(B.links), B.device, { address: d2.address, label: 'x', platform: 'other' });
    const rev = await revokeDevice(await resolveSigchain([...B.links, add]), B.device, d2.address, 2);
    view.add(add, rev);
    const rec = await sign(B, { type: 'tag', id: 'bt', slug: 'bt' }, undefined, undefined, d2);
    // d2 signed at chainSeq 1 — post-add, pre-revocation era
    const rec2 = await sign(B, { ...rec.data, chainSeq: 1 }, undefined, undefined, d2);
    put(rec2);
    await bad(await mkEntry(A, 'c1', 1, [e0.cid], [rec2.cid]), 'revoked-device-ref');
  });
});

describe('log-checkpoint', () => {
  it('witness co-signs held heads; wrong hash / missing entry rejected', async () => {
    const comm = await mkCommunity(A, 'c1');
    const e0 = await mkEntry(A, 'c1', 0, [], [comm.cid]);
    put(e0);
    // any account may witness — B is a member of the network, not of c1
    const cp = await mkCheckpoint(B, 'c1', [e0.cid]);
    await ok(cp); put(cp);
    await bad(await mkCheckpoint(C, 'c1', [e0.cid], 'bafkrei_wrong'), 'hash-mismatch');
    const missing = await mkCheckpoint(C, 'c1', ['bafkrei_wrong']);
    const mv = await validateRecord(missing, view);
    expect(mv.ok).toBe(false);
    expect(mv.retry).toBe(true);
    expect(mv.ok ? '' : mv.reason).toBe('missing-entry');
    // id must name the witness
    const wrongId = await sign(C, {
      type: 'log-checkpoint', id: `c1|${B.accountId}`, communityId: 'c1',
      headCids: [e0.cid], headsHash: await headsHash('c1', [e0.cid]),
    });
    await bad(wrongId, 'entry-id-mismatch');
    // a head from another community is rejected
    await mkCommunity(B, 'c2');
    const comm2 = await view.head('community', 'c2');
    const g2 = await mkEntry(B, 'c2', 0, [], [comm2!.cid]);
    put(g2);
    await bad(await mkCheckpoint(C, 'c1', [g2.cid]), 'entry-mismatch');
  });

  it('a witness\'s newer checkpoint supersedes the older one (LWW)', async () => {
    const comm = await mkCommunity(A, 'c1');
    const e0 = await mkEntry(A, 'c1', 0, [], [comm.cid]);
    put(e0);
    const cp1 = await mkCheckpoint(B, 'c1', [e0.cid]);
    put(cp1);
    const e1 = await mkEntry(A, 'c1', 1, [e0.cid], []);
    put(e1);
    const cp2 = await sign(B, {
      type: 'log-checkpoint', id: `c1|${B.accountId}`, communityId: 'c1',
      headCids: [e1.cid], headsHash: await headsHash('c1', [e1.cid]),
    }, cp1.cid, Date.now() + 1000);
    put(cp2);
    const head = await view.head('log-checkpoint', `c1|${B.accountId}`);
    expect(head!.cid).toBe(cp2.cid);
    expect(head!.data.headCids).toEqual([e1.cid]);
  });
});

describe('ADR 038 DAG semantics', () => {
  it('two members appending at the same depth both validate; logEntries order is deterministic and identical across views', async () => {
    const comm = await mkCommunity(A, 'c1');
    await mkJoined(B, 'c1');
    const e0 = await mkEntry(A, 'c1', 0, [], [comm.cid]);
    put(e0);
    // A and B each observed head e0 and append concurrently
    const e1a = await mkEntry(A, 'c1', 1, [e0.cid], ['rec-a']);
    const e1b = await mkEntry(B, 'c1', 1, [e0.cid], ['rec-b']);
    await ok(e1a); await ok(e1b);
    view.add(e1a, e1b);
    const order1 = (await logEntries(view, 'c1')).map((e) => e.cid);
    // same set, other insertion order → identical order
    const view2 = new MemView();
    view2.add(...A.links, ...B.links, ...C.links);
    for (const o of view.objects.values()) if (o !== e1a && o !== e1b) view2.add(o);
    view2.add(e1b, e1a);
    const order2 = (await logEntries(view2, 'c1')).map((e) => e.cid);
    expect(order2).toEqual(order1);
    // both are heads until a merge arrives
    expect((await logHeads(view, 'c1')).map((e) => e.cid).sort())
      .toEqual([e1a.cid, e1b.cid].sort());
    // a third entry merging both heads
    const e2 = await mkEntry(C, 'c1', 2, [e1a.cid, e1b.cid], []);
    await mkJoined(C, 'c1');
    await ok(e2); put(e2);
    expect((await logHeads(view, 'c1')).map((e) => e.cid)).toEqual([e2.cid]);
  });

  it('a parent from another community is rejected', async () => {
    const comm = await mkCommunity(A, 'c1');
    await mkCommunity(B, 'c2');
    const comm2 = await view.head('community', 'c2');
    const g2 = await mkEntry(B, 'c2', 0, [], [comm2!.cid]);
    put(g2);
    const e0 = await mkEntry(A, 'c1', 0, [], [comm.cid]);
    put(e0);
    await bad(await mkEntry(A, 'c1', 1, [g2.cid], []), 'bad-prev-cid');
  });

  it('a seq that is not 1 + max(parent seqs) is rejected', async () => {
    const comm = await mkCommunity(A, 'c1');
    const e0 = await mkEntry(A, 'c1', 0, [], [comm.cid]);
    put(e0);
    await bad(await mkEntry(A, 'c1', 5, [e0.cid], []), 'bad-seq');
    const bogus = await mkEntry(A, 'c1', 1, [e0.cid], [], undefined, undefined,
      `c1|${A.accountId}|not-hex!!!`);
    await bad(bogus, 'entry-id-mismatch');
  });

  it('legacy linear entries and checkpoints still validate', async () => {
    const comm = await mkCommunity(A, 'c1');
    const e0 = await mkLegacyEntry(A, 'c1', 0, null, [comm.cid]);
    await ok(e0); put(e0);
    const e1 = await mkLegacyEntry(A, 'c1', 1, e0.cid, []);
    await ok(e1); put(e1);
    expect((await logEntries(view, 'c1')).map((e) => e.cid)).toEqual([e0.cid, e1.cid]);
    const cp = await mkLegacyCheckpoint(B, 'c1', 1, e1.cid, await checkpointHash(e1));
    await ok(cp);
    // read path maps legacy parents into prevEntryCids
    expect((await logHead(view, 'c1'))!.cid).toBe(e1.cid);
    const next = await mkEntry(A, 'c1', 2, [e1.cid], []);
    await ok(next);
  });
});

describe('revokedAfterLogPosition', () => {
  it('revoked-device record logged before revocation = valid, after = rejected', async () => {
    const now = Date.now();
    // B's second device, revoked later
    const { generateDeviceKey } = await import('../identity');
    const d2 = generateDeviceKey();
    const add = await addDevice(await resolveSigchain(B.links), B.device, { address: d2.address, label: 'd2', platform: 'other' }, new Date(now));
    // revocation timestamped at now+1000
    const rev = await revokeDevice(await resolveSigchain([...B.links, add]), B.device, d2.address, 2, new Date(now + 1000));
    view.add(add, rev);

    await mkCommunity(A, 'c1');
    await mkJoined(B, 'c1');
    const comm = await view.head('community', 'c1');
    const e0 = await mkEntry(A, 'c1', 0, [], [comm!.cid], now - 10);
    put(e0);
    // poll in c1, B eligible
    const poll = await sign(A, {
      type: 'poll', id: 'pl', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c1', ownerId: A.accountId,
      eligibleVoterIds: [A.accountId, B.accountId],
      startDate: new Date(now - DAY).toISOString(), endDate: new Date(now + DAY).toISOString(),
    }, undefined, now - DAY);
    put(poll);
    // ballot signed by the revoked device at a pre-revocation chainSeq
    const ballot = await sign(B, {
      type: 'ballot', id: `pl|${B.accountId}`, pollId: 'pl',
      selections: ['o1'], receipt: 'r'.repeat(32), chainSeq: 1,
    }, undefined, now, d2);
    // Case 1: logged by an entry created BEFORE the revocation → valid.
    // The record is NOT put() — validation runs as if the entry arrived
    // first (pending order) and the ballot is being judged now.
    const e1 = await mkEntry(A, 'c1', 1, [e0.cid], [ballot.cid], now);
    put(e1);
    await ok(ballot);
    // Case 2: an entry created AFTER the revocation — inject it directly
    // (the entry validator would refuse to build it as 'revoked-device-ref')
    await mkCommunity(A, 'c3');
    const comm3 = await view.head('community', 'c3');
    const e30 = await mkEntry(A, 'c3', 0, [], [comm3!.cid], now - 10);
    put(e30);
    const poll3 = await sign(A, { ...poll.data, id: 'pl3', communityId: 'c3' }, undefined, now - DAY);
    put(poll3);
    const ballot3 = await sign(B, {
      type: 'ballot', id: `pl3|${B.accountId}`, pollId: 'pl3',
      selections: ['o1'], receipt: 'r'.repeat(32), chainSeq: 1,
    }, undefined, now, d2);
    const e31 = await mkEntry(A, 'c3', 1, [e30.cid], [ballot3.cid], now + 5000);
    put(e31); // injected, not validated — entry would be 'revoked-device-ref'
    await bad(ballot3, 'revoked-before-log');
  });
});
