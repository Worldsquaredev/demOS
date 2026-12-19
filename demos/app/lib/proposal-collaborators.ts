import { pollStorage } from '@/lib/hybrid-storage-poll-vote';

// The one collaborator model, shared by every proposal sub-route.
// Records live on proposal.collaborators:
//   { id, userId, role, invitedById, invitedAt, acceptedAt, status }
// status: 'pending' | 'accepted' | 'declined' | 'revoked'
// roles: 'admin' | 'editor' | 'viewer' | 'commenter'
// Records written before invitations existed carry no status — an
// acceptedAt timestamp marks them as accepted, anything else defaults
// to pending so an old record can never grant quiet access.

export const COLLABORATOR_ROLES = ['admin', 'editor', 'viewer', 'commenter'] as const;
export type CollaboratorRole = (typeof COLLABORATOR_ROLES)[number];

export const PROPOSAL_FROZEN_MESSAGE = 'This proposal is frozen because voting has opened.';

export const collaboratorStatus = (c: any): 'pending' | 'accepted' | 'declined' | 'revoked' =>
  c?.status ?? (c?.acceptedAt ? 'accepted' : 'pending');

export const findCollaborator = (proposal: any, collaboratorId: string) =>
  (proposal?.collaborators ?? []).find(
    (c: any) => c.userId === collaboratorId || c.id === collaboratorId
  ) ?? null;

/** The caller's effective role — 'author', an accepted collaborator
    role, or null. Pending/declined/revoked invitations grant nothing. */
export const roleOf = (proposal: any, userId: string | null | undefined) => {
  if (!userId) return null;
  if (proposal?.authorId === userId) return 'author';
  const record = findCollaborator(proposal, userId);
  return record && collaboratorStatus(record) === 'accepted' ? record.role ?? null : null;
};

/** Read access: the author, an accepted collaborator, or a pending
    invitee — who must be able to preview what they were invited to
    before they accept or decline. Declined and revoked records grant
    nothing: they are history, not access. Pending grants read only —
    every write path goes through roleOf, which requires 'accepted'. */
export const canAccessProposal = (proposal: any, userId: string | null | undefined) => {
  if (!userId) return false;
  if (proposal?.authorId === userId) return true;
  const record = findCollaborator(proposal, userId);
  if (!record) return false;
  const status = collaboratorStatus(record);
  return status === 'accepted' || status === 'pending';
};

/** Editing and collaborator management freeze the moment any poll is
    linked to this proposal — everyone votes on what they saw. */
export const isProposalFrozen = async (proposalId: string): Promise<boolean> => {
  const polls = await pollStorage.getAll().catch(() => []);
  return polls.some((p: any) => p.proposalId === proposalId);
};
