import { getServerSession } from 'next-auth/next';
import { GET, POST } from './route';
import { proposalStorage } from '@/lib/hybrid-storage-proposal';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { commentStorage, reportStorage } from '@/lib/hybrid-storage-social';
import hybridStorage from '@/lib/hybrid-storage';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();
jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
const post = (targetId: string, targetType: string) => POST(new Request('http://localhost/api/reports', { method: 'POST', body: JSON.stringify({ targetId, targetType, category: 'spam' }) }));
beforeAll(async () => {
  await proposalStorage.put('report-private', { authorId: 'owner', title: 'Private', collaborators: [] });
  await commentStorage.create({ id: 'report-comment', userId: 'owner', targetId: 'report-private', content: 'Synthetic' });
});
beforeEach(() => { (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'reporter' } }); });
test('wrong type, nonexistent and denied targets cannot create reports or review polls', async () => {
  const before = (await pollStorage.getAll()).length;
  expect((await post('report-comment', 'nonsense')).status).toBe(400);
  expect((await post('report-comment', 'proposal')).status).toBe(404);
  expect((await post('missing', 'comment')).status).toBe(404);
  expect((await post('report-comment', 'comment')).status).toBe(404);
  expect((await post('report-private', 'proposal')).status).toBe(404);
  expect(await reportStorage.forTarget('report-comment')).toHaveLength(0);
  expect((await pollStorage.getAll()).length).toBe(before);
});
test('visible comment works and typed summaries never alias its id', async () => {
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'owner' } });
  expect((await post('report-comment', 'comment')).status).toBe(201);
  const summary = (type: string) => GET(new Request(`http://localhost/api/reports?targetId=report-comment&targetType=${type}`));
  expect(await (await summary('comment')).json()).toMatchObject({ count: 1 });
  expect(await (await summary('proposal')).json()).toMatchObject({ count: 0, reviewPollId: null });
  // M4b: the moderation review poll stays ATTRIBUTED — it is the only
  // non-anonymous vote the system creates.
  // Engine-required id (validators.ts): moderation|{type}|{id} —
  // the old proposalId-keyed shape was rejected on write.
  const reviewPoll = (await pollStorage.getAll()).find((p: any) => p.id === 'moderation|comment|report-comment');
  expect(reviewPoll).toBeTruthy();
  expect(reviewPoll.anonymous).toBe(false);
  expect(Array.isArray(reviewPoll.eligibleVoterIds)).toBe(true);
  // M6b: a real deadline — the default 7-day voting period for a
  // community-less target — and no ruleSnapshot without a communityId.
  expect(Number.isNaN(Date.parse(reviewPoll.endDate))).toBe(false);
  expect(Date.parse(reviewPoll.endDate) - Date.parse(reviewPoll.createdAt))
    .toBe(7 * 24 * 60 * 60 * 1000);
  expect(reviewPoll.ruleSnapshot).toBeUndefined();
});

// A ballot fixture — this suite opts out of the engine; ingest-time
// enforcement of ballots after the deadline lives in engine.test.ts.
const castBallot = (pollId: string, voter: string, optionId: string) =>
  hybridStorage.store({ type: 'ballot', id: `${pollId}|${voter}`, pollId, selections: [optionId], authorId: voter });
const getSummary = (targetId: string) =>
  GET(new Request(`http://localhost/api/reports?targetId=${targetId}&targetType=comment`)).then((r) => r.json());

test('M6b: a For vote before the deadline is undecided — content stays flagged', async () => {
  const reviewPoll = (await pollStorage.getAll()).find((p: any) => p.id === 'moderation|comment|report-comment');
  const forId = reviewPoll.options.find((o: any) => o.text === 'For').id;
  await castBallot(reviewPoll.id, 'v1', forId);
  const body = await getSummary('report-comment');
  expect(body.status).toBe('flagged');
  expect(body.reviewOpen).toBe(true);
  expect(body.reviewFailed).toBe(false);
  expect(body.reviewEndsAt).toBe(reviewPoll.endDate);
  // Past the deadline: For 1, Against 0, no quorum → removed.
  const spy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(reviewPoll.endDate) + 1000);
  try {
    const closed = await getSummary('report-comment');
    expect(closed.status).toBe('removed');
    expect(closed.reviewOpen).toBe(false);
    expect(closed.reviewFailed).toBe(false);
  } finally {
    spy.mockRestore();
  }
});

test('M6b: a closed review needs quorum among the snapshot electorate', async () => {
  const fixturePoll = async (id: string) => {
    await pollStorage.put(id, {
      id, title: 'Remove flagged content?', type: 'SINGLE_CHOICE', status: 'PUBLISHED',
      options: [{ id: 'for', text: 'For' }, { id: 'against', text: 'Against' }],
      communityId: null, eligibleVoterIds: ['a', 'b', 'c', 'd'],
      ruleSnapshot: { quorumPercent: 50 },
      createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
      endDate: new Date(Date.now() - 1000).toISOString(),
    });
  };
  // Quorum fail: 50% of 4 → 2 ballots required; one For vote is not enough.
  await reportStorage.create('reporter', { targetId: 'q-target', targetType: 'comment', category: 'spam' });
  await fixturePoll('moderation|comment|q-target');
  await castBallot('moderation|comment|q-target', 'a', 'for');
  let body = await getSummary('q-target');
  expect(body.status).toBe('flagged');
  expect(body.reviewOpen).toBe(false);
  expect(body.reviewFailed).toBe(true);
  // Quorum pass: two For ballots reach quorum and win outright.
  await reportStorage.create('reporter', { targetId: 'q-target2', targetType: 'comment', category: 'spam' });
  await fixturePoll('moderation|comment|q-target2');
  await castBallot('moderation|comment|q-target2', 'a', 'for');
  await castBallot('moderation|comment|q-target2', 'b', 'for');
  body = await getSummary('q-target2');
  expect(body.status).toBe('removed');
  // For ≤ Against with quorum met still fails.
  await reportStorage.create('reporter', { targetId: 'q-target3', targetType: 'comment', category: 'spam' });
  await fixturePoll('moderation|comment|q-target3');
  await castBallot('moderation|comment|q-target3', 'a', 'for');
  await castBallot('moderation|comment|q-target3', 'b', 'against');
  body = await getSummary('q-target3');
  expect(body.status).toBe('flagged');
  expect(body.reviewFailed).toBe(true);
});
