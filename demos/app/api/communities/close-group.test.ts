/** @jest-environment node */
// Owner, 2026-12-21: the creator deletes a group nobody else ever joined;
// a group with members is archived by a two-thirds rule change and then
// accepts nothing new. Through the desktop API on the real engine.
import { getServerSession } from 'next-auth/next';
import { mkTestAccount, asAccount, type TestAccount } from '../../test-utils/accounts';
import { POST as createCommunity, GET as listCommunities } from './route';
import { GET as getCommunity, DELETE as deleteCommunity } from './[id]/route';
import { serverView } from '@/lib/records/server-view';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { communityClosed } from '../../../lib/core/records/closed';
import { ruleChangeThreshold, ARCHIVE_THRESHOLD_PERCENT } from '../../../lib/core/records/rules';
import * as views from '../../../lib/core/records/views';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

let owner: TestAccount, member: TestAccount;
const as = (a: TestAccount) => {
  asAccount(a);
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: a.accountId } });
};
const create = async (name: string) => (await createCommunity(new Request('http://x/api/communities', {
  method: 'POST', body: JSON.stringify({ name, visibility: 'public' }),
}))).json();
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const detail = (id: string) => getCommunity(new Request(`http://x/api/communities/${id}`), params(id));
const del = (id: string) => deleteCommunity(new Request(`http://x/api/communities/${id}`, { method: 'DELETE' }), params(id));
const join = (id: string, a: TestAccount) => writeRecord({
  type: 'membership', id: `${id}|${a.accountId}`, communityId: id, accountId: a.accountId, status: 'joined',
});

beforeAll(async () => {
  owner = await mkTestAccount('close-owner');
  member = await mkTestAccount('close-member');
}, 120000);

test('the creator deletes a group nobody else joined; it is gone and accepts nothing new', async () => {
  as(owner);
  const g = await create('Lab test group to delete');
  expect((await (await detail(g.id)).json()).canDelete).toBe(true);
  expect((await del(g.id)).status).toBe(200);
  expect((await detail(g.id)).status).toBe(404);
  const list = await (await listCommunities()).json();
  expect(JSON.stringify(list)).not.toContain(g.id);
  expect(await communityClosed(serverView, g.id)).toBe('deleted');
  await expect(writeRecord({ type: 'proposal', id: `p-${g.id}`, communityId: g.id, title: 'After deletion', ownerId: owner.accountId, status: 'draft' }))
    .rejects.toMatchObject({ reason: 'community-closed' });
  expect((await del(g.id)).status).toBe(404);
});

test('nobody else may delete it, and not once someone else has joined (even after they left)', async () => {
  as(owner);
  const g = await create('Lab group with a member');
  as(member);
  expect((await del(g.id)).status).toBe(403);
  await join(g.id, member);
  const joined = await serverView.head('membership', `${g.id}|${member.accountId}`);
  await writeRecord({ type: 'membership', id: `${g.id}|${member.accountId}`, communityId: g.id, accountId: member.accountId, status: 'left' }, { previousCid: joined?.cid });
  as(owner);
  expect((await (await detail(g.id)).json()).canDelete).toBe(false);
  const res = await del(g.id);
  expect(res.status).toBe(403);
  expect((await res.json()).error).toBe('has-members');
});

test('archiving needs at least two-thirds, whatever the group set', () => {
  expect(ARCHIVE_THRESHOLD_PERCENT).toBe(67);
  expect(ruleChangeThreshold({ archived: true }, 51)).toBe(67);
  expect(ruleChangeThreshold({ archived: true }, 80)).toBe(80);
  expect(ruleChangeThreshold({ quorumPercent: 10 }, 51)).toBe(51);
});

test('an archived group is read-only, but members can still leave', async () => {
  as(owner);
  const g = await create('Lab group to archive');
  as(member);
  await join(g.id, member);
  as(owner);
  // The two-thirds vote itself is the ordinary rule-change flow (its
  // threshold is tested above); here the adopted result is stubbed.
  await writeRecord({ type: 'proposal', id: `archive-${g.id}`, communityId: g.id, title: 'Archive the group', ownerId: owner.accountId, status: 'published', ruleChange: { archived: true } });
  const real = views.effectiveRules;
  const spy = jest.spyOn(views, 'effectiveRules').mockImplementation(async (v, cid, at) => ({ ...(await real(v, cid, at)), archived: cid === g.id }));
  try {
    expect(await communityClosed(serverView, g.id)).toBe('archived');
    expect((await (await detail(g.id)).json()).closed).toBe('archived');
    await expect(writeRecord({ type: 'proposal', id: `p2-${g.id}`, communityId: g.id, title: 'After archiving', ownerId: owner.accountId, status: 'draft' }))
      .rejects.toBeInstanceOf(RecordRejected);
    as(member);
    const head = await serverView.head('membership', `${g.id}|${member.accountId}`);
    await expect(writeRecord({ type: 'membership', id: `${g.id}|${member.accountId}`, communityId: g.id, accountId: member.accountId, status: 'left' }, { previousCid: head?.cid }))
      .resolves.toBeTruthy();
  } finally { spy.mockRestore(); }
});
