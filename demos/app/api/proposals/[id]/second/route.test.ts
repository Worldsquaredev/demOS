import { describe, it, expect, beforeEach, jest } from '@jest/globals';
jest.mock('@/lib/records/write', () => require('@/test-utils/records-mocks').writeModule);
jest.mock('@/lib/records/entries', () => require('@/test-utils/records-mocks').entriesModule);
jest.mock('@/lib/records/server-view', () => require('@/test-utils/records-mocks').serverViewModule);
jest.mock('@/lib/records/governance', () => require('@/test-utils/records-mocks').governanceModule);
import { getServerSession } from 'next-auth/next';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { POST } from './route';
import { seed } from '@/test-utils/records-mocks';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

let proposal: any = null;
let community: any = null;
let polls: any[] = [];

jest.mock('@/lib/hybrid-storage-proposal', () => ({
  proposalStorage: {
    get: jest.fn(async () => proposal),
    update: jest.fn(async (_id: string, fields: any) => ({ ...proposal, ...fields })),
  },
}));
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: { get: jest.fn(async () => community) },
}));
jest.mock('@/lib/hybrid-storage-poll-vote', () => ({
  pollStorage: { getAll: jest.fn(async () => polls) },
}));

const params = { params: Promise.resolve({ id: 'prop-1' }) };
const req = () => new Request('https://example.test/api/proposals/prop-1/second', { method: 'POST' });
const asUser = (id: string) => jest.mocked(getServerSession).mockResolvedValue({ user: { id } } as any);

const members = (n: number) => Array.from({ length: n }, (_, i) => `m${i + 1}`);

describe('POST /api/proposals/[id]/second', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    proposal = { id: 'prop-1', authorId: 'author', communityId: 'comm-1', seconds: [] };
    community = { id: 'comm-1', memberIds: members(200), rules: {} };
    seed.memberCount = 200; seed.ruleOverrides = {};
    polls = [];
    asUser('m1');
  });

  it('uses the resolved 2% agenda threshold for a large community', async () => {
    const res = await POST(req() as any, params as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.secondsRequired).toBe(4); // ceil(200 * 2%)
    expect(body.readyForVote).toBe(false);
  });

  it('honors an adopted secondsRequired override', async () => {
    community = { ...community, rules: { secondsRequired: 2 } };
    seed.ruleOverrides = { secondsRequired: 2 };
    proposal.seconds = ['m9'];
    seed.seconds = [{ proposalId: 'prop-1', authorId: 'm9', active: true }];
    const res = await POST(req() as any, params as any);
    const body = await res.json();
    expect(body.secondsRequired).toBe(2);
    expect(body.readyForVote).toBe(true);
  });

  it('freezes seconds once a linked poll exists', async () => {
    polls = [{ id: 'p1', proposalId: 'prop-1' }];
    const res = await POST(req() as any, params as any);
    expect(res.status).toBe(409);
    expect(await res.text()).toBe('This proposal is frozen because voting has opened.');
    expect(jest.mocked(proposalStorage.update)).not.toHaveBeenCalled();
  });

  it('still blocks the author and non-members', async () => {
    asUser('author');
    expect((await POST(req() as any, params as any)).status).toBe(400);
    asUser('outsider');
    expect((await POST(req() as any, params as any)).status).toBe(403);
  });

  it('rejects a collaborator who is not a community member on a linked proposal', async () => {
    proposal.collaborators = [{ userId: 'collab-x', role: 'editor', status: 'accepted' }];
    asUser('collab-x');
    const res = await POST(req() as any, params as any);
    expect(res.status).toBe(403);
    expect(jest.mocked(proposalStorage.update)).not.toHaveBeenCalled();
  });

  it('lets an accepted collaborator second an unlinked proposal, but not a pending invitee', async () => {
    proposal = { ...proposal, communityId: null, collaborators: [
      { userId: 'collab-x', role: 'viewer', status: 'accepted' },
      { userId: 'pending-x', role: 'viewer', status: 'pending' },
    ] };
    asUser('collab-x');
    expect((await POST(req() as any, params as any)).status).toBe(200);

    jest.mocked(proposalStorage.update).mockClear();
    asUser('pending-x');
    expect((await POST(req() as any, params as any)).status).toBe(403);
    expect(jest.mocked(proposalStorage.update)).not.toHaveBeenCalled();
  });

  it('returns the active second entries after toggling', async () => {
    // Entry model: author/nonmember/duplicate seconds can never be
    // written (the engine blocks them), so the view only ever holds
    // valid entries — the route just returns their authors.
    seed.seconds = [{ proposalId: 'prop-1', authorId: 'm2', active: true }];
    const res = await POST(req() as any, params as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.seconds.sort()).toEqual(['m1', 'm2'].sort());
    expect(jest.mocked(require('@/test-utils/records-mocks').writeRecordMock))
      .toHaveBeenCalledWith(
        expect.objectContaining({ type: 'second', id: 'prop-1|m1', active: true }),
        expect.anything(),
      );
  });
});
