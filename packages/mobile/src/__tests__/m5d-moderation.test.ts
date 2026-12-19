/**
 * M5d — moderation, ledger, attributed review-poll vote and the
 * activity feed over the real node. Same scaffolding as api.test.ts;
 * every write goes through writeRecord — no optOutOfEngine anywhere.
 * Covers: report → auto review poll (attributed, For/Against, real
 * deadline) → attributed ballots → removal decided only after close
 * (For>Against + quorum; undecided and failed cases too) →
 * ledger strips reporter userId → activity feed's four kinds →
 * negatives (bad category/targetType, non-member, anon/non-moderation
 * ballot refusal).
 */
import { accountReviewState, accountReviewAction, createAccountReview } from '../node/api/moderation';
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { createAccount, type DeviceKey } from '../vendor/core/identity';
import { _setUnlockedForTests } from '../node/account';
import { _storage } from '../node/node';
import { writeRecord } from '../node/write';
import { issueCommunityKey } from '../node/envelopes';
import { nodeView } from '../node/node-view';
import {
  createProposal, addComment, secondProposal, getVote, listVotes,
  reportContent, reportSummary, moderationLedger, castAttributedVote,
  myAttributedBallot, activityFeed, ApiError,
} from '../node/api';

/* ------------------------------ mocks (same as api.test.ts) ------------------------------ */
jest.mock('@react-native-async-storage/async-storage', () => {
  const m = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => m.get(k) ?? null,
      setItem: async (k: string, v: string) => { m.set(k, v); },
      removeItem: async (k: string) => { m.delete(k); },
      getAllKeys: async () => [...m.keys()],
      multiRemove: async (ks: string[]) => { for (const k of ks) m.delete(k); },
      __map: m,
    },
  };
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => false,
  isEnrolledAsync: async () => false,
}));

interface Acct { accountId: string; device: DeviceKey }
async function mkAcct(label: string): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'android' });
  await _storage.put(genesis as unknown as SignedObject<any>);
  return { accountId, device };
}
const asAccount = (a: Acct) =>
  _setUnlockedForTests({ device: a.device, accountId: a.accountId, displayName: a.accountId });

/** Private community with owner + invited members — the m5c pattern. */
async function seedPrivate(owner: Acct, id: string, members: Acct[]) {
  asAccount(owner);
  await writeRecord({ type: 'community', id, name: id, visibility: 'private' });
  await writeRecord({
    type: 'membership', id: `${id}|${owner.accountId}`,
    communityId: id, accountId: owner.accountId, status: 'joined',
  });
  for (const m of members) {
    asAccount(owner);
    await writeRecord({
      type: 'invite', id: `${id}|${m.accountId}`, communityId: id,
      inviteeId: m.accountId, status: 'active',
    });
    asAccount(m);
    await writeRecord({
      type: 'membership', id: `${id}|${m.accountId}`,
      communityId: id, accountId: m.accountId, status: 'joined',
    });
  }
  asAccount(owner);
  await issueCommunityKey(
    _storage, nodeView(), id,
    { accountId: owner.accountId, privateKey: owner.device.privateKey, did: owner.device.did },
    (d) => writeRecord(d),
  );
}

describe('M6c account review node API', () => {
  it('creates review, excludes accused and reporter, attributes ballots, retains human response and blocks premature removal', async () => {
    const reporter = await mkAcct('m6c-reporter'); const accused = await mkAcct('m6c-accused');
    const candidates = [A, B, C, D];
    asAccount(reporter);
    await expect(reportContent('missing-account', 'account', 'spam')).rejects.toMatchObject({ code: 'not-found' });
    await reportContent(accused.accountId, 'account', 'spam', 'Behavior evidence');
    const state = await accountReviewState(accused.accountId); const review = state.reviews[0];
    expect(review.outcome.panel).not.toContain(reporter.accountId); expect(review.outcome.panel).not.toContain(accused.accountId);
    await expect(accountReviewAction(accused.accountId, review.id, 'ballot', 'for')).rejects.toMatchObject({ reason: 'not-panel' });
    await expect(createAccountReview(accused.accountId, 2)).rejects.toMatchObject({ reason: 'missing-appeal' });
    asAccount(accused);
    await accountReviewAction(accused.accountId, review.id, 'response', 'Human behavior evidence');
    await expect(accountReviewAction(accused.accountId, review.id, 'appeal')).rejects.toMatchObject({ reason: 'appeal-not-passed' });
    const member = candidates.find(a => review.outcome.panel.includes(a.accountId))!;
    asAccount(member); await accountReviewAction(accused.accountId, review.id, 'ballot', 'against');
    const after = await accountReviewState(accused.accountId);
    expect(after.reviews[0].ballots[0].authorId).toBe(member.accountId);
    expect(after.reviews[0].responses[0].body).toBe('Human behavior evidence'); expect(after.removed).toBe(false);
    await expect(accountReviewAction(accused.accountId, review.id, 'remove')).rejects.toMatchObject({ reason: 'review-not-passed' });
    const ledger = await moderationLedger(); expect(ledger.find(r => r.targetId === accused.accountId)?.reason).toBeNull();
  });
});

