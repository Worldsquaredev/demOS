import type { ReplicaView } from './records/types';
import { membersOf, effectiveRules, decisionPoll, pollBallots, historicalView } from './records/views';
import { evaluateBinaryDecision } from './records/rules';
import { tally, type DecisionMethod } from './decisions';
import { anonTally } from './voting/anon';
import { richTextToPlain } from './rich-text';

export class DeliveryError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export interface InstitutionInput { name: string; deliveryType: 'manual' | 'email' | 'webhook'; target: string }
export interface DeliveryDependencies {
  view: ReplicaView;
  accountId: string;
  uuid: () => string;
  write: (data: Record<string, any>, opts?: { previousCid?: string }) => Promise<unknown>;
}

export async function completedSubmissionSource(v: ReplicaView, sourceType: string, sourceId: string, accountId: string, at = Date.now()) {
  v = historicalView(v, at);
  if (!['poll', 'proposal'].includes(sourceType)) throw new DeliveryError('Invalid source type');
  const original = (await v.head(sourceType, sourceId))?.data;
  if (!original) throw new DeliveryError('Source not found', 404);
  if (!(await membersOf(v, original.communityId)).has(accountId)) throw new DeliveryError('Members only', 403);
  const poll = sourceType === 'poll' ? original : (await decisionPoll(v, sourceId))?.data;
  if (poll && (poll.status === 'DRAFT' || (!['CLOSED', 'ARCHIVED'].includes(poll.status) && Date.parse(poll.endDate ?? '') > at) ||
      (!['CLOSED', 'ARCHIVED'].includes(poll.status) && !Number.isFinite(Date.parse(poll.endDate ?? ''))))) throw new DeliveryError('Source vote is still open');
  if (!poll && !['archived', 'ACCEPTED', 'PASSED', 'ARCHIVED'].includes(original.status)) throw new DeliveryError('Source is not completed');
  if (poll && poll.communityId !== original.communityId) throw new DeliveryError('Source community mismatch');
  let choices: { selections?: string[]; ranking?: string[] }[] = [];
  if (poll?.anonymous === true) {
    const counted = await anonTally(v, 'poll', poll.id, at);
    if (counted.locked > 0) throw new DeliveryError('Ballots are still unlocking; wait before packaging results', 409);
    choices = counted.choices;
  } else if (poll) choices = (await pollBallots(v, poll.id)).map(b => b.data);
  const method: DecisionMethod = poll?.pollType === 'RANKED_CHOICE' ? 'ranked-choice' : poll?.pollType === 'MULTIPLE_CHOICE' ? 'approval' : 'plurality';
  const counted = tally(method, choices.map(c => ({ single: c.selections?.[0], multiple: c.selections, ranked: c.ranking })),
    { candidateIds: (poll?.options ?? []).map((o: any) => o.id) });
  const eligibleCount = poll?.eligibleVoterIds?.length ?? null;
  const content = {
    fullText: [original.title, original.description, typeof original.content === 'string' ? original.content : '',
      ...(original.sections ?? []).map((s: any) => `${s.title}\n${s.content}`)].filter(Boolean).map(text => richTextToPlain(String(text), true)).join('\n\n'),
    results: { pollId: poll?.id ?? null, options: (poll?.options ?? []).map((o: any) => ({ id: o.id, text: o.text,
      count: counted.results.find(r => r.candidateId === o.id)?.votes ?? 0 })), ballotsCast: choices.length, eligibleCount,
      turnoutPercent: eligibleCount ? choices.length / eligibleCount * 100 : null, outcomeDate: poll?.endDate ?? null,
      outcome: poll ? counted.explanation : original.status, ...(method === 'ranked-choice' ? { rankedResult: counted } : {}) },
  };
  return { source: original, poll, content };
}

