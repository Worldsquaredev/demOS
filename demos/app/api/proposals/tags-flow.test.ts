import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();
import { getServerSession } from 'next-auth/next';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { tagStorage } from '@/lib/hybrid-storage-tag';
import { POST as proposalPOST, GET as listGET } from './route';
import { GET as detailGET, PUT as detailPUT } from './[id]/route';
import { GET as tagGET } from '@/api/tags/route';

// Real HybridStorage InMemoryAdapter under jest: proposalStorage and
// tagStorage exercise the actual store/query/pickHeads path — only
// auth, the community/poll edges, and the user directory are stubbed.
jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

let community: any = null;
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: {
    get: jest.fn(async () => community),
    isMember: jest.fn(async () => false),
  },
}));
let polls: any[] = [];
jest.mock('@/lib/hybrid-storage-poll-vote', () => ({
  pollStorage: { getAll: jest.fn(async () => polls) },
}));

const asUser = (userId: string | null) =>
  jest.mocked(getServerSession).mockResolvedValue(
    userId ? ({ user: { id: userId, name: 'Synthetic', email: userId + '@example.invalid' } } as any) : (null as any)
  );
const postReq = (body: unknown) =>
  new Request('http://localhost/api/proposals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const putReq = (id: string, body: unknown) =>
  new Request(`http://localhost/api/proposals/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const getReq = (id: string) => new Request(`http://localhost/api/proposals/${id}`);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const catalogSize = async () => (await tagStorage.getAll()).length;
const catalogNames = async () => (await tagStorage.getAll()).map((t) => t.name);

describe('tags through proposal creation — real adapters', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
    community = null;
    polls = [];
    asUser('author-1');
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('POST with existing tag ids stores tagIds and GET resolves {id,name}', async () => {
    const existing = await tagStorage.findOrCreate('ExistingTag', 'someone-else');
    const res = await proposalPOST(postReq({
      title: 'Tagged proposal',
      sections: [{ id: 's1', title: 'S', content: 'x', order: 0 }],
      tags: [{ id: existing!.id }],
    }));
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created.tagIds).toEqual([existing!.id]);

    const read = await detailGET(getReq(created.id), ctx(created.id));
    expect(read.status).toBe(200);
    expect((await read.json()).tags).toEqual([{ id: existing!.id, name: 'ExistingTag' }]);
  });

  it('POST with new names creates, associates, and returns them', async () => {
    const res = await proposalPOST(postReq({
      title: 'New-tag proposal',
      sections: [],
      tags: ['FreshTag', { name: 'OtherTag' }],
    }));
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created.tagIds).toHaveLength(2);

    const read = await detailGET(getReq(created.id), ctx(created.id));
    const names = (await read.json()).tags.map((t: any) => t.name);
    expect(names).toEqual(expect.arrayContaining(['FreshTag', 'OtherTag']));

    // The creation revision carries the tags too.
    const stored = await proposalStorage.get(created.id);
    expect(stored?.tagIds).toEqual(created.tagIds);
  });

  it('duplicate names dedupe to one catalog record and one tagId', async () => {
    const res = await proposalPOST(postReq({ title: 'Dedup', tags: ['Budget', 'budget', 'BUDGET'] }));
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created.tagIds).toEqual(['budget']);
    expect((await tagStorage.getAll()).filter((t) => t.slug === 'budget')).toHaveLength(1);
  });

  it('invalid tag input → 400 with no proposal and no catalog writes', async () => {
    const before = await catalogSize();
    const res = await proposalPOST(postReq({ title: 'Bad', tags: ['ValidFirst', ''] }));
    expect(res.status).toBe(400);
    expect(await catalogSize()).toBe(before);
    const list = await listGET();
    expect((await list.json()).some((p: any) => p.title === 'Bad')).toBe(false);
  });

  it('nonmember community create → 403 with nothing created', async () => {
    community = { id: 'comm-1', memberIds: ['someone-else'], createdById: 'someone-else' };
    const before = await catalogSize();
    const res = await proposalPOST(postReq({ title: 'Outsider', communityId: 'comm-1', tags: ['ShouldNotExist'] }));
    expect(res.status).toBe(403);
    expect(await catalogSize()).toBe(before);
  });

  it('frozen proposal PUT → 409 AND catalog unchanged', async () => {
    const res = await proposalPOST(postReq({ title: 'FreezeMe', tags: [] }));
    const { id } = await res.json();
    polls = [{ id: 'poll-1', proposalId: id }];
    const before = await catalogSize();
    const put = await detailPUT(putReq(id, { tags: ['FrozenTag'] }), ctx(id));
    expect(put.status).toBe(409);
    expect(await catalogSize()).toBe(before);
    expect(await catalogNames()).not.toContain('FrozenTag');
  });

  it.each([
    ['PUT', async (id: string) => detailPUT(putReq(id, { tags: ['KeptValid', { name: 7 }] }), ctx(id))],
    ['POST', async () => proposalPOST(postReq({ title: 'X', tags: ['KeptValid', { name: 7 }] }))],
  ])('%s [valid-name, invalid-item] → 400 AND no new catalog records', async (_kind, call) => {
    const res = await proposalPOST(postReq({ title: 'Base' }));
    const { id } = await res.json();
    const before = await catalogSize();
    expect((await call(id)).status).toBe(400);
    expect(await catalogSize()).toBe(before);
    expect(await catalogNames()).not.toContain('KeptValid');
  });

  it('a storage failure mid-commit rolls back the tags it created', async () => {
    const res = await proposalPOST(postReq({ title: 'RollbackBase' }));
    const { id } = await res.json();
    const before = await catalogNames();

    // Fail the second create — the first has already been committed.
    const original = tagStorage.create.bind(tagStorage);
    let calls = 0;
    jest.spyOn(tagStorage, 'create').mockImplementation(async (name: string, by: string, token?: string) => {
      calls += 1;
      if (calls === 2) throw new Error('injected storage failure');
      return original(name, by, token);
    });

    const put = await detailPUT(putReq(id, { tags: ['RolledBackA', 'RolledBackB'] }), ctx(id));
    expect(put.status).toBe(500);
    // No orphans: the first tag was rolled back, the second never wrote.
    expect(await catalogNames()).toEqual(before);
  });

  it('legitimate PUT tag save still works end to end', async () => {
    const res = await proposalPOST(postReq({ title: 'Base' }));
    const { id } = await res.json();
    const put = await detailPUT(putReq(id, { tags: ['Budget', 'budget', { name: 'Transit' }] }), ctx(id));
    expect(put.status).toBe(200);
    const read = await detailGET(getReq(id), ctx(id));
    expect((await read.json()).tags.map((t: any) => t.name)).toEqual(['Budget', 'Transit']);
  });

  it('tag catalog endpoint still lists created tags', async () => {
    await tagStorage.findOrCreate('CatalogProbe', 'author-1');
    const res = await tagGET();
    expect(res.status).toBe(200);
    expect((await res.json()).some((t: any) => t.name === 'CatalogProbe')).toBe(true);
  });
});
