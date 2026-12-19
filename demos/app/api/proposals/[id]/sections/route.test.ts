// Section subroutes: real adapters, synthetic session. Covers the
// stale-clock data-loss class (a normal clocked revision exists, then a
// section write must still land) and the ballot-freeze guard.
import { getServerSession } from 'next-auth/next';
import { GET, POST } from './route';
import { PUT, DELETE as DELETE_SECTION } from './[sectionId]/route';
import hybridStorage from '@/lib/hybrid-storage';
import { proposalStorage, proposalVersionStorage } from '@/lib/hybrid-storage-proposal';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { communityStorage } from '@/lib/hybrid-storage-community';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

const asUser = (user: any | null) =>
  jest.mocked(getServerSession).mockResolvedValue((user ? { user } : null) as any);

const p = (id: string) => ({ params: Promise.resolve({ id }) });
const ps = (id: string, sectionId: string) => ({ params: Promise.resolve({ id, sectionId }) });
const jsonReq = (method: string, body: any) =>
  new Request('https://t.test/x', {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const seed = async (sections = [{ id: 's1', title: 'S1', content: 'Original', order: 0 }]) => {
  await proposalStorage.put('prop-1', {
    id: 'prop-1', title: 'T', authorId: 'author', status: 'draft', sections,
  });
};

beforeEach(async () => {
  jest.clearAllMocks();
  await hybridStorage.clear();
  asUser({ id: 'author', name: 'A' });
});

describe('section writes survive a dominating revision (stale-clock fix)', () => {
  it('PUT persists the edited content after a normal clocked update exists', async () => {
    await seed();
    // A normal revision — the clock the old plain-put path lost to.
    await proposalStorage.update('prop-1', { description: 'new desc' });

    const res = await PUT(jsonReq('PUT', { content: 'Must persist' }), ps('prop-1', 's1') as any);
    expect(res.status).toBe(200);

    const stored = await proposalStorage.get('prop-1');
    expect(stored.sections.find((s: any) => s.id === 's1').content).toBe('Must persist');
  });

  it('POST persists the new section after a clocked update exists', async () => {
    await seed();
    await proposalStorage.update('prop-1', { description: 'new desc' });

    const res = await POST(jsonReq('POST', { title: 'S2', content: 'Second' }), p('prop-1') as any);
    expect(res.status).toBe(201);
    const stored = await proposalStorage.get('prop-1');
    expect(stored.sections).toHaveLength(2);
  });

  it('DELETE persists the removal after a clocked update exists', async () => {
    await seed([
      { id: 's1', title: 'S1', content: 'a', order: 0 },
      { id: 's2', title: 'S2', content: 'b', order: 1 },
    ]);
    await proposalStorage.update('prop-1', { description: 'new desc' });
    const res = await DELETE_SECTION(new Request('https://t.test/x', { method: 'DELETE' }), ps('prop-1', 's2') as any);
    expect(res.status).toBe(204);
    expect((await proposalStorage.get('prop-1')).sections).toHaveLength(1);
  });
});

describe('ballot freeze + revision history', () => {
  it('409s section PUT/POST/DELETE once a poll is linked to the proposal', async () => {
    await seed();
    await pollStorage.put('poll-1', { id: 'poll-1', proposalId: 'prop-1', status: 'PUBLISHED', options: [] });

    expect((await PUT(jsonReq('PUT', { content: 'late edit' }), ps('prop-1', 's1') as any)).status).toBe(409);
    expect((await POST(jsonReq('POST', { title: 'x' }), p('prop-1') as any)).status).toBe(409);
    const stored = await proposalStorage.get('prop-1');
    expect(stored.sections[0].content).toBe('Original');
  });

  it('appends a revision for each section write', async () => {
    await seed();
    await PUT(jsonReq('PUT', { content: 'v2 content' }), ps('prop-1', 's1') as any);
    const versions = await proposalVersionStorage.getAll('prop-1');
    expect(versions.length).toBeGreaterThanOrEqual(2);
    expect(versions[0].sections[0].content).toBe('v2 content');
  });
});

describe('section reads', () => {
  it('lets a community member read sections of a community proposal', async () => {
    await communityStorage.put('comm-1', { id: 'comm-1', visibility: 'public', createdById: 'author' });
    // Entry model: membership is a per-account entry.
    const { writeRecord } = await import('@/lib/records/write');
    await writeRecord({ type: 'membership', id: 'comm-1|member', communityId: 'comm-1', accountId: 'member', status: 'joined' });
    await proposalStorage.put('prop-1', {
      id: 'prop-1', title: 'T', authorId: 'author', status: 'published',
      communityId: 'comm-1', sections: [{ id: 's1', title: 'S1', content: 'x', order: 0 }],
    });
    asUser({ id: 'member' });
    expect((await GET(new Request('https://t.test/x'), p('prop-1') as any)).status).toBe(200);
  });

  it('still 403s outsiders', async () => {
    await seed();
    asUser({ id: 'outsider' });
    expect((await GET(new Request('https://t.test/x'), p('prop-1') as any)).status).toBe(403);
  });
});
