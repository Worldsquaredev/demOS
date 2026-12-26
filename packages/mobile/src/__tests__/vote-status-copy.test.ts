/** After close, only describe what the device can confirm. */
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
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///test/', EncodingType: { Base64: 'base64' },
  getInfoAsync: jest.fn(async () => ({ exists: false })),
  readAsStringAsync: jest.fn(async () => undefined),
  writeAsStringAsync: jest.fn(async () => {}),
  makeDirectoryAsync: jest.fn(async () => {}),
  deleteAsync: jest.fn(async () => {}),
}));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn(async () => {}) }));
jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => false,
  isEnrolledAsync: async () => false,
}));
// Only the pure copy helpers are under test — the nav/graph import
// chain needs no real modules.
jest.mock('../nav', () => ({ useNav: () => ({ navigate: jest.fn(), goBack: jest.fn() }) }));
jest.mock('../ui', () => ({ Card: 'Card', Btn: 'Btn', Txt: 'Txt', Callout: 'Callout', StatusChip: 'StatusChip', Empty: 'Empty', Loading: 'Loading', font: { regular: () => 'r', bold: () => 'b' } }));
jest.mock('../theme', () => ({ useTheme: () => ({}), radius: { lg: 8 }, TOUCH: 44 }));
jest.mock('../screens/poll-controls', () => ({ PollControls: 'PollControls' }));
jest.mock('../screens/elections', () => ({ ElectionManagementCard: 'ElectionManagementCard' }));

import { anonHasVoted, anonStateText, countedVoteText, myVoteChip } from '../screens/vote-body';

const tokens = { received: 0, needed: 3 };

describe('counted vote copy', () => {
  it.each(['waiting-for-relays', 'relaying', 'submitted', 'revealed'] as const)(
    'does not treat %s as proof that an anonymous vote is in the tally',
    state => {
      expect(anonHasVoted({ state, withdrawn: false })).toBe(true);
      const vote = { anonymous: true, myAttributedVote: null };
      expect(countedVoteText('poll', 0, vote)).toBe('0 votes counted');
      expect(countedVoteText('poll', 1, vote)).toBe('1 vote counted');
    },
  );

  it('keeps the personal count for an attributed poll with a counted vote', () => {
    const vote = { anonymous: false, myAttributedVote: true };
    expect(countedVoteText('poll', 0, vote)).toBe('0 votes counted');
    expect(countedVoteText('poll', 1, vote)).toBe('1 vote counted, including yours');
    expect(countedVoteText('election', 2, vote)).toBe('2 ballots counted');
  });
});

describe('a lost voting key', () => {
  it('says plainly this device can no longer vote', () => {
    const line = anonStateText('poll', { state: 'key-lost', tokens });
    expect(line).toMatch(/can no longer vote/);
    expect(line).toMatch(/voting key was lost/);
    expect(line).not.toMatch(/keeps trying/);
    expect(anonStateText('election', { state: 'key-lost', tokens }, true))
      .toMatch(/can no longer vote/);
    expect(myVoteChip({ state: 'key-lost' } as any)).toBe('Key lost');
    // A lost key is never a cast vote.
    expect(myVoteChip({ state: 'key-lost' } as any, true)).toBe('Key lost');
  });
});

