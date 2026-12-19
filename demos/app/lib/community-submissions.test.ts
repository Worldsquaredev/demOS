import { communityStorage } from './hybrid-storage-community';
import { pollStorage } from './hybrid-storage-poll-vote';
import hybridStorage from './hybrid-storage';

// ADR 033: one `ballot` entry per voter (this suite runs engine-opted-out,
// so the fixture voter ids are stored as authors verbatim).
const castBallot = (pollId: string, voter: string, choice: { selections?: string[]; ranking?: string[] }) =>
  hybridStorage.store({ type: 'ballot', id: `${pollId}|${voter}`, pollId, authorId: voter, receipt: 'fixture', ...choice });
import { proposalStorage } from './hybrid-storage-proposal';
import { communitySubmissionStorage, saveInstitution, listInstitutions, removeInstitution,
  suggestSubmission, getCommunitySubmission, voteOnSubmission, markSubmissionSubmitted,
  ensureAutomaticSubmission } from './community-submissions';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();

// No storage mocks: exercises HybridStorage's real in-memory adapter and pickHeads.
let sequence = 0;
async function fixture() {
  const id = `submission-test-${++sequence}`;
  const members = [`${id}-alice`, `${id}-bob`, `${id}-carol`];
  await communityStorage.put(id, { id, name: id, memberIds: members, createdById: members[0], createdAt: new Date().toISOString() });
  const institution = await saveInstitution(id, members[0], { name: 'Synthetic council', deliveryType: 'manual', target: 'Council office' });
  const pollId = `${id}-poll`;
  await pollStorage.put(pollId, { id: pollId, communityId: id, title: 'Synthetic question', description: 'Full synthetic text',
    status: 'CLOSED', isPublic: true, eligibleVoterIds: members,
    options: [{ id: 'for', text: 'For' }, { id: 'against', text: 'Against' }], endDate: '2020-01-01T00:00:00.000Z' });
  const suggest = () => suggestSubmission(members[0], { sourceType: 'poll', sourceId: pollId, institutionId: institution.id });
  return { id, members, institution, pollId, suggest };
}
async function close(id: string) {
  const submission = await communitySubmissionStorage.get(id);
  await communitySubmissionStorage.save({ ...submission, voteEndsAt: '2020-01-01T00:00:00.000Z' });
}

test('ranked package uses the shared tally for A>B, A>B, B>A', async () => {
  const f = await fixture();
  await pollStorage.update(f.pollId, { type: 'RANKED_CHOICE' });
  for (let voter = 0; voter < 3; voter++) {
    const ranking = voter < 2 ? ['for', 'against'] : ['against', 'for'];
    await castBallot(f.pollId, f.members[voter], { ranking });
  }
  const s = await f.suggest();
  expect(s.content.results.ballotsCast).toBe(3);
  expect(s.content.results.options.map((o: any) => o.count)).toEqual([2, 1]);
  expect(s.content.results.rankedResult.winners).toEqual(['for']);
});

test('completed sources only; nonmembers cannot suggest or read', async () => {
  const f = await fixture();
  await pollStorage.update(f.pollId, { status: 'PUBLISHED', endDate: '2099-01-01T00:00:00.000Z' });
  await expect(f.suggest()).rejects.toMatchObject({ status: 400 });
  await pollStorage.update(f.pollId, { status: 'CLOSED' });
  await expect(suggestSubmission('outsider', { sourceType: 'poll', sourceId: f.pollId, institutionId: f.institution.id })).rejects.toMatchObject({ status: 403 });
  const s = await f.suggest();
  await expect(getCommunitySubmission(s.id, 'outsider')).rejects.toMatchObject({ status: 403 });
  expect(s.content.fullText).toContain('Full synthetic text');
  expect(s.content.results.options).toHaveLength(2);
});

