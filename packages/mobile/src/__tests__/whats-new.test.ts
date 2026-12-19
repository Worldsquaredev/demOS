/** "See what's new" on the phone: recorded at launch, shown on Home after an update only. */
const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => mockStore.get(k) ?? null,
    setItem: async (k: string, v: string) => { mockStore.set(k, v); },
    removeItem: async (k: string) => { mockStore.delete(k); },
  },
}));
let mockHasAccount = false;
jest.mock('../node/account', () => ({ getAccountStatus: async () => ({ hasAccount: mockHasAccount }) }));
let mockVersion: string | null = '0.1.6';
jest.mock('../node/kit', () => ({ currentAppVersion: () => mockVersion }));

import { noteLaunch, whatsNewToShow, closeWhatsNewPill, _resetWhatsNewForTests } from '../node/whats-new';

const relaunch = () => _resetWhatsNewForTests();
beforeEach(() => { mockStore.clear(); relaunch(); mockHasAccount = false; mockVersion = '0.1.6'; });

it('fresh install: no account at launch, no pill after setup', async () => {
  await noteLaunch();
  mockHasAccount = true; // account created during this run
  expect(await whatsNewToShow()).toBeNull();
  relaunch();
  expect(await whatsNewToShow()).toBeNull();
});

it('update from a version without a record: an account at launch shows the pill', async () => {
  mockHasAccount = true;
  await noteLaunch();
  expect(await whatsNewToShow()).toEqual({ version: '0.1.6', url: 'https://demos.us.com/changelog/#0.1.6' });
});

it('closing hides it across launches; the next update shows it again', async () => {
  mockHasAccount = true;
  await noteLaunch();
  await closeWhatsNewPill();
  expect(await whatsNewToShow()).toBeNull();
  relaunch();
  expect(await whatsNewToShow()).toBeNull();
  mockVersion = '0.1.7';
  relaunch();
  expect((await whatsNewToShow())?.version).toBe('0.1.7');
});

it('goes away 7 days after the update', async () => {
  mockHasAccount = true;
  await noteLaunch();
  const later = Date.now() + 7 * 86_400_000 + 1;
  const spy = jest.spyOn(Date, 'now').mockReturnValue(later);
  try { expect(await whatsNewToShow()).toBeNull(); } finally { spy.mockRestore(); }
});