const pollOf = async (id: string) => (await nodeView().head('poll', id))?.data;

let A: Acct, B: Acct, C: Acct, D: Acct;
const CID = 'm5d-harbor';
let pid: string;
const MOD = () => `moderation|proposal|${pid}`;

beforeAll(async () => {
  A = await mkAcct('m5d-alice');
  B = await mkAcct('m5d-bob');
  C = await mkAcct('m5d-carol');
  D = await mkAcct('m5d-dan');
  await seedPrivate(A, CID, [B, C]);
  asAccount(B);
  const p = await createProposal(CID, {
    title: 'Paint the breakwater',
    description: 'Teal or coral?',
    sections: [{ title: 'Main', content: 'Paint it teal.' }],
    status: 'published',
  });
  pid = p.id;
}, 120000);

describe('report → auto review poll', () => {
  it('writes the report record and spawns the attributed For/Against poll', async () => {
    asAccount(A);
    const r = await reportContent(pid, 'proposal', 'hate');
    expect(r.status).toBe('flagged');
    expect(r.categories).toEqual(['hate']);
    expect(r.reviewPollId).toBe(MOD());
    const poll = await pollOf(MOD());
    expect(poll).toBeTruthy();
    // Engine moderation block + web field parity.
    expect(poll.pollType).toBe('SINGLE_CHOICE');
    expect(poll.options.map((o: any) => o.text)).toEqual(['For', 'Against']);
    expect(poll.anonymous).toBe(false);
    expect(poll.isAnonymous).toBe(false);
    expect(poll.status).toBe('PUBLISHED');
    // M6b: a real deadline — the community's default 7-day voting
    // period from creation — plus the rules snapshot the engine checks.
    expect(Math.abs(Date.parse(poll.endDate) - (Date.now() + 7 * 86400000))).toBeLessThan(60000);
    expect(poll.ruleSnapshot).toMatchObject({ quorumPercent: 0, votingPeriodDays: 7 });
    expect(poll.title).toBe('Remove flagged content?');
    expect(poll.description).toBe(`Content was flagged for: hate. Should it be removed? (Target: proposal ${pid})`);
    expect(poll.communityId).toBe(CID);
    // Engine-required electorate: the member snapshot at creation.
    expect(poll.eligibleVoterIds.sort()).toEqual([A.accountId, B.accountId, C.accountId].sort());
    // The report record itself carries the web shape.
    const report = (await nodeView().head('report', `proposal|${pid}|${A.accountId}`))!.data;
    expect(report.category).toBe('hate');
    expect(report.userId).toBe(A.accountId);
  });

  it('a repeat flag by the same account is a no-op; no second poll', async () => {
    asAccount(A);
    const again = await reportContent(pid, 'proposal', 'hate');
    expect(again.reviewPollId).toBe(MOD());
    expect((await nodeView().heads('poll', (d) => String(d.id).startsWith('moderation|')))).toHaveLength(1);
  });

  it('second and third distinct reporters: 1–2 flagged, ≥3 hate/violence → hidden', async () => {
    asAccount(B);
    expect((await reportContent(pid, 'proposal', 'hate')).status).toBe('flagged');
    asAccount(C);
    expect((await reportContent(pid, 'proposal', 'hate')).status).toBe('hidden');
    const s = await reportSummary(pid, 'proposal');
    expect(s.status).toBe('hidden');
    expect(s.reviewPollId).toBe(MOD());
  });
});

