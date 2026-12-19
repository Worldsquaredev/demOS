/**
 * Mobile ingest fails closed: when the shared validator throws for an
 * engine-known record type, the record is refused as retryable
 * ('unauthorized') and never stored unverified.
 */
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { createAccount, type DeviceKey } from '../vendor/core/identity';
import * as engine from '../vendor/core/records/engine';
import { _setUnlockedForTests } from '../node/account';
import { _storage, ingest } from '../node/node';
import { nodeView } from '../node/node-view';
import { createProposal } from '../node/api';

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
      __map: m,
    },
  };
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => false,
  isEnrolledAsync: async () => false,
}));

interface Acct { accountId: string; device: DeviceKey }
async function mkAcct(label: string): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'android' });
  await _storage.put(genesis as unknown as SignedObject<any>);
  return { accountId, device };
}

describe('mobile ingest fails closed on a throwing validator', () => {
  it('refuses an engine-known record as retryable and stores nothing', async () => {
    const A = await mkAcct('fc-alice');
    _setUnlockedForTests({ device: A.device, accountId: A.accountId, displayName: 'A' });
    const p = await createProposal('global', {
      title: 'Fail closed', sections: [{ title: 's', content: 'c' }], status: 'published',
    });
    const rec = (await nodeView().head('proposal', p.id))!;
    expect(rec).toBeDefined();
    await _storage.delete(rec.cid);
    expect(await _storage.get(rec.cid)).toBeUndefined();

    const spy = jest.spyOn(engine, 'validateRecord').mockRejectedValue(new Error('boom'));
    try {
      expect(await ingest(rec)).toBe('unauthorized');
      expect(spy).toHaveBeenCalled();
      expect(await _storage.get(rec.cid)).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
    // Once the validator works again the same record is accepted.
    expect(await ingest(rec)).toBe('stored');
  }, 120000);
});