describe('anon state copy after voting closes', () => {
  it('reports a missing local token without deciding the outcome', () => {
    for (const kind of ['poll', 'election'] as const) {
      const line = anonStateText(kind, { state: 'awaiting-token', tokens }, 'closed');
      expect(line).toMatch(/does not have your voting token yet/);
      expect(line).toMatch(/can still pick up signatures issued before close/);
      expect(line).not.toMatch(/not counted/);
    }
  });

  it('describes uncertain delivery without promising a count', () => {
    for (const state of ['queued', 'waiting-for-relays', 'relaying'] as const) {
      const line = anonStateText('poll', { state, tokens }, 'closed');
      expect(line).toMatch(/has not confirmed that your ballot was received/);
      expect(line).toMatch(/can still try to deliver/);
      expect(line).not.toMatch(/counted|result can change/);
    }
    expect(anonStateText('election', { state: 'relaying', tokens }, 'closed')).toMatch(/not confirmed/);
  });

  it('shows cancellation instead of ballot progress for a cancelled election', () => {
    for (const state of ['awaiting-token', 'queued', 'waiting-for-relays', 'relaying', 'submitted', 'revealed'] as const) {
      expect(anonStateText('election', { state, tokens }, 'cancelled')).toBe('This election was cancelled.');
      expect(myVoteChip({ anonymous: true, state, tokens, withdrawn: false }, 'cancelled')).toBeNull();
    }
    expect(anonStateText('election', { state: 'none', tokens }, 'cancelled')).toBeNull();
  });

  it('keeps the travelling copy while voting is open', () => {
    expect(anonStateText('poll', { state: 'relaying', tokens })).toMatch(/travelling/);
    expect(anonStateText('poll', { state: 'relaying', tokens }, 'open')).toMatch(/travelling/);
  });

  it('after 30 minutes relaying says plainly it is still trying and when voting closes', () => {
    const end = new Date(Date.now() + 3600_000).toISOString();
    const since = Date.now() - 40 * 60_000;
    const line = anonStateText('poll',
      { state: 'relaying', tokens, relayingSince: since } as any,
      false, false, end)!;
    expect(line).toMatch(/Still trying to deliver your ballot \(since /);
    expect(line).toMatch(/It counts only if it arrives before voting closes at /);
    expect(line).not.toMatch(/travelling/);
    expect(anonStateText('election',
      { state: 'relaying', tokens, relayingSince: since } as any,
      false, false, end)).toMatch(/Still trying/);
    // Under 30 minutes the normal travelling copy stays.
    expect(anonStateText('poll',
      { state: 'relaying', tokens, relayingSince: Date.now() - 10 * 60_000 } as any,
      false, false, end)).toMatch(/travelling/);
    // No em dashes in on-screen copy.
    expect(line).not.toMatch(/—/);
  });

  it('a submitted ballot is still recorded after close', () => {
    expect(anonStateText('poll', { state: 'submitted', tokens }, 'closed')).toMatch(/recorded/);
    expect(anonStateText('poll', { state: 'revealed', tokens }, 'closed')).toMatch(/recorded/);
  });
});

describe('decisions-list chip after voting closes', () => {
  const relaying = { anonymous: true, state: 'relaying', tokens, withdrawn: false } as const;

  it('shows Not confirmed whenever delivery is not confirmed after close', () => {
    expect(myVoteChip({ ...relaying, state: 'awaiting-token' }, 'closed')).toBe('Not confirmed');
    expect(myVoteChip(relaying, 'closed')).toBe('Not confirmed');
    expect(myVoteChip({ ...relaying, state: 'queued' }, 'closed')).toBe('Not confirmed');
    expect(myVoteChip({ ...relaying, state: 'waiting-for-relays' }, 'closed')).toBe('Not confirmed');
  });

  it('keeps the open-vote chips while voting is open', () => {
    expect(myVoteChip(relaying)).toBe('Relaying');
    expect(myVoteChip({ ...relaying, state: 'submitted' }, 'closed')).toBe('Voted');
  });
});

describe('sealed finality: a ballot that never arrived is not counted', () => {
  it('the not-counted state reads honestly, open or closed flag', () => {
    expect(anonStateText('poll', { state: 'not-counted', tokens }, true))
      .toBe('Your ballot was not counted. It did not arrive before voting closed.');
    expect(anonStateText('poll', { state: 'not-counted', tokens }))
      .toMatch(/not counted/);
  });
  it('the chip says Not counted', () => {
    expect(myVoteChip({ state: 'not-counted', tokens, withdrawn: false } as any, true))
      .toBe('Not counted');
  });
  it('while the sealed result is still counting, a travelling ballot is told it counts only if a panel device received it', () => {
    for (const state of ['queued', 'waiting-for-relays', 'relaying'] as const) {
      const line = anonStateText('poll', { state, tokens }, true, true)!;
      expect(line).toMatch(/being counted/);
      expect(line).toMatch(/panel device received it before the close/);
      expect(line).not.toMatch(/not counted/);
      expect(line).not.toMatch(/result can change/);
    }
    expect(anonStateText('election', { state: 'relaying', tokens }, true, true))
      .toMatch(/being counted/);
  });
});
