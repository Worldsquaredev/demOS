import { v4 as uuid } from 'uuid';
import { communityDelivery, DeliveryError } from '../../lib/core/community-delivery';
import { serverView } from './records/server-view';
import { writeRecord } from './records/write';
import { communityStorage } from './hybrid-storage-community';
import { communitySubmissionStorage as legacySubmissions, institutionStorage as legacyInstitutions } from './community-submissions';

export { DeliveryError as SubmissionError };
export type { Institution, ResultsPackage, CommunitySubmission } from './community-submissions';
const service = (userId: string) => communityDelivery({ view: serverView, accountId: userId, uuid, write: writeRecord });
export const institutionStorage = {
  async get(id: string) { return (await serverView.head('institution', id))?.data ?? await legacyInstitutions.get(id); },
};
export const communitySubmissionStorage = {
  async get(id: string) {
    const current = (await serverView.head('submission', id))?.data;
    if (current?.sourceType && current.institutionId) return current;
    const legacy = await legacySubmissions.get(id);
    return legacy ? { ...legacy, legacyReadOnly: true } : null;
  },
};
export const requireSubmissionMember = async (communityId: string, userId: string) => {
  if (!(await communityStorage.isMember(communityId, userId))) throw new DeliveryError('Members only', 403);
  return communityStorage.get(communityId);
};
export const listInstitutions = async (communityId: string, userId: string) => {
  const current = await service(userId).listInstitutions(communityId);
  const ids = new Set((await serverView.heads('institution', d => d.communityId === communityId)).map(r => r.data.id));
  const legacy = (await legacyInstitutions.all()).filter(r => r.communityId === communityId && r.active && !ids.has(r.id));
  return [...current, ...legacy.map(r => ({ ...r, legacyReadOnly: true }))];
};
export const saveInstitution = async (communityId: string, userId: string, input: any, id?: string) => {
  if (id && !(await serverView.head('institution', id))) {
    await requireSubmissionMember(communityId, userId);
    const legacy = await legacyInstitutions.get(id);
    if (!legacy?.active || legacy.communityId !== communityId) throw new DeliveryError('Institution not found', 404);
    return communityDelivery({ view: serverView, accountId: userId, uuid: () => id, write: writeRecord }).saveInstitution(communityId, { ...legacy, ...input });
  }
  return service(userId).saveInstitution(communityId, input, id);
};
export const removeInstitution = async (communityId: string, userId: string, id: string) => {
  if (!(await serverView.head('institution', id))) await saveInstitution(communityId, userId, {}, id);
  return service(userId).removeInstitution(communityId, id);
};
export const completedSubmissionSource = async (sourceType: string, sourceId: string, userId: string) => {
  const result = await service(userId).completedSource(sourceType, sourceId);
  return { ...result, community: (await communityStorage.get(result.source.communityId))! };
};
export const suggestSubmission = async (userId: string, input: any) => {
  if (!input || typeof input !== 'object') throw new DeliveryError('Invalid submission');
  if (!(await serverView.head('institution', input.institutionId))) {
    const completed = await service(userId).completedSource(input.sourceType, input.sourceId);
    if (input.communityId && input.communityId !== completed.source.communityId) throw new DeliveryError('Source community mismatch');
    await saveInstitution(completed.source.communityId, userId, {}, input.institutionId);
  }
  return service(userId).suggest(input);
};
export const getCommunitySubmission = async (id: string, userId: string) => {
  const item = await communitySubmissionStorage.get(id);
  if (!item) throw new DeliveryError('Submission not found', 404);
  if (!item.legacyReadOnly) return service(userId).get(id);
  await requireSubmissionMember(item.communityId, userId);
  const institution = await institutionStorage.get(item.institutionId);
  return { ...item, institution, institutionName: institution?.name ?? 'Removed institution', sourceTitle: item.title };
};
export const listCommunitySubmissions = async (communityId: string, userId: string) => {
  const current = await service(userId).list(communityId);
  const ids = new Set(current.map(r => r.id));
  const legacy = (await legacySubmissions.all()).filter(r => r.communityId === communityId && !ids.has(r.id));
  return [...current, ...await Promise.all(legacy.map(r => getCommunitySubmission(r.id, userId)))];
};
export const voteOnSubmission = (id: string, userId: string, approve: any) => service(userId).vote(id, approve);
export const markSubmissionSubmitted = (id: string, userId: string, note?: any) => service(userId).markSubmitted(id, note);
export const ensureAutomaticSubmission = async (proposalId: string, userId: string) => {
  const proposal = await serverView.head('proposal', proposalId);
  if (proposal?.data.autoSubmitTo && !(await serverView.head('institution', proposal.data.autoSubmitTo))) {
    await service(userId).completedSource('proposal', proposalId);
    await saveInstitution(proposal.data.communityId, userId, {}, proposal.data.autoSubmitTo);
  }
  return service(userId).automatic(proposalId);
};
