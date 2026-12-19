/** @jest-environment node */
// A candidate's display name is resolved from the nominee's account
// profile on read; the typed name on older nominations is only a
// fallback, so a phone-nominated candidate (no stored name) still has
// a name everywhere on Windows.
import { electionStorage } from './hybrid-storage-election';
import hybridStorage from './hybrid-storage';
import { serverView } from './records/server-view';

jest.mock('./hybrid-storage', () => ({
  __esModule: true,
  default: { query: jest.fn() },
}));
jest.mock('./records/server-view', () => ({
  serverView: { heads: jest.fn(), head: jest.fn() },
}));

const rec = (data: any, cid = `cid-${data.id}`) => ({ cid, data, timestamp: 1, vectorClock: { local: 1 } });

const election = { id: 'e1', type: 'election', title: 'E' };
let candidacies: any[] = [];
let approvals: any[] = [];
let profiles: Record<string, any> = {};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(hybridStorage.query as any).mockImplementation(async (type: string) =>
    type === 'election' ? [rec(election)] : []);
  candidacies = [];
  approvals = [];
  profiles = {};
  jest.mocked(serverView.heads as any).mockImplementation(async (type: string) =>
    type === 'candidacy' ? candidacies : type === 'candidacy-approval' ? approvals : []);
  jest.mocked(serverView.head as any).mockImplementation(async (type: string, id: string) =>
    type === 'profile' ? profiles[id] : undefined);
});

describe('electionStorage candidate names', () => {
  it('resolves a phone-written candidacy (no stored name) from the account profile', async () => {
    candidacies = [rec({ type: 'candidacy', id: 'e1|acct-b', electionId: 'e1', accountId: 'acct-b', statement: 's', status: 'nominated' })];
    profiles['acct-b'] = { data: { name: 'Profile Bob' } };
    const e = await electionStorage.get('e1');
    expect(e?.candidates?.[0]?.name).toBe('Profile Bob');
  });

  it('prefers the profile name over a legacy typed name', async () => {
    candidacies = [rec({ type: 'candidacy', id: 'e1|acct-b', electionId: 'e1', accountId: 'acct-b', name: 'Typed Bob', status: 'nominated' })];
    profiles['acct-b'] = { data: { name: 'Profile Bob' } };
    const e = await electionStorage.get('e1');
    expect(e?.candidates?.[0]?.name).toBe('Profile Bob');
  });

  it('falls back to the typed name, then the account id', async () => {
    candidacies = [
      rec({ type: 'candidacy', id: 'e1|acct-b', electionId: 'e1', accountId: 'acct-b', name: 'Typed Bob', status: 'nominated' }),
      rec({ type: 'candidacy', id: 'e1|acct-c', electionId: 'e1', accountId: 'acct-c', status: 'nominated' }),
    ];
    const e = await electionStorage.get('e1');
    expect(e?.candidates?.find((c: any) => c.id === 'acct-b')?.name).toBe('Typed Bob');
    expect(e?.candidates?.find((c: any) => c.id === 'acct-c')?.name).toBe('acct-c');
  });
});
