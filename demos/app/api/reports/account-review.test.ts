/** @jest-environment node */
import { getServerSession } from 'next-auth/next';
import { GET, POST } from './route';
import { mkTestAccount, asAccount, sessionFor, TestAccount } from '@/test-utils/accounts';
import { serverView } from '@/lib/records/server-view';
jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
let reporter: TestAccount; let accused: TestAccount; let member: TestAccount;
const post = (data: any) => POST(new Request('http://localhost/api/reports', { method: 'POST', body: JSON.stringify(data) }));
const state = () => GET(new Request(`http://localhost/api/reports?targetType=account&targetId=${accused.accountId}`)).then(r => r.json());
function actAs(a: TestAccount) { asAccount(a); (getServerSession as jest.Mock).mockResolvedValue(sessionFor(a)); }
beforeAll(async () => {
  reporter = await mkTestAccount('review-reporter'); accused = await mkTestAccount('review-accused'); member = await mkTestAccount('review-member');
});
test('account flag requires genesis, creates an attributed deterministic panel review, and repeats do not recreate it', async () => {
  actAs(reporter);
  expect((await post({ targetType: 'account', targetId: 'missing', category: 'spam' })).status).toBe(404);
  const flag = { targetType: 'account', targetId: accused.accountId, category: 'spam', reason: 'Behavior evidence for the panel' };
  const response = await post(flag); expect(await response.json()).toMatchObject({ status: 'flagged' }); expect(response.status).toBe(201);
  const first = await state(); const review = first.reviews[0];
  expect(review.outcome.panel).toEqual([member.accountId]); expect(review.outcome.pending).toBe(true);
  expect((await post(flag)).status).toBe(201);
  expect((await state()).reviews[0].cid).toBe(review.cid);
  expect((await serverView.heads('poll')).length).toBe(0);
});
test('response is accused-only; ballot is panel-only and immutable; premature removal and appeal fail', async () => {
  const reviewId = (await state()).reviews[0].id;
  const base = { targetType: 'account', targetId: accused.accountId, reviewId };
  actAs(reporter);
  expect((await post({ ...base, action: 'response', body: 'Not the accused' })).status).toBe(403);
  expect((await post({ ...base, action: 'ballot', choice: 'for' })).status).toBe(403);
  expect((await post({ ...base, action: 'remove' })).status).toBe(403);
  actAs(accused);
  expect((await post({ ...base, action: 'response', body: 'Human behavior evidence' })).status).toBe(201);
  expect((await post({ ...base, action: 'appeal' })).status).toBe(403);
  actAs(member);
  expect((await post({ ...base, action: 'ballot', choice: 'against' })).status).toBe(201);
  expect((await post({ ...base, action: 'ballot', choice: 'for' })).status).toBe(403);
  const summary = await state(); expect(summary.status).toBe('flagged'); expect(summary.reviews[0].ballots[0].authorId).toBe(member.accountId);
});
test('account ledger shows outcome but does not republish evidence bodies', async () => {
  const ledger = await (await GET(new Request('http://localhost/api/reports?all=1'))).json();
  expect(ledger.data[0].reason).toBeUndefined(); expect(ledger.data[0].outcomes).toHaveLength(1);
});
