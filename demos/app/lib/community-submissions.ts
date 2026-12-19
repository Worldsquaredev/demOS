import { v4 as uuid } from 'uuid';
import hybridStorage from './hybrid-storage';
import { pickHeads } from './crdt-merge';
import { communityStorage } from './hybrid-storage-community';
import { pollStorage, voteStorage } from './hybrid-storage-poll-vote';
import { proposalStorage } from './hybrid-storage-proposal';
import { canViewPoll } from './poll-visibility';
import { rankedChoice, TallyResult } from './decisions';
import { evaluateBinaryDecision, resolveCommunityRules, RULE_APPROVAL_THRESHOLD } from './community-governance';

export class SubmissionError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export interface Institution {
  id: string; communityId: string; name: string;
  deliveryType: 'manual' | 'email' | 'webhook'; target: string;
  deliveryStatus: 'manual' | 'pending-delivery';
  createdById: string; createdAt: string; active: boolean;
}
export interface ResultsPackage {
  fullText: string;
  results: {
    pollId: string | null; options: { id: string; text: string; count: number }[];
    ballotsCast: number; eligibleCount: number | null; turnoutPercent: number | null;
    outcomeDate: string | null; outcome: string;
    rankedResult?: TallyResult;
  };
}
export interface CommunitySubmission {
  id: string; communityId: string; sourceType: 'poll' | 'proposal'; sourceId: string;
  institutionId: string; title: string; content: ResultsPackage;
  status: 'proposed' | 'voting' | 'approved' | 'rejected' | 'submitted';
  suggestedById: string; electorate: string[];
  votes: { userId: string; approve: boolean; createdAt: string }[];
  seconds: string[]; ruleSnapshot: ReturnType<typeof resolveCommunityRules>;
  voteEndsAt: string; decidedAt?: string; approvedAt?: string;
  submittedAt?: string; submittedById?: string; deliveryNote?: string;
  createdAt: string; automatic?: boolean;
}

// These collections deliberately do not reuse legacy document-submission drafts.
// Clocked writes and pickHeads retain the same persistence semantics as proposals.
const records = (type: string) => ({
  async all(): Promise<any[]> {
    return pickHeads(await hybridStorage.query<any>(type)).map((r: any) => ({
      ...r.data, cid: r.cid, vectorClock: r.vectorClock,
    }));
  },
  async get(id: string): Promise<any> { return (await this.all()).find(r => r.id === id) ?? null; },
  async save(record: any): Promise<any> {
    const existing = await this.get(record.id);
    const { cid: _cid, vectorClock: _clock, timestamp: _time, ...data } = record;
    const vc = existing?.vectorClock ?? {};
    await hybridStorage.store({ ...data, type }, undefined, undefined,
      { ...vc, local: (vc.local ?? 0) + 1 }, existing?.cid);
    return this.get(record.id);
  },
});
export const institutionStorage = records('community-institution');
export const communitySubmissionStorage = records('community-submission');

