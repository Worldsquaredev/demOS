import { membersOf, effectiveRules, electionTerms, candidateName } from '../../vendor/core/records/views';
import { writeRecord } from '../write';
import { ApiError, me, memberOf, uuid, view } from './common';
import { getVote, type VoteDetail } from './votes';

export type ElectionMethod = 'FIRST_PAST_THE_POST' | 'MAJORITY' | 'RANKED_CHOICE';
export interface ElectionInput {
  title: string;
  description: string;
  electionType: ElectionMethod;
  startDate: string;
  endDate: string;
  terms: string[];
  anonymous: boolean;
}
export interface Nominee {
  accountId: string;
  name: string;
  statement: string;
  approved: boolean;
  mine: boolean;
}
export interface ElectionManagement {
  owner: boolean;
  draft: boolean;
  canNominate: boolean;
  canCancel: boolean;
  startDate: string;
  endDate: string;
  nominees: Nominee[];
  terms: string[];
  title: string;
  description: string;
  electionType: ElectionMethod;
  anonymous: boolean;
}

async function electionRecord(id: string) {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  await getVote('election', id);
  const v = view();
  const record = await v.head('election', id);
  if (!record) throw new ApiError('not-found');
  return { my, v, record };
}

export async function createElection(communityId: string, input: ElectionInput): Promise<VoteDetail> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  if (!(await memberOf(v, communityId, my))) throw new ApiError('members-only');
  const community = await v.head('community', communityId);
  if (!community) throw new ApiError('invalid', "Elections need a real community; they can't be held in Global.");
  const start = Date.parse(input.startDate), end = Date.parse(input.endDate);
  if (input.title.trim().length < 3 || input.title.trim().length > 100 ||
      input.description.trim().length < 10 || input.description.length > 5000 ||
      !['FIRST_PAST_THE_POST', 'MAJORITY', 'RANKED_CHOICE'].includes(input.electionType) ||
      !Number.isFinite(start) || !Number.isFinite(end) || start <= Date.now() || end <= start ||
      input.terms.length < 1 || input.terms.length > 20 || input.terms.some(t => !t.trim() || t.length > 1000)) {
    throw new ApiError('invalid', 'Add a title (3–100 characters), description (10–5,000), terms, and a future voting window.');
  }
  const id = uuid();
  await writeRecord({ type: 'election', id, communityId, title: input.title.trim(), description: input.description.trim(),
    electionType: input.electionType, startDate: new Date(start).toISOString(), endDate: new Date(end).toISOString(),
    terms: input.terms.map(t => t.trim()), anonymous: true, isPublic: community.data.visibility !== 'private',
    finality: 'sealed',
    status: 'DRAFT', createdBy: my, nominationOpen: true,
  });
  return getVote('election', id);
}

export async function electionManagement(id: string): Promise<ElectionManagement> {
  const { my, v, record } = await electionRecord(id);
  const d = record.data;
  const owner = d.ownerId === my;
  const draft = d.status === 'DRAFT';
  const nominations = await v.heads('candidacy', c => c.electionId === id && c.status !== 'withdrawn');
  const approvals = await v.heads('candidacy-approval', a => a.electionId === id && a.approved === true);
  const approved = new Set(approvals.map(a => a.data.candidateId));
  const nominees = await Promise.all(nominations.filter(n => owner || approved.has(n.data.accountId ?? n.data.authorId) || n.data.authorId === my).map(async n => {
    const accountId = n.data.accountId ?? n.data.authorId;
    return { accountId, name: await candidateName(v, accountId, n.data.name) ?? accountId,
      statement: n.data.statement ?? '', approved: approved.has(accountId), mine: accountId === my };
  }));
  return { owner, draft, canNominate: draft && await memberOf(v, d.communityId, my), nominees,
    // Canonical terms are the string list; 0.1.5 Windows records carry
    // {id, content, version} objects — normalize so the card never
    // renders a raw object.
    terms: electionTerms(d.terms),
    startDate: d.startDate, endDate: d.endDate, title: d.title, description: d.description,
    electionType: d.electionType, anonymous: d.anonymous === true,
    canCancel: owner && !['COMPLETED', 'CANCELLED', 'REJECTED'].includes(d.status) && Date.parse(d.endDate) > Date.now(),
  };
}

export async function nominateForElection(id: string, statement: string, withdraw = false): Promise<void> {
  const { my, v, record } = await electionRecord(id);
  if (record.data.status !== 'DRAFT') throw new ApiError('invalid', 'Nominations have closed.');
  if (!(await memberOf(v, record.data.communityId, my))) throw new ApiError('members-only');
  if (statement.length > 2000) throw new ApiError('invalid', 'Keep your statement within 2,000 characters.');
  const entryId = `${id}|${my}`;
  const previous = await v.head('candidacy', entryId);
  await writeRecord({ type: 'candidacy', id: entryId, electionId: id, accountId: my,
    statement: statement.trim(), status: withdraw ? 'withdrawn' : 'nominated',
  }, { previousCid: previous?.cid });
}

