/** @jest-environment node */
/**
 * M6d engine rules — content-purge shape validation and the honored-set
 * helper (ADR 024, settled ADR 043):
 *   bad id / bad category / unparseable CID / immutable clash / carried
 *   content → rejected; sealed without a member 'illegal' report →
 *   missing-evidence (retriable); sealed with the report → ok;
 *   plaintext purge needs no held target at all; purgedCids honors only
 *   the node's own account.
 */
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { validateRecord } from './engine';
import { resolveHead } from './heads';
import { purgedCids, purgeEntries } from './purge';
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

let view: MemView;
let A: Acct; let B: Acct;
let targetCid: string;

beforeEach(async () => {
  view = new MemView();
  A = await mkAcct('a'); B = await mkAcct('b');
  view.add(...A.links, ...B.links);
  targetCid = await CryptoUtilsViem.generateCID({ fingerprint: 'of-the-target' });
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
  const signature = await CryptoUtilsViem.signData({ ...toSign, cid } as never, acct.device.privateKey);
  return { ...toSign, cid, signature } as SignedObject<any>;
}

const ok = async (o: SignedObject<any>) =>
  expect(await validateRecord(o, view)).toEqual({ ok: true });
const bad = async (o: SignedObject<any>, reason: string) =>
  expect((await validateRecord(o, view)).ok ? 'OK' : (await validateRecord(o, view)).reason).toBe(reason);

const purge = (acct: Acct, over: Record<string, any> = {}) => {
  const targetCid0 = over.targetCid ?? targetCid;
  return sign(acct, {
    type: 'content-purge',
    id: `content-purge|${targetCid0}|${acct.accountId}`,
    targetCid: targetCid0,
    targetType: 'proposal',
    targetId: 'p1',
    category: 'illegal',
    sealed: false,
    ...over,
  });
};

describe('content-purge shape', () => {
  it('accepts a plaintext purge for a target the node never held', async () => {
    await ok(await purge(A));
  });

  it('rejects a mismatched id', async () => {
    await bad(await sign(A, {
      type: 'content-purge', id: 'content-purge|something|else',
      targetCid, targetType: 'proposal', targetId: 'p1',
      category: 'illegal', sealed: false,
    }), 'entry-id-mismatch');
  });

  it('rejects a non-illegal category', async () => {
    await bad(await purge(A, { category: 'spam' }), 'bad-category');
  });

  it('rejects an unparseable targetCid', async () => {
    await bad(await purge(A, { targetCid: 'not-a-cid', id: `content-purge|not-a-cid|${A.accountId}` }), 'bad-cid');
  });

  it('rejects a second version at the same id (immutable)', async () => {
    view.add(await purge(A));
    const p2 = await sign(A, {
      type: 'content-purge', id: `content-purge|${targetCid}|${A.accountId}`,
      targetCid, targetType: 'proposal', targetId: 'p1', category: 'illegal', sealed: false,
      // Distinct timestamp → distinct cid: an identical re-sign is a
      // benign duplicate, not a version clash.
    }, undefined, Date.now() + 1);
    await bad(p2, 'id-exists');
  });

  it('rejects purges that carry content — the record is a fingerprint only', async () => {
    await bad(await purge(A, { body: 'the illegal thing itself' }), 'banned-fields');
    await bad(await purge(A, { title: 're-published title' }), 'banned-fields');
  });

  it('rejects a missing/undefined sealed flag', async () => {
    const p = await purge(A, { sealed: undefined });
    delete p.data.sealed;
    await bad(p, 'bad-sealed');
  });

  it('rejects a malformed target', async () => {
    await bad(await purge(A, { targetId: '' }), 'bad-target');
  });
});

describe('sealed purges need member evidence', () => {
  it('missing-evidence is retriable until an illegal report lands', async () => {
    const p = await purge(A, { sealed: true });
    expect(await validateRecord(p, view)).toEqual({ ok: false, reason: 'missing-evidence', retry: true });

    // A non-illegal report does not satisfy the evidence rule.
    const target = await sign(B, { type: 'proposal', id: 'p1', title: 't', ownerId: B.accountId });
    view.add(target);
    const harmless = await sign(B, {
      type: 'report', id: `proposal|p1|${B.accountId}`,
      targetType: 'proposal', targetId: 'p1', category: 'spam',
    });
    view.add(harmless);
    expect(await validateRecord(p, view)).toEqual({ ok: false, reason: 'missing-evidence', retry: true });

    // An 'illegal' report by ANY member account does.
    const illegal = await sign(B, {
      type: 'report', id: `proposal|p1|${A.accountId}`,
      targetType: 'proposal', targetId: 'p1', category: 'illegal',
    });
    view.add(illegal);
    await ok(p);
  });

  it('plaintext purges need no report and no held target', async () => {
    await ok(await purge(A, { sealed: false }));
  });
});

describe('per-node sovereignty — purgedCids', () => {
  it('honors only the purges authored by the node account', async () => {
    const pa = await purge(A);
    const otherCid = await CryptoUtilsViem.generateCID({ other: 'target' });
    const pb = await sign(B, {
      type: 'content-purge',
      id: `content-purge|${otherCid}|${B.accountId}`,
      targetCid: otherCid, targetType: 'proposal', targetId: 'p2',
      category: 'illegal', sealed: false,
    });
    view.add(pa, pb);

    expect(await purgedCids(view, A.accountId)).toEqual(new Set([targetCid]));
    expect(await purgedCids(view, B.accountId)).toEqual(new Set([otherCid]));
    // An unrelated account honors nothing; a locked node (no account) neither.
    expect((await purgedCids(view, 'did:demos:unrelated')).size).toBe(0);
    expect((await purgedCids(view, undefined)).size).toBe(0);
    // Every purge is visible in the ledger — information, not compulsion.
    expect((await purgeEntries(view)).length).toBe(2);
  });
});