// Serialize local read/modify/write actions, including automatic idempotent creation.
const locks = new Map<string, Promise<unknown>>();
async function locked<T>(key: string, action: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(action);
  locks.set(key, next);
  try { return await next; } finally { if (locks.get(key) === next) locks.delete(key); }
}
export async function requireSubmissionMember(communityId: string, userId: string) {
  if (!userId) throw new SubmissionError('Unauthorized', 401);
  const community = await communityStorage.get(communityId);
  if (!community) throw new SubmissionError('Community not found', 404);
  if (!(await communityStorage.isMember(communityId, userId))) throw new SubmissionError('Members only', 403);
  return community;
}
function institutionFields(input: any) {
  const { name, deliveryType, target } = input ?? {};
  if (typeof name !== 'string' || !name.trim() || name.length > 200 ||
    !['manual', 'email', 'webhook'].includes(deliveryType) ||
    typeof target !== 'string' || !target.trim() || target.length > 2000) {
    throw new SubmissionError('Name, delivery type and destination are required');
  }
  if (deliveryType === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
    throw new SubmissionError('Invalid email address');
  }
  if (deliveryType === 'webhook') {
    try {
      const url = new URL(target);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
    } catch { throw new SubmissionError('Webhook must be an HTTPS URL without credentials'); }
  }
  return { name: name.trim(), deliveryType, target: target.trim(),
    deliveryStatus: deliveryType === 'manual' ? 'manual' : 'pending-delivery' };
}
export async function listInstitutions(communityId: string, userId: string) {
  await requireSubmissionMember(communityId, userId);
  return (await institutionStorage.all()).filter(i => i.communityId === communityId && i.active);
}
export async function saveInstitution(communityId: string, userId: string, input: any, id?: string) {
  await requireSubmissionMember(communityId, userId);
  return locked(`institution:${id ?? communityId}`, async () => {
    const existing = id ? await institutionStorage.get(id) : null;
    if (id && (!existing || existing.communityId !== communityId || !existing.active)) throw new SubmissionError('Institution not found', 404);
    return institutionStorage.save({ ...(existing ?? { id: uuid(), communityId, createdById: userId,
      createdAt: new Date().toISOString(), active: true }), ...institutionFields({ ...existing, ...input }) });
  });
}
export async function removeInstitution(communityId: string, userId: string, id: string) {
  await requireSubmissionMember(communityId, userId);
  return locked(`institution:${id}`, async () => {
    const institution = await institutionStorage.get(id);
    if (!institution || institution.communityId !== communityId) throw new SubmissionError('Institution not found', 404);
    // Soft removal preserves the destination named in prior decisions.
    return institutionStorage.save({ ...institution, active: false });
  });
}

export const submissionPollClosed = (poll: any) => !!poll && poll.status !== 'DRAFT' &&
  (poll.status === 'CLOSED' || poll.status === 'ARCHIVED' ||
    (!!poll.endDate && new Date(poll.endDate).getTime() <= Date.now()));

export async function completedSubmissionSource(sourceType: string, sourceId: string, userId: string) {
  if (!['poll', 'proposal'].includes(sourceType)) throw new SubmissionError('Invalid source type');
  const source = await (sourceType === 'poll' ? pollStorage : proposalStorage).get(sourceId);
  if (!source) throw new SubmissionError('Source not found', 404);
  const community = await requireSubmissionMember(source.communityId, userId);
  const linked = sourceType === 'proposal'
    ? (await pollStorage.getAll()).filter(p => p.proposalId === sourceId)
    : [source];
  // An open associated vote takes precedence over a stale terminal status.
  if (linked.some(p => !submissionPollClosed(p))) throw new SubmissionError('Source vote is still open');
  const poll = linked.sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime())[0];
  if (poll) {
    if (poll.communityId !== source.communityId) throw new SubmissionError('Source community mismatch');
    if (!(await canViewPoll(poll, userId))) throw new SubmissionError('Source is not visible', 403);
  } else if (sourceType !== 'proposal' || !['ACCEPTED', 'PASSED', 'ARCHIVED'].includes(String(source.status).toUpperCase())) {
    throw new SubmissionError('Source is not completed');
  }
  const ballots = poll ? (await voteStorage.getAll()).filter(v => v.pollId === poll.id &&
    (!Array.isArray(poll.eligibleVoterIds) || poll.eligibleVoterIds.includes(v.userId))) : [];
  const byVoter = new Map<string, any>();
  for (const vote of ballots.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())) byVoter.set(vote.userId, vote);
  let rankedResult: TallyResult | undefined;
  if (poll?.type === 'RANKED_CHOICE') {
    const rankings = new Map<string, any[]>();
    for (const v of ballots) rankings.set(v.userId, [...(rankings.get(v.userId) ?? []), v]);
    rankedResult = rankedChoice([...rankings.values()].map(vs => ({
      ranked: [...vs].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).map(v => v.optionId),
    })), { candidateIds: (poll.options ?? []).map((o: any) => o.id) });
  }
  const options = (poll?.options ?? []).map((o: any) => ({ id: o.id, text: o.text,
    count: rankedResult ? (rankedResult.results.find(r => r.candidateId === o.id)?.votes ?? 0) :
      [...byVoter.values()].filter(v => v.optionId === o.id || v.optionIds?.includes(o.id)).length }));
  const eligibleCount = poll ? (poll.eligibleVoterIds?.length ?? poll.eligibleVoterCount ?? null) : null;
  const content: ResultsPackage = {
    fullText: [source.title, source.description, typeof source.content === 'string' ? source.content : JSON.stringify(source.content ?? {}),
      ...(source.sections ?? []).map((s: any) => `${s.title}\n${s.content}`)].filter(Boolean).join('\n\n'),
    results: { pollId: poll?.id ?? null, options, ballotsCast: byVoter.size, eligibleCount,
      turnoutPercent: eligibleCount ? byVoter.size / eligibleCount * 100 : null,
      outcomeDate: poll?.closedAt ?? poll?.endDate ?? null,
      outcome: rankedResult?.explanation ?? (poll ? 'Vote closed' : source.status),
      ...(rankedResult ? { rankedResult } : {}) },
  };
  return { source, community, poll, content };
}