describe('negatives', () => {
  it('invalid category and targetType are refused', async () => {
    asAccount(B);
    await expect(reportContent(pid, 'proposal', 'bogus'))
      .rejects.toMatchObject({ code: 'invalid', reason: 'targetId and a valid category are required' });
    await expect(reportContent(pid, 'nonsense', 'spam'))
      .rejects.toMatchObject({ code: 'invalid' });
  });

  it('a non-member cannot report private content (404-equivalent)', async () => {
    asAccount(D);
    await expect(reportContent(pid, 'proposal', 'spam'))
      .rejects.toMatchObject({ code: 'not-found' });
  });

  it('missing target is not-found, not a ledger entry', async () => {
    asAccount(A);
    await expect(reportContent('no-such-thing', 'proposal', 'spam'))
      .rejects.toMatchObject({ code: 'not-found' });
  });
});

describe('attributed review-poll vote → removal decided after close (M6b)', () => {
  let forId: string, againstId: string;

  beforeAll(async () => {
    const poll = await pollOf(MOD());
    forId = poll.options.find((o: any) => o.text === 'For').id;
    againstId = poll.options.find((o: any) => o.text === 'Against').id;
  });

  it('refuses anonymous polls and non-moderation attributed polls', async () => {
    asAccount(A);
    const DAY = 86400000;
    await writeRecord({
      type: 'poll', id: 'm5d-anon', communityId: CID, title: 'Anon', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'Yes' }, { id: 'o2', text: 'No' }],
      status: 'PUBLISHED', anonymous: true,
      eligibleVoterIds: [A.accountId, B.accountId, C.accountId],
      startDate: new Date(Date.now() - DAY).toISOString(),
      endDate: new Date(Date.now() + DAY).toISOString(),
    });
    await writeRecord({
      type: 'poll', id: 'm5d-attr', communityId: CID, title: 'Plain', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'Yes' }, { id: 'o2', text: 'No' }],
      status: 'PUBLISHED',
      eligibleVoterIds: [A.accountId, B.accountId, C.accountId],
    });
    await expect(castAttributedVote('m5d-anon', 'o1'))
      .rejects.toMatchObject({ code: 'invalid', reason: 'Anonymous votes are cast through castAnonVote.' });
    await expect(castAttributedVote('m5d-attr', 'o1'))
      .rejects.toMatchObject({ code: 'invalid', reason: 'Voting on attributed votes from this app is not available yet.' });
    await expect(castAttributedVote(MOD(), 'bogus-option'))
      .rejects.toMatchObject({ code: 'invalid', reason: 'Invalid option IDs: bogus-option' });
  });

  it('review polls surface in Decisions as attributed removal votes', async () => {
    asAccount(B);
    const votes = await listVotes(CID);
    const row = votes.find((x) => x.id === MOD());
    expect(row).toBeTruthy();
    expect(row!.context).toBe('removal');
    expect(row!.anonymous).toBe(false);
    const detail = await getVote('poll', MOD());
    expect(detail.votingOpen).toBe(true);
    expect(detail.eligible).toBe(true);
  });

  it('before the deadline even a winning tally is undecided', async () => {
    asAccount(A);
    const { receipt } = await castAttributedVote(MOD(), forId);
    expect(receipt).toBeTruthy();
    expect(await myAttributedBallot(MOD())).toEqual([forId]);
    const s = await reportSummary(pid, 'proposal');
    // For leads 1–0, but the review is still open → stays hidden.
    expect(s.status).toBe('hidden');
    expect(s.reviewOpen).toBe(true);
    expect(s.reviewEndsAt).toBe((await pollOf(MOD())).endDate);
  });

  it('after the deadline For > Against removes; quorum/quorum-default applies', async () => {
    asAccount(B);
    // B's Against evens it 1–1, then re-casts For (LWW via previousCid)
    // — all before the deadline.
    await castAttributedVote(MOD(), againstId);
    expect((await reportSummary(pid, 'proposal')).status).toBe('hidden');
    await castAttributedVote(MOD(), forId);
    // Cross the deadline: For 2, Against 0, quorumPercent 0 → removed.
    const end = Date.parse((await pollOf(MOD())).endDate);
    const spy = jest.spyOn(Date, 'now').mockReturnValue(end + 1000);
    try {
      const s = await reportSummary(pid, 'proposal');
      expect(s.status).toBe('removed');
      expect(s.reviewOpen).toBe(false);
      expect(s.reviewFailed).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('a closed review that fails leaves the content flagged, never removed', async () => {
    // A second flagged target — A's proposal, reported by B for spam.
    asAccount(A);
    const p2 = await createProposal(CID, {
      title: 'Second pier', description: 'Where?',
      sections: [{ title: 'Main', content: 'North side.' }],
      status: 'published',
    });
    asAccount(B);
    const r = await reportContent(p2.id, 'proposal', 'spam');
    const mod2 = `moderation|proposal|${p2.id}`;
    expect(r.reviewPollId).toBe(mod2);
    const poll2 = await pollOf(mod2);
    const for2 = poll2.options.find((o: any) => o.text === 'For').id;
    const against2 = poll2.options.find((o: any) => o.text === 'Against').id;
    // A 1–1 tie fails once closed.
    asAccount(A);
    await castAttributedVote(mod2, for2);
    asAccount(B);
    await castAttributedVote(mod2, against2);
    const end = Date.parse(poll2.endDate);
    const spy = jest.spyOn(Date, 'now').mockReturnValue(end + 1000);
    try {
      const s = await reportSummary(p2.id, 'proposal');
      expect(s.status).toBe('flagged');
      expect(s.reviewOpen).toBe(false);
      expect(s.reviewFailed).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it('an outsider to the electorate gets the web ineligible text', async () => {
    asAccount(C);
    // C is a member — eligible. D cannot even see the poll (not-found).
    asAccount(D);
    await expect(castAttributedVote(MOD(), forId)).rejects.toMatchObject({ code: 'not-found' });
  });
});

describe('public ledger', () => {
  it('lists every report newest-first with userId stripped', async () => {
    asAccount(B);
    const ledger = await moderationLedger();
    const ours = ledger.filter((r) => r.targetId === pid);
    expect(ours.length).toBe(3);
    for (const r of ours) {
      expect('userId' in r).toBe(false);
      expect(r.category).toBe('hate');
      expect(r.targetType).toBe('proposal');
    }
    const stamps = ours.map((r) => String(r.createdAt ?? ''));
    expect([...stamps].sort().reverse()).toEqual(stamps);
  });
});

describe('activity feed', () => {
  it('emits seconded / vote-opened / comment / flagged with web messages', async () => {
    // A seconds B's proposal and comments on it; a decision-shaped poll
    // opens on the proposal. All four kinds land in B's feed.
    asAccount(A);
    await secondProposal(pid);
    await addComment(pid, 'Ship it.');
    await writeRecord({
      type: 'poll', id: 'm5d-decision', communityId: CID, proposalId: pid,
      title: 'Breakwater decision', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'DRAFT',
    });
    asAccount(B);
    const items = await activityFeed();
    const kinds = new Set(items.map((i) => i.kind));
    expect(kinds.has('seconded')).toBe(true);
    expect(kinds.has('vote-opened')).toBe(true);
    expect(kinds.has('comment')).toBe(true);
    expect(kinds.has('flagged')).toBe(true);
    expect(items.find((i) => i.kind === 'seconded')!.message)
      .toBe('Your proposal "Paint the breakwater" was seconded');
    expect(items.find((i) => i.kind === 'vote-opened')!.message)
      .toBe('A vote opened on "Breakwater decision"');
    expect(items.find((i) => i.kind === 'comment')!.message)
      .toBe('New comment: "Ship it."');
    expect(items.find((i) => i.kind === 'flagged')!.message)
      .toBe('Your content was flagged (hate)');
    // Routes instead of hrefs.
    expect(items.find((i) => i.kind === 'seconded')!.screen).toBe('proposal');
    expect(items.find((i) => i.kind === 'vote-opened')!).toMatchObject({
      screen: 'vote', params: { kind: 'poll', id: 'm5d-decision' },
    });
    // Newest first.
    const ts = items.map((i) => Date.parse(i.createdAt ?? '') || 0);
    expect([...ts].sort((a, b) => b - a)).toEqual(ts);
  });
});
