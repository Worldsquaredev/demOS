/**
 * Owner, 2026-12-21: once the inviter approves, the invited person becomes a
 * member automatically and is told with a notification. Web links
 * (demos.us.com/join) carry a message that explains them.
 */
const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: {
  getItem: async (k: string) => mockStore.get(k) ?? null,
  setItem: async (k: string, v: string) => { mockStore.set(k, v); },
  removeItem: async (k: string) => { mockStore.delete(k); },
} }));
const mockShow = jest.fn(async (_title: string, _body: string, _id: number) => true);
jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({ showNotification: mockShow }) }));
jest.mock('../node/account', () => ({ getUnlocked: () => ({ accountId: 'did:demos:' + 'a'.repeat(64), displayName: 'Ana' }) }));
const mockNotifyChange = jest.fn();
jest.mock('../node/node', () => ({
  addConnectionLink: async () => {}, notifyChange: () => mockNotifyChange(), onSyncPass: () => {}, peerAuthHeaders: async () => ({}),
}));
const mockCommunities: Record<string, { myRole: string; public: boolean; name: string }> = {};
const mockJoin = jest.fn(async (id: string) => { mockCommunities[id].myRole = 'member'; return mockCommunities[id]; });
jest.mock('../node/api/communities', () => ({
  getCommunity: async (id: string) => { if (!mockCommunities[id]) throw new Error('not-found'); return mockCommunities[id]; },
  joinCommunity: (id: string) => mockJoin(id),
}));
jest.mock('../node/tor', () => ({ torStatus: async () => ({ onion: `http://${'d'.repeat(56)}.onion` }), torRequest: async () => ({ ok: false, status: 503 }) }));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { completeApprovedJoins, pendingJoins, redeemInviteLink } = require('../node/invites') as typeof import('../node/invites');
import { encodeInviteLink } from '../vendor/core/records/invite-link';

const O = `http://${'d'.repeat(56)}.onion`;
const KEY = 'demos.invites.joining.v1';
const attempt = (c: string, status: string, t = 'ab'.repeat(16)) => ({ link: { c, n: 'Crew', p: false, t, o: O }, at: 1, status });

beforeEach(() => { mockStore.clear(); mockShow.mockClear(); mockJoin.mockClear(); for (const k of Object.keys(mockCommunities)) delete mockCommunities[k]; });

it('waits while the invite has not arrived, then joins by itself and notifies once', async () => {
  mockStore.set(KEY, JSON.stringify([attempt('g1', 'approved')]));
  await completeApprovedJoins();
  expect(mockJoin).not.toHaveBeenCalled();
  mockCommunities.g1 = { myRole: 'none', public: false, name: 'Crew' };
  await completeApprovedJoins();
  expect(mockJoin).not.toHaveBeenCalled();
  mockCommunities.g1.myRole = 'invited';
  await completeApprovedJoins();
  expect(mockJoin).toHaveBeenCalledWith('g1');
  expect((await pendingJoins())[0].status).toBe('joined');
  expect(mockShow).toHaveBeenCalledTimes(1);
  expect(mockShow.mock.calls[0][0]).toBe("You're now a member of Crew");
  await completeApprovedJoins();
  expect(mockShow).toHaveBeenCalledTimes(1);
});

it('declined, used, expired and pending requests never join', async () => {
  mockCommunities.g2 = { myRole: 'invited', public: false, name: 'Crew' };
  mockStore.set(KEY, JSON.stringify(['declined', 'used', 'expired', 'pending'].map((s, i) => attempt('g2', s, String(i).repeat(32)))));
  await completeApprovedJoins();
  expect(mockJoin).not.toHaveBeenCalled();
  expect(mockShow).not.toHaveBeenCalled();
});

it('a public web link joins as soon as the group is on this phone', async () => {
  const url = `https://demos.us.com/join#${encodeInviteLink({ c: 'g3', n: 'Open', p: true, o: O })}`;
  expect((await redeemInviteLink(url))?.status).toBe('approved');
  mockCommunities.g3 = { myRole: 'none', public: true, name: 'Open' };
  await completeApprovedJoins();
  expect(mockJoin).toHaveBeenCalledWith('g3');
  expect(mockShow.mock.calls[0][0]).toBe("You're now a member of Open");
});
