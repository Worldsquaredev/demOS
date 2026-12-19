// Ballot integrity: duplicate selections, single-choice shape, orphaned
// votes on poll delete, and pagination sanity — real storage adapters.
import { getServerSession } from 'next-auth/next';
import { POST as CREATE, GET as LIST } from './route';
import { DELETE as DELETE_POLL, GET as GET_POLL } from './[id]/route';
import { POST as VOTE } from './[id]/vote/route';
import hybridStorage from '@/lib/hybrid-storage';
import { pollStorage, voteStorage } from '@/lib/hybrid-storage-poll-vote';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1/m2b2.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();


jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/decisions', () => ({ rankedChoice: jest.fn(() => ({ winners: [], tied: [], explanation: '', rounds: [] })) }));

const asUser = (user: any | null) =>
  jest.mocked(getServerSession).mockResolvedValue((user ? { user } : null) as any);

const jsonReq = (url: string, method: string, body?: any) =>
  new Request(url, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const params = (id: string) => ({ params: Promise.resolve({ id }) });

const makePoll = async (overrides: any = {}) => {
  const poll = {
    id: `poll-${Math.random().toString(36).slice(2)}`,
    title: 'P', status: 'PUBLISHED', type: 'MULTIPLE_CHOICE',
    isPublic: true, minSelections: 1, maxSelections: 2,
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
    ],
    createdById: 'creator', createdAt: new Date().toISOString(),
    ...overrides,
  };
  await pollStorage.put(poll.id, poll);
  return poll;
};

beforeEach(async () => {
  jest.clearAllMocks();
  await hybridStorage.clear();
});

describe('vote dedupe', () => {
  it('rejects duplicate option ids instead of double-counting a choice', async () => {
    const poll = await makePoll();
    asUser({ id: 'voter-1' });
    const res = await VOTE(jsonReq('https://t.test/x', 'POST', { optionIds: ['a', 'a'] }), params(poll.id) as any);
    expect(res.status).toBe(400);
    expect(await voteStorage.getAll()).toHaveLength(0);
  });

  it('counts each option once when the ballot is honest', async () => {
    const poll = await makePoll();
    asUser({ id: 'voter-1' });
    const res = await VOTE(jsonReq('https://t.test/x', 'POST', { optionIds: ['a', 'b'] }), params(poll.id) as any);
    expect(res.status).toBe(200);
    const detail = await (await GET_POLL(new Request('https://t.test/x'), params(poll.id) as any)).json();
    expect(detail.options.find((o: any) => o.id === 'a').voteCount).toBe(1);
  });

  it('enforces one option on single-choice ballots even with a lax stored record', async () => {
    const poll = await makePoll({ type: 'SINGLE_CHOICE', minSelections: 1, maxSelections: 2 });
    asUser({ id: 'voter-1' });
    const res = await VOTE(jsonReq('https://t.test/x', 'POST', { optionIds: ['a', 'b'] }), params(poll.id) as any);
    expect(res.status).toBe(400);
  });
});

describe('poll creation shape', () => {
  const base = {
    title: 'Question?', type: 'SINGLE_CHOICE', status: 'DRAFT',
    options: [{ text: 'Yes' }, { text: 'No' }],
  };

  it('rejects a single-choice poll with a multi-selection window', async () => {
    asUser({ id: 'creator' });
    const res = await CREATE(jsonReq('https://t.test/api/polls', 'POST', { ...base, minSelections: 1, maxSelections: 2 }));
    expect(res.status).toBe(400);
  });
});

describe('poll deletion', () => {
  it('removes the poll and every vote cast on it', async () => {
    const poll = await makePoll();
    asUser({ id: 'voter-1' });
    await VOTE(jsonReq('https://t.test/x', 'POST', { optionIds: ['a'] }), params(poll.id) as any);
    expect(await voteStorage.getAll()).toHaveLength(1);

    asUser({ id: 'creator' });
    const res = await DELETE_POLL(new Request('https://t.test/x', { method: 'DELETE' }), params(poll.id) as any);
    expect(res.status).toBe(204);
    expect(await pollStorage.get(poll.id)).toBeNull();
    expect((await voteStorage.getAll()).filter((v: any) => v.pollId === poll.id)).toHaveLength(0);
  });
});

describe('pagination sanity', () => {
  it('rejects nonsense limit/page by falling back to defaults', async () => {
    asUser(null);
    const res = await LIST(new Request('https://t.test/api/polls?limit=0&page=-3'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pagination.page).toBe(1);
    expect(Number.isFinite(body.pagination.totalPages)).toBe(true);
  });
});
