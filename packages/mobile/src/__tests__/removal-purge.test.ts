/** ADR 077 / 080 on the phone: refused on ingest, purged once at start. */
jest.mock('@react-native-async-storage/async-storage', () => {
  const m = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => m.get(k) ?? null,
      setItem: async (k: string, v: string) => { m.set(k, v); },
      removeItem: async (k: string) => { m.delete(k); },
      getAllKeys: async () => [...m.keys()],
      multiRemove: async (ks: string[]) => { for (const k of ks) m.delete(k); },
    },
  };
});
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));
jest.mock('expo-local-authentication', () => ({ hasHardwareAsync: async () => false, isEnrolledAsync: async () => false }));

import { createAccount } from '../vendor/core/identity';
import { CryptoUtilsViem } from '../vendor/hybrid/crypto';
import { GPOLL_RESET_AT } from '../vendor/core/gpolls';
import { _storage, ingest, _runRemovalPurgeForTests } from '../node/node';

const FIXTURE_A = 'did:demos:8ab7822450692b1452f5eb1b5140056806afc2d041fbff1bbd1e7b68d6bcc709';
async function signed(data: Record<string, unknown>, timestamp = Date.now()) {
  const a = await createAccount({ label: `rp-${Math.random()}`, platform: 'android' });
  const toSign = { data: { chainSeq: 0, authorId: a.accountId, ...data }, publicKey: a.device.address, timestamp, vectorClock: {}, previousCid: undefined };
  const cid = await CryptoUtilsViem.generateCID(toSign as never);
  return { ...toSign, cid, signature: await CryptoUtilsViem.signData({ ...toSign, cid } as never, a.device.privateKey) } as any;
}

it('refuses listed test data, retired country groups and pre-restart answers on ingest', async () => {
  expect(await ingest(await signed({ type: 'profile', id: FIXTURE_A, accountId: FIXTURE_A }))).toBe('rejected');
  expect(await ingest(await signed({ type: 'community', id: 'geo:country:ghana' }))).toBe('rejected');
  expect(await ingest(await signed({ type: 'gpoll-answer', id: 'g', pollId: 'gpoll-01' }, GPOLL_RESET_AT - 1))).toBe('rejected');
});

it('purges matching records once and keeps the rest', async () => {
  const bad = await signed({ type: 'pullNote', id: 'rp-bad', targetId: FIXTURE_A });
  const keep = await signed({ type: 'pullNote', id: 'rp-keep' });
  await _storage.put(bad);
  await _storage.put(keep);
  const AS = require('@react-native-async-storage/async-storage').default;
  await AS.removeItem('demos.node.v2.removalPurge');
  expect((await _runRemovalPurgeForTests())?.count).toBeGreaterThanOrEqual(1);
  expect(await _storage.get(bad.cid)).toBeUndefined();
  expect(await _storage.get(keep.cid)).toBeTruthy();
  expect(await _runRemovalPurgeForTests()).toBeNull();
});
