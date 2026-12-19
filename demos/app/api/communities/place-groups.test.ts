/** @jest-environment node */
// Round three (ADR 079): place groups through the desktop API, on the real
// engine — creation, the fixed advisory rulebook, and the place-claim
// report that lets members review a mislabelled group.
import { getServerSession } from 'next-auth/next';
import { mkTestAccount, asAccount, type TestAccount } from '../../test-utils/accounts';
import { POST as createCommunity } from './route';
import { GET as getCommunity } from './[id]/route';
import { GET as getReports, POST as postReport } from '../reports/route';
import { serverView } from '@/lib/records/server-view';
import { writeRecord } from '@/lib/records/write';
import { placeOf } from '../../../lib/core/records/views';
import { PLACE_RULES } from '../../../lib/core/records/rules';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

let owner: TestAccount, member: TestAccount;
const as = (a: TestAccount) => {
  asAccount(a);
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: a.accountId } });
};
const create = (body: Record<string, unknown>) =>
  createCommunity(new Request('http://x/api/communities', { method: 'POST', body: JSON.stringify(body) }));
const detail = async (id: string) =>
  (await getCommunity(new Request(`http://x/api/communities/${id}`), { params: Promise.resolve({ id }) })).json();
const report = (targetId: string, category: string) => postReport(new Request('http://x/api/reports', {
  method: 'POST', body: JSON.stringify({ targetId, targetType: 'community', category }),
}));

beforeAll(async () => {
  owner = await mkTestAccount('place-owner');
  member = await mkTestAccount('place-member');
}, 120000);

test('creating a place group stores the claim and the fixed rulebook; results are advisory', async () => {
  as(owner);
  const res = await create({ name: 'Springfield Forum', visibility: 'public', place: { name: 'Springfield' } });
  expect(res.status).toBe(201);
  const created = await res.json();
  const head = await serverView.head('community', created.id);
  expect(head?.data.place).toEqual({ name: 'Springfield' });
  expect(head?.data.rules).toEqual(PLACE_RULES);
  const body = await detail(created.id);
  expect(body.place).toMatchObject({ name: 'Springfield', via: 'claim' });
  expect(body.place.notice).toBe(
    'Advisory: this shows the views of members who took part. It does not decide anything for Springfield.');
  expect(body.rules.decisionEffect).toBe('advisory');
  expect(body.growthSuggestions).toEqual([]);
});

test('a place group must be public, and the place must be named', async () => {
  as(owner);
  expect((await create({ name: 'Shelbyville Hidden', visibility: 'private', place: { name: 'Shelbyville' } })).status).toBe(400);
  expect((await create({ name: 'Shelbyville Blank', visibility: 'public', place: { name: ' ' } })).status).toBe(400);
});

test('a member group can be reported for claiming a place; a member report opens the review vote', async () => {
  as(owner);
  const created = await (await create({ name: 'Springfield Residents', visibility: 'public' })).json();
  expect((await detail(created.id)).place).toBeNull();
  as(member);
  await writeRecord({
    type: 'membership', id: `${created.id}|${member.accountId}`, communityId: created.id,
    accountId: member.accountId, status: 'joined',
  });
  // Only 'place-claim' fits a group, and 'place-claim' fits only a group.
  expect((await report(created.id, 'spam')).status).toBe(400);
  const res = await report(created.id, 'place-claim');
  expect(res.status).toBe(201);
  expect((await res.json()).reviewPollId).toBe(`moderation|community|${created.id}`);
  const poll = await serverView.head('poll', `moderation|community|${created.id}`);
  expect(poll?.data.communityId).toBe(created.id);
  expect(poll?.data.title).toBe('Does this group speak for everyone in a place with its own government?');
  expect(poll?.data.anonymous).toBe(false);
  const summary = await (await getReports(new Request(
    `http://x/api/reports?targetId=${created.id}&targetType=community`))).json();
  expect(summary).toMatchObject({ count: 1, reviewOpen: true, place: null });
  // Still a member group until the review closes with For.
  expect(await placeOf(serverView, created.id)).toBeNull();
});

test('a non-member report is public but opens no review', async () => {
  as(owner);
  const created = await (await create({ name: 'Capital City Club', visibility: 'public' })).json();
  as(member);
  const res = await report(created.id, 'place-claim');
  expect(res.status).toBe(201);
  expect((await res.json()).reviewPollId).toBeNull();
  const summary = await (await getReports(new Request(
    `http://x/api/reports?targetId=${created.id}&targetType=community`))).json();
  expect(summary).toMatchObject({ count: 1, reviewPollId: null });
});
