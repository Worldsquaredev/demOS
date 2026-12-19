/**
 * ADR 076 mobile proof — the locked phone keeps doing duty: the duty
 * key signs panel/tally records, the split secrets doc stays readable
 * while `choice` remains behind the device key, and a locked voter
 * tick submits the precomputed sealed ballot without the choice.
 */
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { createAccount, type DeviceKey } from '../vendor/core/identity';
import { votePanel, newBallotKey } from '../vendor/core/voting/anon';
import { _setUnlockedForTests } from '../node/account';
import { _storage, ingest } from '../node/node';
import { writeRecord } from '../node/write';
import { nodeView } from '../node/node-view';
import { runVotingDuty, setDutyTimingsForTests, ensureSealedBallot } from '../node/voting-duty';
import {
  getDutyKey, _setDutyKeyForTests, ensureDutyKeyPublished,
  _resetDutyKeyPublishedForTests,
  type DutyKey,
} from '../node/duty-key';
import {
  getVoteSecrets, updateVoteSecrets, secretsUnlocked,
  getDutySecrets, updateDutySecrets,
} from '../node/secrets';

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
jest.mock('../nav', () => ({ useNav: jest.fn() }));
jest.mock('../ui', () => ({}));
jest.mock('../theme', () => ({}));

interface Acct { accountId: string; device: DeviceKey }
async function mkAcct(label: string): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'android' });
  await _storage.put(genesis as unknown as SignedObject<any>);
  return { accountId, device };
}
const asAccount = (a: Acct) =>
  _setUnlockedForTests({ device: a.device, accountId: a.accountId, displayName: a.accountId });
const lock = () => _setUnlockedForTests(null);

const accts: Acct[] = [];

beforeAll(async () => {
  setDutyTimingsForTests({ anonDelayMs: 0, tokenTimeoutMs: 0 });
  for (const l of 'ab') accts.push(await mkAcct(`mdk-${l}`));
  asAccount(accts[0]);
  await writeRecord({ type: 'community', id: 'mdk-com', name: 'mdk-com', visibility: 'public' });
  await writeRecord({
    type: 'membership', id: 'mdk-com|' + accts[0].accountId,
    communityId: 'mdk-com', accountId: accts[0].accountId, status: 'joined',
  });
  asAccount(accts[1]);
  await writeRecord({
    type: 'membership', id: 'mdk-com|' + accts[1].accountId,
    communityId: 'mdk-com', accountId: accts[1].accountId, status: 'joined',
  });
}, 120000);

async function seedAnonPoll(pollId: string) {
  asAccount(accts[0]);
  await writeRecord({
    type: 'poll', id: pollId, title: 'q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'PUBLISHED', communityId: 'mdk-com', anonymous: true,
    eligibleVoterIds: accts.map((a) => a.accountId),
    startDate: new Date(Date.now() - 86400_000).toISOString(),
    endDate: new Date(Date.now() + 86400_000).toISOString(),
  });
  const panel = await votePanel(nodeView(), 'poll', pollId);
  if (!panel) throw new Error('no panel');
  return panel;
}

async function bindAndLock(a: Acct): Promise<DutyKey> {
  asAccount(a);
  _resetDutyKeyPublishedForTests();
  await ensureDutyKeyPublished();
  const dk = await getDutyKey();
  expect(dk).not.toBeNull();
  _setDutyKeyForTests(dk);
  lock();
  expect(secretsUnlocked()).toBe(false);
  return dk!;
}

describe('duty key on a locked phone', () => {
  it('publishes the binding while unlocked and signs panel-key records with it while locked', async () => {
    const pollId = 'mdk-poll-1';
    const panel = await seedAnonPoll(pollId);
    const dk = await bindAndLock(accts[0]);
    const head = await nodeView().head('duty-key', `duty-key|${dk.deviceAddress}`);
    expect(head?.data.dutyAddress).toBe(dk.address);
    expect(head?.publicKey).toBe(dk.deviceAddress);

    expect(panel!.pool).toContain(accts[0].accountId);
    await runVotingDuty();
    const pk = await nodeView().head('panel-key', `poll:${pollId}|${accts[0].accountId}`);
    expect(pk).not.toBeNull();
    expect(pk!.publicKey).toBe(dk.address);
    expect(pk!.data.authorId).toBe(accts[0].accountId);
  }, 120000);

  it('a locked voter tick signs the ballot from the precomputed seal — never touching the choice', async () => {
    const pollId = 'mdk-poll-2';
    await seedAnonPoll(pollId);
    // Everyone's duty once while unlocked: panel keys + binding records.
    for (const a of accts) {
      asAccount(a);
      _setDutyKeyForTests(null);
      _resetDutyKeyPublishedForTests();
      await ensureDutyKeyPublished();
      await runVotingDuty();
    }
    // The voter opens a vote — unlocked: requests publish.
    const voter = accts[1];
    asAccount(voter);
    _setDutyKeyForTests(null);
    const bk = newBallotKey();
    await updateVoteSecrets('poll', pollId, (cur) => {
      cur.voter = {
        ballotPrivKey: bk.privateKey, ballotKey: bk.ballotKey,
        requests: [], issued: [], pending: true,
        choice: { selections: ['o1'] }, ballotCids: [], keyByCid: {}, choiceRev: 1,
      };
      return cur;
    });
    for (let i = 0; i < 5; i++) {
      for (const a of accts) { asAccount(a); _setDutyKeyForTests(null); _resetDutyKeyPublishedForTests(); await runVotingDuty(); }
    }
    const withToken = await getVoteSecrets('poll', pollId);
    expect(withToken?.voter?.token).toBeTruthy();
    // Re-vote to rev 2 — seal while unlocked, then lock: the locked
    // tick must submit the new ballot from `sealed` alone.
    await updateVoteSecrets('poll', pollId, (cur) => {
      cur.voter!.pending = true;
      cur.voter!.choice = { selections: ['o2'] };
      cur.voter!.choiceRev = 2;
      cur.voter!.submitAfter = 0;
      return cur;
    });
    await ensureSealedBallot('poll', pollId); // seal now — no tick, so
    // the ballot is NOT submitted while unlocked.
    const pre = await getVoteSecrets('poll', pollId);
    expect(pre?.voter?.sealed?.forChoiceRev).toBe(2);
    const dk = await getDutyKey();
    _setDutyKeyForTests(dk);
    lock();
    await runVotingDuty();
    const duty = await getDutySecrets('poll', pollId);
    const v = duty!.voter!;
    expect(v.pending).toBe(false);
    expect(v.ballotCids.length).toBeGreaterThan(0);
    const rec = v.outbox![v.outbox!.length - 1].record as any;
    expect(rec.data.type).toBe('anon-ballot');
    expect(rec.data.ciphertext).toBe((pre!.voter!.sealed!.fields as any).ciphertext);
    expect(v.choice).toBeUndefined();
    expect(v.keyByCid).toBeUndefined();
    // The merged view stays out of reach while locked.
    expect(await getVoteSecrets('poll', pollId)).toBeNull();
  }, 120000);
});
