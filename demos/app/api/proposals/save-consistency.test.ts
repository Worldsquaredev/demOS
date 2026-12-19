import { getServerSession } from 'next-auth/next';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();
import { proposalStorage, proposalVersionStorage } from '@/lib/hybrid-storage-proposal';
import { tagStorage } from '@/lib/hybrid-storage-tag';
import { POST } from './route';
import { PUT, GET } from './[id]/route';
jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));
jest.mock('@/lib/hybrid-storage-community', () => ({ communityStorage: { get: jest.fn(), isMember: jest.fn() } }));
jest.mock('@/lib/hybrid-storage-poll-vote', () => ({ pollStorage: { getAll: async () => [] } }));
// Real HybridStorage (jsdom's InMemoryAdapter), proposal/tag adapters, and pickHeads.
let seq = 0;
let owner: string;
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const request = (method: string, body: any) => new Request('http://localhost/api/proposals', { method, body: JSON.stringify(body) });
beforeEach(() => {
  owner = `consistency-owner-${++seq}`;
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: owner } });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());
async function create() {
  const response = await POST(request('POST', { title: 'Before', tags: [`Original${seq}`], sections: [] }));
  expect(response.status).toBe(201);
  return response.json();
}
it('normal create persists association and revision across second reads', async () => {
  const created = await create();
  for (let i = 0; i < 2; i++) {
    const read = await GET(request('GET', undefined), context(created.id));
    expect(read.status).toBe(200);
    expect((await read.json()).tags.map((t: any) => t.name)).toEqual([`Original${seq}`]);
    expect(await proposalVersionStorage.getAll(created.id)).toHaveLength(1);
  }
});
it('failed creation removes proposal, revisions and new tags', async () => {
  let id = '';
  const put = proposalStorage.put.bind(proposalStorage);
  jest.spyOn(proposalStorage, 'put').mockImplementation(async (key, ...args) => { id = key; return put(key, ...args); });
  jest.spyOn(proposalVersionStorage, 'put').mockRejectedValueOnce(new Error('revision failure'));
  expect((await POST(request('POST', { title: 'Rejected', tags: [`Failed${seq}`] }))).status).toBe(500);
  expect((await proposalStorage.getAll()).filter(p => p.authorId === owner)).toEqual([]);
  expect((await GET(request('GET', undefined), context(id))).status).toBe(404);
  expect(await proposalVersionStorage.getAll(id)).toEqual([]);
  expect((await tagStorage.getAll()).some(t => t.name === `Failed${seq}`)).toBe(false);
});
it.each(['revision', 'partial revision', 'partial update'])('%s failure restores original effective head and history', async failure => {
  const before = await create();
  const revisions = await proposalVersionStorage.getAll(before.id);
  if (failure === 'revision') jest.spyOn(proposalVersionStorage, 'put').mockRejectedValueOnce(new Error('revision failure'));
  if (failure === 'partial revision') {
    const put = proposalVersionStorage.put.bind(proposalVersionStorage);
    jest.spyOn(proposalVersionStorage, 'put').mockImplementationOnce(async (...args) => { await put(...args); throw new Error('post-write failure'); });
  }
  if (failure === 'partial update') {
    const update = proposalStorage.update.bind(proposalStorage);
    jest.spyOn(proposalStorage, 'update').mockImplementationOnce(async (...args) => { await update(...args); throw new Error('post-write failure'); });
  }
  expect((await PUT(request('PUT', { title: 'After', content: { after: true }, tags: [`Failed${seq}`] }), context(before.id))).status).toBe(500);
  for (let i = 0; i < 2; i++) {
    const read = await GET(request('GET', undefined), context(before.id));
    const body = await read.json();
    expect({ title: body.title, content: body.content, tagIds: body.tagIds }).toEqual({ title: before.title, content: before.content, tagIds: before.tagIds });
    expect(body.tags.map((t: any) => t.name)).toEqual([`Original${seq}`]);
  }
  expect(await proposalVersionStorage.getAll(before.id)).toEqual(revisions);
  expect((await tagStorage.getAll()).some(t => t.name === `Failed${seq}`)).toBe(false);
});
it('reports rollback failures honestly', async () => {
  jest.spyOn(proposalVersionStorage, 'put').mockRejectedValueOnce(new Error('revision failure'));
  jest.spyOn(proposalStorage, 'delete').mockRejectedValueOnce(new Error('rollback failure'));
  const response = await POST(request('POST', { title: 'Failed recovery', tags: [`Failed${seq}`] }));
  expect(response.status).toBe(500);
  expect(await response.json()).toMatchObject({ rollbackFailed: true, rollbackErrors: ['rollback failure'] });
  expect(console.error).toHaveBeenCalled();
});
