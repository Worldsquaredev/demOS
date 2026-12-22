/** @jest-environment node */
// Your history (owner, 2026-12-21): private, from this device, and only for
// the signed-in account.
import { getServerSession } from 'next-auth/next';
import { mkTestAccount, asAccount, type TestAccount } from '../../test-utils/accounts';
import { POST as createCommunity } from '../communities/route';
import { GET as history } from './route';
import { writeRecord } from '@/lib/records/write';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

let me: TestAccount, other: TestAccount;
const as = (a: TestAccount | null) => {
  if (a) asAccount(a);
  (getServerSession as jest.Mock).mockResolvedValue(a ? { user: { id: a.accountId } } : null);
};

beforeAll(async () => {
  me = await mkTestAccount('history-me');
  other = await mkTestAccount('history-other');
}, 120000);

test('counts what you took part in, by category, and nothing for anyone else', async () => {
  as(me);
  const g = await (await createCommunity(new Request('http://x/api/communities', { method: 'POST', body: JSON.stringify({ name: 'History lab group', visibility: 'public' }) }))).json();
  await writeRecord({ type: 'proposal', id: 'hist-p1', communityId: g.id, title: 'Plant a tree', ownerId: me.accountId, status: 'draft' });
  const body = await (await history()).json();
  expect(body.counts.proposals).toBe(1);
  expect(body.items.find((i: any) => i.key === 'proposal:hist-p1')).toMatchObject({ category: 'proposals', actions: ['wrote'] });

  as(other);
  const theirs = await (await history()).json();
  expect(theirs.items.some((i: any) => i.key === 'proposal:hist-p1')).toBe(false);

  as(null);
  expect((await history()).status).toBe(401);
});
