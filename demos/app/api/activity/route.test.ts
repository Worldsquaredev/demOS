import { GET } from './route';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
jest.mock('next-auth/next', () => ({ getServerSession: async () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/hybrid-storage-proposal', () => ({ proposalStorage: { getAll: async () => [] } }));
jest.mock('@/lib/hybrid-storage-poll-vote', () => ({ pollStorage: { getAll: jest.fn() } }));
jest.mock('@/lib/hybrid-storage-social', () => ({
  reportStorage: { getAll: async () => [] }, commentStorage: { getForTarget: async () => [] },
}));
it('derives closing activity only for related open polls within 24 hours', async () => {
  const poll = { id: 'p', title: 'Budget', createdById: 'me', status: 'PUBLISHED', communityId: 'c', endDate: new Date(Date.now() + 3600000).toISOString() };
  (pollStorage.getAll as jest.Mock).mockResolvedValue([
    poll, { ...poll, id: 'unrelated', createdById: 'other' }, { ...poll, id: 'closed', status: 'CLOSED' },
    { ...poll, id: 'past', endDate: new Date(Date.now() - 1000).toISOString() },
    { ...poll, id: 'later', endDate: new Date(Date.now() + 172800000).toISOString() },
  ]);
  const body = await (await GET()).json();
  expect(body.items).toHaveLength(1);
  expect(body.items[0]).toMatchObject({ kind: 'vote-closing', href: '/polls/p', communityId: 'c' });
});