export async function suggestSubmission(userId: string, input: any) {
  const { sourceType, sourceId, institutionId } = input ?? {};
  const { source, community, content } = await completedSubmissionSource(sourceType, sourceId, userId);
  const institution = await institutionStorage.get(institutionId);
  if (!institution?.active || institution.communityId !== community.id) throw new SubmissionError('Active community institution required');
  const now = new Date().toISOString();
  const adopted = (community as any).rules;
  const rules = resolveCommunityRules(community.memberIds.length, adopted);
  // One member always starts the dedicated vote. Adopted seconds are an
  // additional endorsement gate at tally; approving members count as seconds.
  return communitySubmissionStorage.save({ id: uuid(), communityId: community.id, sourceType, sourceId,
    institutionId, title: source.title, content, status: 'voting', suggestedById: userId,
    electorate: [...new Set(community.memberIds)], votes: [], seconds: [userId], ruleSnapshot: {
      ...rules, secondsRequired: adopted ? rules.secondsRequired : 1,
    }, voteEndsAt: new Date(Date.now() + (adopted ? rules.votingPeriodDays : 3) * 86400000).toISOString(), createdAt: now });
}
async function loadMemberSubmission(id: string, userId: string) {
  const submission = await communitySubmissionStorage.get(id);
  if (!submission) throw new SubmissionError('Submission not found', 404);
  await requireSubmissionMember(submission.communityId, userId);
  return submission;
}
async function tallyUnlocked(submission: any) {
  if (submission.status !== 'voting' || new Date(submission.voteEndsAt).getTime() > Date.now()) return submission;
  const approvals = submission.votes.filter((v: any) => v.approve);
  const outcome = evaluateBinaryDecision({ forCount: approvals.length,
    againstCount: submission.votes.length - approvals.length, ballotsCast: submission.votes.length,
    eligibleCount: submission.electorate.length, quorumPercent: submission.ruleSnapshot.quorumPercent });
  const seconds = new Set([submission.suggestedById, ...approvals.map((v: any) => v.userId)]).size;
  const passed = outcome.passed && seconds >= submission.ruleSnapshot.secondsRequired;
  const now = new Date().toISOString();
  return communitySubmissionStorage.save({ ...submission, status: passed ? 'approved' : 'rejected',
    decidedAt: now, ...(passed ? { approvedAt: now } : {}) });
}
export async function getCommunitySubmission(id: string, userId: string) {
  return locked(`submission:${id}`, async () => {
    const s = await tallyUnlocked(await loadMemberSubmission(id, userId));
    const institution = await institutionStorage.get(s.institutionId);
    return { ...s, institution, institutionName: institution?.name ?? 'Removed institution', sourceTitle: s.title };
  });
}
export async function listCommunitySubmissions(communityId: string, userId: string) {
  await requireSubmissionMember(communityId, userId);
  const list = (await communitySubmissionStorage.all()).filter(s => s.communityId === communityId);
  return Promise.all(list.map(s => getCommunitySubmission(s.id, userId)));
}
export async function voteOnSubmission(id: string, userId: string, approve: unknown) {
  if (typeof approve !== 'boolean') throw new SubmissionError('approve must be boolean');
  return locked(`submission:${id}`, async () => {
    const s = await tallyUnlocked(await loadMemberSubmission(id, userId));
    if (!s.electorate.includes(userId)) throw new SubmissionError('Not in the snapshotted electorate', 403);
    if (s.status !== 'voting') throw new SubmissionError('Submission vote is closed', 409);
    const votes = [...s.votes.filter((v: any) => v.userId !== userId), { userId, approve, createdAt: new Date().toISOString() }];
    return communitySubmissionStorage.save({ ...s, votes });
  });
}
export async function markSubmissionSubmitted(id: string, userId: string, note?: unknown) {
  if (note !== undefined && (typeof note !== 'string' || note.length > 4000)) throw new SubmissionError('Invalid delivery note');
  return locked(`submission:${id}`, async () => {
    const s = await tallyUnlocked(await loadMemberSubmission(id, userId));
    if (s.status !== 'approved') throw new SubmissionError('Only approved submissions can be marked submitted', 409);
    const institution = await institutionStorage.get(s.institutionId);
    if (institution?.deliveryType !== 'manual') throw new SubmissionError('Delivery adapter not yet available', 409);
    return communitySubmissionStorage.save({ ...s, status: 'submitted', submittedAt: new Date().toISOString(),
      submittedById: userId, deliveryNote: note ?? '' });
  });
}

