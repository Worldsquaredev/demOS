import { DELETE } from './route';
import { getServerSession } from 'next-auth/next';
import { proposalStorage, proposalVersionStorage } from '@/lib/hybrid-storage-proposal';
import hybridStorage from '@/lib/hybrid-storage';
import { proposalAttachmentStorage, removeAttachmentFile } from '@/lib/proposals/local-attachment-storage';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));
jest.mock('@/lib/hybrid-storage-proposal', () => ({
  serializeProposalMutation: (fn: unknown) => fn,
  proposalStorage: { get: jest.fn(), delete: jest.fn() },
  proposalVersionStorage: { getAll: jest.fn(), delete: jest.fn() },
}));
jest.mock('@/lib/hybrid-storage', () => ({ __esModule: true, default: { query: jest.fn(), delete: jest.fn() } }));
jest.mock('@/lib/proposals/local-attachment-storage', () => ({
  proposalAttachmentStorage: { forProposal: jest.fn(), delete: jest.fn() }, removeAttachmentFile: jest.fn(),
}));
const context = { params: Promise.resolve({ id: 'p' }) };
const request = () => new Request('https://n.test/api/proposals/p', { method: 'DELETE' });

beforeEach(() => {
  jest.clearAllMocks();
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'author' } });
  (proposalStorage.get as jest.Mock).mockResolvedValue({ id: 'p', authorId: 'author' });
  (proposalVersionStorage.getAll as jest.Mock).mockResolvedValue([{ id: 'v1' }, { id: 'v2' }]);
  (proposalAttachmentStorage.forProposal as jest.Mock).mockResolvedValue([{ id: 'a1', proposalId: 'p' }]);
  (hybridStorage.query as jest.Mock).mockImplementation(async (type: string) => [
    { cid: `${type}-old`, data: { proposalId: 'p' } },
    { cid: `${type}-new`, data: { proposalId: 'p' } },
    { cid: `${type}-other`, data: { proposalId: 'other' } },
  ]);
});
it('removes local versions, file + metadata and all entry history, not unrelated entries', async () => {
  expect((await DELETE(request(), context)).status).toBe(204);
  expect(proposalVersionStorage.delete).toHaveBeenCalledWith('v1');
  expect(proposalVersionStorage.delete).toHaveBeenCalledWith('v2');
  expect(removeAttachmentFile).toHaveBeenCalledWith({ id: 'a1', proposalId: 'p' });
  expect(proposalAttachmentStorage.delete).toHaveBeenCalledWith('a1');
  expect(hybridStorage.delete).toHaveBeenCalledTimes(4);
  expect(hybridStorage.delete).not.toHaveBeenCalledWith('second-other');
  expect(proposalStorage.delete).toHaveBeenCalledWith('p');
});
it.each([401, 403, 404])('preserves %i without cascade side effects', async status => {
  if (status === 401) (getServerSession as jest.Mock).mockResolvedValue(null);
  if (status === 403) (proposalStorage.get as jest.Mock).mockResolvedValue({ authorId: 'other' });
  if (status === 404) (proposalStorage.get as jest.Mock).mockResolvedValue(null);
  expect((await DELETE(request(), context)).status).toBe(status);
  expect(proposalVersionStorage.getAll).not.toHaveBeenCalled();
  expect(proposalStorage.delete).not.toHaveBeenCalled();
});