export async function submissionOutcome(v: ReplicaView, item: Record<string, any>, at = Date.now()): Promise<Record<string, any>> {
  const deadline = Date.parse(item.voteEndsAt ?? '');
  const votes = (await historicalView(v, Math.min(at, deadline - 1)).heads('submission-vote', d => d.submissionId === item.id))
    .filter(r => item.electorate?.includes(r.data.authorId) && typeof r.data.approve === 'boolean')
    .map(r => ({ userId: r.data.authorId, approve: r.data.approve, createdAt: r.data.updatedAt ?? r.data.createdAt }));
  const seconds = [...new Set([item.suggestedById, ...votes.filter(r => r.approve).map(r => r.userId)])];
  let status = item.status;
  if (status === 'voting' && Number.isFinite(deadline) && at >= deadline) {
    const approvals = votes.filter(r => r.approve).length;
    const result = evaluateBinaryDecision({ forCount: approvals, againstCount: votes.length - approvals, ballotsCast: votes.length,
      eligibleCount: item.electorate.length, quorumPercent: item.ruleSnapshot?.quorumPercent ?? 0 });
    status = result.passed && seconds.length >= (item.ruleSnapshot?.secondsRequired ?? 1) ? 'approved' : 'rejected';
  }
  return { ...item, status, votes, seconds };
}

export async function automaticSubmissionPlan(v: ReplicaView, proposalId: string, accountId: string, at = Date.now()) {
  v = historicalView(v, at);
  const proposal = (await v.head('proposal', proposalId))?.data;
  if (!proposal?.autoSubmitTo) return null;
  const completed = await completedSubmissionSource(v, 'proposal', proposalId, accountId, at);
  if (!completed.poll) return null;
  const options = completed.content.results.options;
  const forCount = options.find((o: any) => o.text === 'For')?.count;
  const againstCount = options.find((o: any) => o.text === 'Against')?.count;
  if (forCount === undefined || againstCount === undefined) return null;
  const rules = completed.poll.ruleSnapshot ?? await effectiveRules(v, proposal.communityId, at);
  if (!evaluateBinaryDecision({ forCount, againstCount, ballotsCast: completed.content.results.ballotsCast,
    eligibleCount: completed.content.results.eligibleCount ?? 0, quorumPercent: rules.quorumPercent,
    approvalThreshold: proposal.ruleChange ? rules.ruleChangeThresholdPercent / 100 : undefined }).passed) return null;
  const destination = (await v.head('institution', proposal.autoSubmitTo))?.data;
  if (!destination || destination.communityId !== proposal.communityId || !destination.active) throw new DeliveryError('Active community institution required', 404);
  return { id: `auto:${proposalId}:${completed.poll.id}:${destination.id}`, communityId: proposal.communityId, sourceType: 'proposal', sourceId: proposalId,
    institutionId: destination.id, institutionSnapshot: destination, title: proposal.title, content: completed.content,
    status: 'approved', automatic: true, suggestedById: proposal.ownerId, electorate: completed.poll.eligibleVoterIds ?? [],
    ruleSnapshot: rules, voteEndsAt: completed.poll.endDate, createdAt: new Date(at).toISOString(), approvedAt: new Date(at).toISOString() };
}