/** Auto-submit is an explicit part of the proposal's own decision. A passing
 * For/Against vote therefore replaces, rather than starts, a submission vote.
 * Call lazily from a member-authorized proposal read or close path.
 */
export async function ensureAutomaticSubmission(proposalId: string, userId: string) {
  return locked(`auto-submission:${proposalId}`, async () => {
    const proposal = await proposalStorage.get(proposalId);
    if (!proposal?.autoSubmitTo) return null;
    const { community, poll, content } = await completedSubmissionSource('proposal', proposalId, userId);
    if (!poll) return null; // A terminal label alone never proves that a vote passed.
    const forCount = content.results.options.find(o => o.text === 'For')?.count;
    const againstCount = content.results.options.find(o => o.text === 'Against')?.count;
    if (forCount === undefined || againstCount === undefined) return null;
    const rules = poll.ruleSnapshot ?? resolveCommunityRules(community.memberIds.length, (community as any).rules);
    const outcome = evaluateBinaryDecision({ forCount, againstCount, ballotsCast: content.results.ballotsCast,
      eligibleCount: content.results.eligibleCount ?? community.memberIds.length,
      quorumPercent: rules.quorumPercent,
      approvalThreshold: poll.ruleProposal ? RULE_APPROVAL_THRESHOLD : poll.approvalThreshold });
    if (!outcome.passed) return null;
    const institution = await institutionStorage.get(proposal.autoSubmitTo);
    if (!institution?.active || institution.communityId !== community.id) return null;
    const id = `auto:${proposalId}:${poll.id}:${institution.id}`;
    const existing = await communitySubmissionStorage.get(id);
    if (existing) return existing;
    const now = new Date().toISOString();
    return communitySubmissionStorage.save({ id, communityId: community.id, sourceType: 'proposal', sourceId: proposalId,
      institutionId: institution.id, title: proposal.title, content, status: 'approved', suggestedById: proposal.authorId,
      electorate: poll.eligibleVoterIds ?? [...community.memberIds], votes: [], seconds: [], ruleSnapshot: rules,
      voteEndsAt: poll.endDate ?? now, decidedAt: now, approvedAt: now, createdAt: now, automatic: true });
  });
}
