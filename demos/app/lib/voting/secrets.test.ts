// @jest-environment node
/**
 * The encrypted vote-secrets file must never be overwritten by an
 * update that started while the device was locked: readAll's locked
 * result is not a store, and updateVoteSecrets refuses outright.
 */
import { mkTestAccount, asAccount, type TestAccount } from '../../test-utils/accounts';
import { getVoteSecrets, updateVoteSecrets, secretsUnlocked } from './secrets';

let acct: TestAccount;
const lock = () => { (globalThis as any).__demosStorage.testSigner = {}; };

beforeAll(async () => {
  acct = await mkTestAccount('secrets-lock');
  asAccount(acct);
});

afterEach(() => asAccount(acct));

describe('vote-secrets under a locked device', () => {
  it('an update started while locked refuses instead of wiping the doc', async () => {
    asAccount(acct);
    await updateVoteSecrets('poll', 'sec-lock-1', (cur) => ({
      ...cur,
      panel: { blsSk: 'a', blsPk: 'b', pop: 'c' },
    }));
    expect((await getVoteSecrets('poll', 'sec-lock-1'))?.panel?.blsPk).toBe('b');

    lock();
    expect(secretsUnlocked()).toBe(false);
    // A locked read is "no view", not an empty store.
    expect(await getVoteSecrets('poll', 'sec-lock-1')).toBeNull();
    // The write side can never start from an empty snapshot.
    await expect(
      updateVoteSecrets('poll', 'sec-lock-2', (cur) => cur),
    ).rejects.toThrow('device-locked');

    asAccount(acct);
    // The earlier entry survived the refused update.
    expect((await getVoteSecrets('poll', 'sec-lock-1'))?.panel?.blsPk).toBe('b');
    expect(await getVoteSecrets('poll', 'sec-lock-2')).toBeNull();
  });

  it('an update that begins locked and unlocks mid-flight still cannot wipe the doc', async () => {
    asAccount(acct);
    await updateVoteSecrets('poll', 'sec-race-1', (cur) => ({
      ...cur,
      panel: { blsSk: 'a', blsPk: 'keep', pop: 'c' },
    }));

    // Locked at entry; the device unlocks while the patch runs — the
    // update must refuse (or write nothing), never commit the empty
    // snapshot it read while locked.
    lock();
    await expect(
      updateVoteSecrets('poll', 'sec-race-2', (cur) => {
        asAccount(acct);
        return { ...cur, panel: { blsSk: 'x', blsPk: 'lost', pop: 'y' } };
      }),
    ).rejects.toThrow();

    asAccount(acct);
    expect((await getVoteSecrets('poll', 'sec-race-1'))?.panel?.blsPk).toBe('keep');
    expect(await getVoteSecrets('poll', 'sec-race-2')).toBeNull();
  });
});
