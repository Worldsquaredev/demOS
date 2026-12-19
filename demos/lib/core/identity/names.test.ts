/** @jest-environment node */
/**
 * 5h names: generated fallbacks, collision skeletons, display-time
 * tags, the reserved-name profile rule and the private-only real-name
 * record.
 */
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from './index';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { resolveHead } from '../records/heads';
import type { ReplicaView } from '../records/types';
import { validateRecord } from '../records/engine';
import { generatedName, isGeneratedFormat, nameKey, displayNames } from './names';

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
async function mkAcct(label: string): Promise<Acct> {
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

describe('generatedName / isGeneratedFormat', () => {
  it('is "User " plus the last 5 hex chars, uppercase', () => {
    const id = 'did:demos:0123456789abcdef';
    expect(generatedName(id)).toBe('User BCDEF');
  });
  it('recognises the format case-insensitively with odd spacing', () => {
    expect(isGeneratedFormat('User AB12C')).toBe(true);
    expect(isGeneratedFormat('user  ab12c')).toBe(true);
    expect(isGeneratedFormat('Sam')).toBe(false);
    expect(isGeneratedFormat('User XYZ12')).toBe(false); // non-hex
  });
});

describe('nameKey skeletons', () => {
  it('collapses case and spacing', () => {
    expect(nameKey('Sam')).toBe(nameKey(' sAM '));
    expect(nameKey('Mary Ann')).toBe(nameKey('maryann'));
  });
  it('maps Cyrillic and Greek lookalikes onto Latin', () => {
    expect(nameKey('Sаm')).toBe(nameKey('Sam'));      // Cyrillic а
    expect(nameKey('Αlice')).toBe(nameKey('Alice')); // Greek Α
    expect(nameKey('rоbert')).toBe(nameKey('robert'));
  });
  it('maps 0/o and 1/l/i into one group', () => {
    expect(nameKey('j0e')).toBe(nameKey('joe'));
    expect(nameKey('a1ice')).toBe(nameKey('alice'));
    expect(nameKey('wi11')).toBe(nameKey('wiii'));
  });
  it('strips punctuation', () => {
    expect(nameKey('sam-1')).toBe(nameKey('sam1'));
    expect(nameKey('sam.1')).toBe(nameKey('sam1'));
  });
});

describe('displayNames', () => {
  it('uses the profile nickname, else the generated name', async () => {
    const a = await mkAcct('a'); const b = await mkAcct('b');
    const view = new MemView();
    view.add(await sign(a, { type: 'profile', id: a.accountId, name: 'Sam' }, NOW));
    const names = await displayNames(view, [a.accountId, b.accountId]);
    expect(names.get(a.accountId)).toBe('Sam');
    expect(names.get(b.accountId)).toBe(generatedName(b.accountId));
  });

  it('tags both sides of a collision', async () => {
    const a = await mkAcct('a'); const b = await mkAcct('b');
    const view = new MemView();
    view.add(await sign(a, { type: 'profile', id: a.accountId, name: 'Sam' }, NOW));
    view.add(await sign(b, { type: 'profile', id: b.accountId, name: 'sam' }, NOW));
    const names = await displayNames(view, [a.accountId, b.accountId]);
    const la = names.get(a.accountId)!; const lb = names.get(b.accountId)!;
    expect(la).toMatch(/^Sam · [0-9A-F]{5}$/);
    expect(lb).toMatch(/^sam · [0-9A-F]{5}$/);
    expect(la).not.toBe(lb);
  });

  it('alwaysTag tags even a unique name', async () => {
    const a = await mkAcct('a');
    const view = new MemView();
    view.add(await sign(a, { type: 'profile', id: a.accountId, name: 'Sam' }, NOW));
    const names = await displayNames(view, [a.accountId], { alwaysTag: true });
    expect(names.get(a.accountId)).toMatch(/^Sam · [0-9A-F]{5}$/);
  });

  it('extends tags past 5 chars when the tails collide', async () => {
    const a = await mkAcct('a');
    const view = new MemView();
    // Three ids sharing the last 5 hex chars and no profiles: all three
    // fall back to the same generated "User XXXXX" and the same 5-char
    // id tag, so the tags must extend until they differ.
    const tail = a.accountId.slice(-5);
    const bId = `did:demos:bb${tail}`;
    const cId = `did:demos:cc${tail}`;
    const names = await displayNames(view, [a.accountId, bId, cId]);
    const tags = [a.accountId, bId, cId].map((id) => names.get(id)!.split(' · ')[1]);
    expect(new Set(tags).size).toBe(3);
    // Only the colliding three extended; all of them did.
    for (const t of tags) expect(t.length).toBeGreaterThan(5);
  });
});

describe('validators', () => {
  it('refuses a profile name in the reserved generated format', async () => {
    const a = await mkAcct('a'); const b = await mkAcct('b');
    const view = new MemView();
    view.add(a.genesis, b.genesis);
    // Claiming another account's generated name:
    const stolen = generatedName(b.accountId);
    let v = await validateRecord(await sign(a, {
      type: 'profile', id: a.accountId, name: stolen,
    }, NOW), view);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('reserved-name');
    // Your own generated name is fine:
    v = await validateRecord(await sign(a, {
      type: 'profile', id: a.accountId, name: generatedName(a.accountId),
    }, NOW), view);
    expect(v.ok).toBe(true);
  });

  it('refuses real-name outside a private community', async () => {
    const a = await mkAcct('a');
    const view = new MemView();
    view.add(a.genesis);
    view.add(await sign(a, {
      type: 'community', id: 'pub', name: 'pub', visibility: 'public',
      ownerId: a.accountId,
    }, NOW - 1000));
    view.add(await sign(a, {
      type: 'community', id: 'priv', name: 'priv', visibility: 'private',
      ownerId: a.accountId,
    }, NOW - 1000));
    let v = await validateRecord(await sign(a, {
      type: 'real-name', id: `real-name|pub|${a.accountId}`,
      communityId: 'pub', name: 'Real A',
    }, NOW), view);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('not-private');
    v = await validateRecord(await sign(a, {
      type: 'real-name', id: `real-name|global|${a.accountId}`,
      communityId: 'global', name: 'x',
    }, NOW), view);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('not-private');
    v = await validateRecord(await sign(a, {
      type: 'real-name', id: `real-name|priv|${a.accountId}`,
      communityId: 'priv', name: 'Real A',
    }, NOW), view);
    expect(v.ok).toBe(true);
    // Someone else's id:
    const b = await mkAcct('b');
    view.add(b.genesis);
    v = await validateRecord(await sign(b, {
      type: 'real-name', id: `real-name|priv|${a.accountId}`,
      communityId: 'priv', name: 'Real A',
    }, NOW), view);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('entry-id-mismatch');
  });
});
