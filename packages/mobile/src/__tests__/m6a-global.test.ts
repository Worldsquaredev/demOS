/**
 * M6a mobile parity — the virtual global community (ADR 021/040) and
 * per-community mute (ADR 020, AsyncStorage `demos.community-mutes`).
 */
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { createAccount, type DeviceKey } from '../vendor/core/identity';
import { _setUnlockedForTests } from '../node/account';
import { _storage, peerAuthHeaders } from '../node/node';
import { recoverMessageAddress } from 'viem';
import {
  listCommunities, getCommunity, joinCommunity, createProposal,
  activityFeed, getMutedCommunities, setCommunityMuted, ApiError,
  GLOBAL_COMMUNITY_ID,
} from '../node/api';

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
const asAccount = (a: Acct) =>
  _setUnlockedForTests({ device: a.device, accountId: a.accountId, displayName: a.accountId });

let A: Acct;
beforeAll(async () => {
  A = await mkAcct('m6a-alice');
  asAccount(A);
});

it('signs mobile peer proofs for the destination origin and path', async () => {
  const headers = await peerAuthHeaders('https://peer.test/api/storage/sync?afterSeq=5');
  const did = headers['x-demos-node-did'];
  const ts = headers['x-demos-node-timestamp'];
  const signature = headers['x-demos-node-signature'] as `0x${string}`;
  const address = await recoverMessageAddress({ message: `demos-peer-auth:${did}:${ts}:https://peer.test/api/storage/sync`, signature });
  expect(`did:ethr:${address.toLowerCase()}`).toBe(did.toLowerCase());
  const other = await recoverMessageAddress({ message: `demos-peer-auth:${did}:${ts}:https://other.test/api/storage/sync`, signature });
  expect(other.toLowerCase()).not.toBe(address.toLowerCase());
});

describe('virtual global community', () => {
  it('is the first entry of listCommunities, virtual, public, a member', async () => {
    const all = await listCommunities();
    expect(all[0].id).toBe(GLOBAL_COMMUNITY_ID);
    expect(all[0].virtual).toBe(true);
    expect(all[0].public).toBe(true);
    expect(all[0].myRole).toBe('member');
    expect(all[0].name).toBe('Global');
  });

  it('getCommunity returns members = accounts this device has seen', async () => {
    const g = await getCommunity(GLOBAL_COMMUNITY_ID);
    expect(g.members?.map((m) => m.accountId)).toContain(A.accountId);
    expect(g.members?.every((m) => m.role === 'member')).toBe(true);
  });

  it('joining is rejected — membership is implicit', async () => {
    await expect(joinCommunity(GLOBAL_COMMUNITY_ID)).rejects.toMatchObject({
      code: 'rejected', reason: 'global-join-implicit',
    });
  });

  it('a proposal can be created under global without a community record', async () => {
    const p = await createProposal(GLOBAL_COMMUNITY_ID, {
      title: 'A global question', description: '', sections: [],
    });
    expect(p.communityId).toBe(GLOBAL_COMMUNITY_ID);
  });
});

describe('per-community mute (ADR 020)', () => {
  it('round-trips through AsyncStorage and filters the activity feed', async () => {
    expect(await getMutedCommunities()).toEqual([]);
    await setCommunityMuted(GLOBAL_COMMUNITY_ID, true);
    expect(await getMutedCommunities()).toEqual([GLOBAL_COMMUNITY_ID]);
    // The feed computed without error; muted items would be dropped by
    // their communityId (coverage of the filter path itself).
    const items = await activityFeed();
    expect(items.every((i) => i.communityId !== GLOBAL_COMMUNITY_ID)).toBe(true);
    await setCommunityMuted(GLOBAL_COMMUNITY_ID, false);
    expect(await getMutedCommunities()).toEqual([]);
  });
});