export function communityDelivery({ view: v, accountId: me, uuid, write }: DeliveryDependencies) {
  const now = () => new Date(Date.now()).toISOString();
  const data = async (type: string, id: string) => (await v.head(type, id))?.data;
  const member = async (communityId: string) => {
    if (!me) throw new DeliveryError('Unlock your account first', 401);
    const members = await membersOf(v, communityId);
    if (!members.has(me)) throw new DeliveryError('Members only', 403);
    return members;
  };
  const save = async (type: string, record: Record<string, any>) => {
    const previous = await v.head(type, record.id);
    await write({ ...record, type }, { previousCid: previous?.cid });
    return (await v.head(type, record.id))!.data;
  };
  const institution = async (communityId: string, id: string) => {
    const item = await data('institution', id);
    if (!item || item.communityId !== communityId || !item.active) throw new DeliveryError('Active community institution required', 404);
    return item;
  };
  const source = (sourceType: string, sourceId: string) => completedSubmissionSource(v, sourceType, sourceId, me);
  const load = async (id: string) => {
    const item = await data('submission', id);
    if (!item || !['poll', 'proposal'].includes(item.sourceType) || typeof item.institutionId !== 'string') throw new DeliveryError('Submission not found', 404);
    await member(item.communityId);
    return item;
  };
  const api = {
    async listInstitutions(communityId: string) {
      await member(communityId);
      return (await v.heads('institution', d => d.communityId === communityId && d.active)).map(r => r.data);
    },
    async saveInstitution(communityId: string, input: InstitutionInput, id?: string) {
      await member(communityId);
      const previous = id ? await institution(communityId, id) : undefined;
      const merged = { ...previous, ...input };
      if (typeof merged.name !== 'string' || !merged.name.trim() || merged.name.length > 200 ||
          !['manual', 'email', 'webhook'].includes(merged.deliveryType) || typeof merged.target !== 'string' || !merged.target.trim() || merged.target.length > 2000) throw new DeliveryError('Name, delivery type and destination are required');
      if (merged.deliveryType === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(merged.target)) throw new DeliveryError('Invalid email address');
      if (merged.deliveryType === 'webhook') {
        try { const url = new URL(merged.target); if (url.protocol !== 'https:' || url.username || url.password) throw new Error(); }
        catch { throw new DeliveryError('Webhook must be an HTTPS URL without credentials'); }
      }
      return save('institution', { ...previous, id: id ?? uuid(), communityId, name: merged.name.trim(), deliveryType: merged.deliveryType,
        target: merged.target.trim(), deliveryStatus: merged.deliveryType === 'manual' ? 'manual' : 'pending-delivery', active: true,
        createdById: previous?.createdById ?? me, createdAt: previous?.createdAt ?? now() });
    },
    async removeInstitution(communityId: string, id: string) {
      await member(communityId);
      return save('institution', { ...await institution(communityId, id), active: false });
    },
    completedSource: source,
    async suggest(input: { sourceType: string; sourceId: string; institutionId: string; communityId?: string }) {
      const completed = await source(input.sourceType, input.sourceId);
      const communityId = completed.source.communityId;
      if (input.communityId && input.communityId !== communityId) throw new DeliveryError('Source community mismatch');
      const destination = await institution(communityId, input.institutionId);
      const electorate = [...(await member(communityId)).keys()];
      const rules = await effectiveRules(v, communityId);
      const item = await save('submission', { id: uuid(), communityId, sourceType: input.sourceType, sourceId: input.sourceId,
        institutionId: destination.id, institutionSnapshot: destination, title: completed.source.title, content: completed.content,
        status: 'voting', suggestedById: me, electorate, ruleSnapshot: rules, createdAt: now(),
        voteEndsAt: new Date(Date.now() + rules.votingPeriodDays * 86400000).toISOString() });
      return api.get(item.id);
    },
    async get(id: string): Promise<any> {
      const item = await submissionOutcome(v, await load(id));
      const destination = item.institutionSnapshot ?? await data('institution', item.institutionId);
      return { ...item, institution: destination, institutionName: destination?.name ?? 'Removed institution', sourceTitle: item.title, mine: item.ownerId === me,
        myApproval: item.votes.find((vote: { userId: string; approve: boolean }) => vote.userId === me)?.approve ?? null };
    },
    async list(communityId: string): Promise<any[]> {
      await member(communityId);
      return Promise.all((await v.heads('submission', d => d.communityId === communityId && ['poll', 'proposal'].includes(d.sourceType) && typeof d.institutionId === 'string')).map(r => api.get(r.data.id)));
    },
    async vote(id: string, approve: boolean) {
      if (typeof approve !== 'boolean') throw new DeliveryError('approve must be boolean');
      const item = await api.get(id);
      if (item.status !== 'voting' || Date.now() >= Date.parse(item.voteEndsAt)) throw new DeliveryError('Submission vote is closed', 409);
      if (!item.electorate.includes(me)) throw new DeliveryError('Not in the snapshotted electorate', 403);
      const entryId = `${id}|${me}`;
      const previous = await v.head('submission-vote', entryId);
      await write({ type: 'submission-vote', id: entryId, submissionId: id, approve }, { previousCid: previous?.cid });
      return api.get(id);
    },
    async markSubmitted(id: string, note = '') {
      if (typeof note !== 'string' || note.length > 4000) throw new DeliveryError('Invalid delivery note');
      const item = await api.get(id);
      if (item.status !== 'approved') throw new DeliveryError('Only approved submissions can be marked submitted', 409);
      if (item.institution?.deliveryType !== 'manual') throw new DeliveryError('Delivery adapter not yet available', 409);
      if (item.ownerId !== me) throw new DeliveryError('The package creator must record delivery on this signed submission', 403);
      const stored = await data('submission', id);
      await save('submission', { ...stored, status: 'submitted', submittedAt: now(), submittedById: me, deliveryNote: note });
      return api.get(id);
    },
    async automatic(proposalId: string) {
      const plan = await automaticSubmissionPlan(v, proposalId, me);
      if (!plan) return null;
      if (await data('submission', plan.id)) return api.get(plan.id);
      await save('submission', plan);
      return api.get(plan.id);
    },
  };
  return api;
}