export async function approveNominee(id: string, candidateId: string, approved: boolean): Promise<void> {
  const { my, v, record } = await electionRecord(id);
  if (record.data.ownerId !== my) throw new ApiError('invalid', 'Only the creator can approve candidates.');
  if (record.data.status !== 'DRAFT') throw new ApiError('invalid', 'The candidate list is frozen.');
  const entryId = `${id}|${candidateId}`;
  const previous = await v.head('candidacy-approval', entryId);
  await writeRecord({ type: 'candidacy-approval', id: entryId, electionId: id, candidateId, approved }, { previousCid: previous?.cid });
}

export async function updateElectionDetails(id: string, title: string, description: string, terms: string[], options: { electionType?: ElectionMethod; anonymous?: boolean } = {}): Promise<void> {
  const { my, record } = await electionRecord(id);
  if (record.data.ownerId !== my || record.data.status !== 'DRAFT') throw new ApiError('invalid', 'Only the creator can edit a draft election.');
  if (title.trim().length < 3 || title.trim().length > 100 || description.trim().length < 10 || description.length > 5000 ||
      terms.length < 1 || terms.length > 20 || terms.some(t => !t.trim() || t.length > 1000)) {
    throw new ApiError('invalid', 'Check the title (3–100 characters), description (10–5,000), and terms (1–20, up to 1,000 each).');
  }
  if (options.anonymous === false && record.data.anonymous === true) throw new ApiError('invalid', 'New elections use anonymous ballots.');
  if (options.electionType && !['FIRST_PAST_THE_POST', 'MAJORITY', 'RANKED_CHOICE'].includes(options.electionType)) throw new ApiError('invalid', 'Choose a supported counting method.');
  await writeRecord({ ...record.data, ...options, title: title.trim(), description: description.trim(), terms: terms.map(t => t.trim()) }, { previousCid: record.cid });
}

export async function updateElectionWindow(id: string, startDate: string, endDate: string): Promise<void> {
  const { my, record } = await electionRecord(id);
  if (record.data.ownerId !== my || record.data.status !== 'DRAFT') throw new ApiError('invalid', 'Only the creator can edit a draft election.');
  const start = Date.parse(startDate), end = Date.parse(endDate);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start <= Date.now() || end <= start) {
    throw new ApiError('invalid', 'Choose a future start date and a later end date.');
  }
  await writeRecord({ ...record.data, startDate: new Date(start).toISOString(), endDate: new Date(end).toISOString() }, { previousCid: record.cid });
}

export async function cancelElection(id: string): Promise<void> {
  const { my, record } = await electionRecord(id);
  const d = record.data;
  if (d.ownerId !== my) throw new ApiError('invalid', 'Only the creator can cancel this election.');
  if (['COMPLETED', 'CANCELLED', 'REJECTED'].includes(d.status) || Date.parse(d.endDate) <= Date.now()) {
    throw new ApiError('invalid', 'This election is finished.');
  }
  await writeRecord({ ...d, status: 'CANCELLED', nominationOpen: false }, { previousCid: record.cid });
}

export async function scheduleElection(id: string): Promise<void> {
  const { my, v, record } = await electionRecord(id);
  const d = record.data;
  if (d.ownerId !== my) throw new ApiError('invalid', 'Only the creator can schedule voting.');
  if (d.status !== 'DRAFT') throw new ApiError('invalid', 'Only draft elections can be scheduled.');
  if (!(await memberOf(v, d.communityId, my))) throw new ApiError('members-only');
  if (!Number.isFinite(Date.parse(d.startDate)) || !Number.isFinite(Date.parse(d.endDate)) ||
      Date.parse(d.startDate) <= Date.now() || Date.parse(d.endDate) <= Date.parse(d.startDate)) {
    throw new ApiError('invalid', 'Voting needs a future start date and a later end date.');
  }
  const now = Date.now();
  const members = await membersOf(v, d.communityId, now);
  const management = await electionManagement(id);
  const candidates = management.nominees.filter(c => c.approved && members.has(c.accountId));
  if (candidates.length < 2) throw new ApiError('invalid', 'At least two approved candidates must still be community members.');
  const rules = await effectiveRules(v, d.communityId, now);
  const community = await v.head('community', d.communityId);
  const eligibleVoterIds = [...members].filter(([, joinedAt]) => community?.data.visibility === 'private' || joinedAt <= now - rules.votingCooldownDays * 86_400_000).map(([accountId]) => accountId);
  await writeRecord({ ...d, status: 'SCHEDULED', nominationOpen: false,
    candidateSnapshotIds: candidates.map(c => c.accountId), eligibleVoterIds,
  }, { previousCid: record.cid });
}
