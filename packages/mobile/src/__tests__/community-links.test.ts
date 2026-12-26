/** Exterior comms links on the phone: proposed, decided, then shown. */
import { createAccount } from '../vendor/core/identity';
import { stagePollId } from '../vendor/core/governance/flow';
import { communityLinks } from '../vendor/core/governance/links';
import { _setUnlockedForTests } from '../node/account';
import { _storage } from '../node/node';
import { view } from '../node/api/common';
import { createCommunity, editProposal, getCommunity, getProposal, proposeLinksChange } from '../node/api';
import { runVotingDuty } from '../node/voting-duty';

jest.mock('@react-native-async-storage/async-storage', () => {
  const mockStore = new Map<string, string>();
  return {
    getItem: async (k: string) => mockStore.get(k) ?? null,
    setItem: async (k: string, v: string) => { mockStore.set(k, v); },
    removeItem: async (k: string) => { mockStore.delete(k); },
    getAllKeys: async () => [...mockStore.keys()],
    multiGet: async (ks: string[]) => ks.map((k) => [k, mockStore.get(k) ?? null]),
    multiSet: async (es: [string, string][]) => { for (const [k, v] of es) mockStore.set(k, v); },
    multiRemove: async (ks: string[]) => { for (const k of ks) mockStore.delete(k); },
  };
});
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));
jest.mock('expo-local-authentication', () => ({ hasHardwareAsync: async () => false, isEnrolledAsync: async () => false }));
jest.mock('../node/tor', () => ({ ensureTor: async () => {}, isOnionOrigin: () => false }));

const SLACK = 'https://maple.slack.com';

beforeAll(async () => {
  jest.spyOn(global, 'setInterval').mockReturnValue(0 as any);
  const account = await createAccount({ label: 'Links fixture', platform: 'android' });
  await _storage.put(account.genesis as any);
  _setUnlockedForTests({ accountId: account.accountId, device: account.device, displayName: 'Links fixture' });
});
afterAll(() => jest.restoreAllMocks());

it('proposes a link change, and shows it only once the group has decided', async () => {
  const { id } = await createCommunity('Maple');
  const proposal = await proposeLinksChange(id, { set: [{ url: SLACK }] });
  expect(proposal.linksChange).toEqual({ set: [{ url: SLACK }] });
  expect(proposal.governed).toBe(false);
  expect((await getProposal(proposal.id)).linksChange).toEqual({ set: [{ url: SLACK }] });

  await runVotingDuty();
  const poll = await view().head('poll', stagePollId(proposal.id, 'consent', 1));
  expect(poll?.data.pollType).toBe('CONSENT');
  expect((await getCommunity(id)).links).toMatchObject({
    links: [], pending: [{ proposalId: proposal.id }],
  });
  expect((await communityLinks(view(), id, Date.now() + 30 * 86_400_000)).links).toEqual([{ url: SLACK }]);
});

it('archives a link proposal whose description is over the ordinary limit', async () => {
  const { id } = await createCommunity('Ash');
  const set = Array.from({ length: 10 }, (_, i) => ({ url: `https://a.example.org/${i}/${'x'.repeat(300)}` }));
  const proposal = await proposeLinksChange(id, { set });
  expect((await view().head('proposal', proposal.id))!.data.description.length).toBeGreaterThan(2000);
  const archived = await editProposal(proposal.id, { title: proposal.title, status: 'archived' });
  expect(archived.status).toBe('archived');
});

it('never offers links to the Global community', async () => {
  await expect(proposeLinksChange('global', { set: [{ url: SLACK }] })).rejects.toThrow();
  expect((await getCommunity('global')).links).toBeUndefined();
});

it('refuses an unsafe address and a change that changes nothing', async () => {
  const { id } = await createCommunity('Elm');
  await expect(proposeLinksChange(id, { set: [{ url: 'javascript:alert(1)' }] })).rejects.toThrow('https');
  await expect(proposeLinksChange(id, { remove: [SLACK] })).rejects.toThrow('would not change');
});
