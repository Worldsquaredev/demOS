/** @jest-environment node */
/**
 * Raced roots seen through envelope projections (lab phone, 2026-12-19).
 * A decrypted projection carries its envelope's cid as `cid` and the sealed
 * record's own cid as `innerCid`. The raced-root rule compared the record
 * being validated (inner cid) against projections' envelope cids, so two
 * raced projections could each "win" and evict the other forever, and a
 * record could clash with its own projection: ~24,000 re-validations a
 * minute and a core held at 100%.
 */
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { validateRecord } from './engine';
import { genesisReplacements, rootCid } from './validators';
import { resolveHead } from './heads';
import type { ReplicaView } from './types';

const NOW = 1_800_000_000_000;

class MemView implements ReplicaView {
  objects: SignedObject<any>[] = [];
  chains = new Map<string, SignedObject<SigchainLinkData>[]>();
  add(...os: SignedObject<any>[]) {
    for (const o of os) {
      this.objects.push(o);
      if (o.data?.type === 'sigchain-link') {
        const a = o.data.accountId;
        this.chains.set(a, [...(this.chains.get(a) ?? []), o]);
      }
    }
  }
  async getByCid(cid: string) { return this.objects.find((o) => o.cid === cid); }
  async versions(type: string, id: string) { return this.objects.filter((o) => o.data?.type === type && o.data?.id === id); }
  async head(type: string, id: string) { return resolveHead(await this.versions(type, id)).head; }
  async heads() { return []; }
  async byAuthor(authorId: string) { return this.objects.filter((o) => o.data?.authorId === authorId); }
  async sigchain(accountId: string) { return resolveSigchain(this.chains.get(accountId) ?? []); }
}

interface Acct { accountId: string; device: DeviceKey }
async function sign(acct: Acct, data: Record<string, any>, ts: number) {
  const toSign = {
    data: { chainSeq: 0, createdAt: new Date(ts).toISOString(), ...data, authorId: acct.accountId },
    publicKey: acct.device.address, timestamp: ts, vectorClock: {}, previousCid: undefined,
  };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const signature = await CryptoUtilsViem.signData({ ...toSign, cid }, acct.device.privateKey);
  return { ...toSign, cid, signature } as SignedObject<any>;
}
/** What a phone's decrypt overlay holds for a sealed record. */
const projection = (inner: SignedObject<any>, envelopeCid: string) =>
  ({ ...inner, cid: envelopeCid, innerCid: inner.cid }) as SignedObject<any>;

let view: MemView; let A: Acct;
beforeEach(async () => {
  view = new MemView();
  const a = await createAccount({ label: 'raced', platform: 'android' });
  view.add(a.genesis);
  A = { accountId: a.accountId, device: a.device };
});

const profile = (name: string, ts: number) => sign(A, { type: 'profile', id: A.accountId, name }, ts);

it('rootCid is the sealed record\'s own cid for a projection, the cid otherwise', async () => {
  const x = await profile('Ann', NOW);
  expect(rootCid(x)).toBe(x.cid);
  expect(rootCid(projection(x, 'bafkreienvelope'))).toBe(x.cid);
});

it('a record never clashes with, or evicts, its own projection', async () => {
  const x = await profile('Ann', NOW);
  view.add(projection(x, 'bafkreizzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz'));
  const v = await validateRecord(x, view, { skipRateLimit: true });
  expect(v.ok).toBe(true);
  expect(genesisReplacements.get(x)).toBeUndefined();
});

it('of two raced projections exactly one wins, decided by the sealed records\' own cids', async () => {
  const x = await profile('Ann', NOW);
  const y = await profile('Ann B', NOW + 1);
  // Envelope cids above both inner cids: comparing inner against envelope
  // cids let BOTH win (the old bug).
  const high = 'bafkreizzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz';
  const viewX = new MemView(); viewX.add(...view.objects, projection(y, high + 'y'));
  const viewY = new MemView(); viewY.add(...view.objects, projection(x, high + 'x'));
  for (const [v, m] of [[viewX, view], [viewY, view]] as const) for (const [k, c] of m.chains) v.chains.set(k, c);
  const xWins = (await validateRecord(x, viewX, { skipRateLimit: true })).ok;
  const yWins = (await validateRecord(y, viewY, { skipRateLimit: true })).ok;
  expect([xWins, yWins].filter(Boolean)).toHaveLength(1);
  expect(xWins).toBe(x.cid < y.cid);
});