test('snapshot excludes late joiners, duplicate votes update, majority approves and manual delivery audits', async () => {
  const f = await fixture();
  const s = await f.suggest();
  await communityStorage.join(f.id, `${f.id}-late`);
  await expect(voteOnSubmission(s.id, `${f.id}-late`, true)).rejects.toMatchObject({ status: 403 });
  await expect(voteOnSubmission(s.id, 'outsider', true)).rejects.toMatchObject({ status: 403 });
  await expect(markSubmissionSubmitted(s.id, f.members[0])).rejects.toMatchObject({ status: 409 });
  await voteOnSubmission(s.id, f.members[0], false);
  const voted = await voteOnSubmission(s.id, f.members[0], true);
  expect(voted.votes).toHaveLength(1);
  await voteOnSubmission(s.id, f.members[1], true);
  await close(s.id);
  expect((await getCommunitySubmission(s.id, f.members[0])).status).toBe('approved');
  await expect(markSubmissionSubmitted(s.id, 'outsider')).rejects.toMatchObject({ status: 403 });
  const submitted = await markSubmissionSubmitted(s.id, f.members[1], 'Manually sent to synthetic council');
  expect(submitted).toMatchObject({ status: 'submitted', submittedById: f.members[1], deliveryNote: 'Manually sent to synthetic council' });
  expect(submitted.submittedAt).toBeTruthy();
  expect((await getCommunitySubmission(s.id, f.members[0])).status).toBe('submitted');
});

test('ties and no votes reject; adopted quorum and seconds are snapshotted', async () => {
  const f = await fixture();
  await communityStorage.update(f.id, { rules: { secondsRequired: 3, quorumPercent: 100, votingPeriodDays: 2 } });
  const s = await f.suggest();
  await voteOnSubmission(s.id, f.members[0], true);
  await close(s.id);
  expect((await getCommunitySubmission(s.id, f.members[0])).status).toBe('rejected');
  const empty = await f.suggest();
  await close(empty.id);
  expect((await getCommunitySubmission(empty.id, f.members[0])).status).toBe('rejected');
});

test('institution CRUD is member-only and unsupported adapters remain pending', async () => {
  const f = await fixture();
  await expect(listInstitutions(f.id, 'outsider')).rejects.toMatchObject({ status: 403 });
  await expect(saveInstitution(f.id, 'outsider', {})).rejects.toMatchObject({ status: 403 });
  await expect(saveInstitution(f.id, f.members[0], { name: 'Bad', deliveryType: 'webhook', target: 'http://example.invalid' })).rejects.toMatchObject({ status: 400 });
  await expect(saveInstitution(f.id, f.members[0], { name: 'Bad', deliveryType: 'email', target: 'invalid' })).rejects.toMatchObject({ status: 400 });
  const email = await saveInstitution(f.id, f.members[0], { name: 'Synthetic email', deliveryType: 'email', target: 'council@example.invalid' });
  expect(email.deliveryStatus).toBe('pending-delivery');
  const webhook = await saveInstitution(f.id, f.members[0], { name: 'Synthetic webhook', deliveryType: 'webhook', target: 'https://example.invalid/hook' });
  expect(webhook.deliveryStatus).toBe('pending-delivery');
  await saveInstitution(f.id, f.members[1], { name: 'Renamed' }, email.id);
  await removeInstitution(f.id, f.members[1], webhook.id);
  expect((await listInstitutions(f.id, f.members[0])).find(i => i.id === email.id)?.name).toBe('Renamed');
  expect((await listInstitutions(f.id, f.members[0])).find(i => i.id === webhook.id)).toBeUndefined();
});

test('automatic submission requires passing associated vote and is idempotent', async () => {
  const f = await fixture();
  const proposalId = `${f.id}-proposal`;
  await proposalStorage.put(proposalId, { id: proposalId, communityId: f.id, title: 'Synthetic proposal',
    description: 'Full proposal', autoSubmitTo: f.institution.id, authorId: f.members[0] });
  await pollStorage.update(f.pollId, { proposalId });
  expect(await ensureAutomaticSubmission(proposalId, f.members[0])).toBeNull();
  await castBallot(f.pollId, f.members[0], { selections: ['for'] });
  const first = await ensureAutomaticSubmission(proposalId, f.members[0]);
  const second = await ensureAutomaticSubmission(proposalId, f.members[0]);
  expect(first.status).toBe('approved');
  expect(second.id).toBe(first.id);
  expect(first.content.results.options.find((o: any) => o.id === 'for').count).toBe(1);
  expect(first.content.fullText).toContain('Full proposal');
  expect((await communitySubmissionStorage.all()).filter(s => s.id === first.id)).toHaveLength(1);
});
