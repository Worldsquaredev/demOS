/**
 * Read-side reconstruction: turn per-account ADR-033 entries back into
 * the array fields the current UI expects (collaborators[], seconds[]).
 * Storage never holds these arrays — they are computed views.
 */
import { serverView } from './server-view';
import { entryHead } from '../../../lib/core/records/views';
import { resolveHead } from '../../../lib/core/records/heads';
import type { SignedObject } from '../../../lib/hybrid/storage/types';

const STATUS_MAP: Record<string, string> = {
  invited: 'pending',
  accepted: 'accepted',
  declined: 'declined',
  revoked: 'revoked',
};

/** collaborators[] in the legacy proposal-doc shape. */
export async function collaboratorsOf(proposalId: string): Promise<any[]> {
  // 'revoked' entries are removals — hidden from the compat list like
  // the old hard delete.
  const heads = await serverView.heads('collaboration', (d) => d.proposalId === proposalId);
  return heads
    .filter((h: any) => h.data.status !== 'revoked')
    .map((h) => {
    const d = h.data;
    return {
      id: `${proposalId}|${d.collaboratorId}`,
      userId: d.collaboratorId,
      role: d.role,
        status: STATUS_MAP[d.status] ?? d.status,
      invitedById: d.authorId,
      invitedAt: d.createdAt,
      acceptedAt: d.status === 'accepted' ? d.updatedAt ?? d.createdAt : null,
    };
  });
}

/** seconds[] — account ids with an active second entry. */
export async function secondsOf(proposalId: string): Promise<string[]> {
  const heads = await serverView.heads('second', (d) => d.proposalId === proposalId && d.active === true);
  return heads.map((h) => h.data.authorId as string);
}

/** Attach computed arrays so legacy helpers/UI keep working. */
export async function withEntries<T extends { id?: string } | null>(proposal: T): Promise<T> {
  if (!proposal?.id) return proposal;
  const [collabEntries, secondEntries] = await Promise.all([
    collaboratorsOf(proposal.id),
    secondsOf(proposal.id),
  ]);
  // Keep any arrays the doc already carries (legacy fixture/mock shapes
  // and pre-M2 stored docs) — entry-derived items merge in by userId.
  const existingCollabs = Array.isArray((proposal as any).collaborators)
    ? (proposal as any).collaborators : [];
  const byUser = new Map(existingCollabs.map((c: any) => [c.userId ?? c.id, c]));
  for (const c of collabEntries) if (!byUser.has(c.userId)) byUser.set(c.userId, c);
  const existingSeconds = Array.isArray((proposal as any).seconds)
    ? (proposal as any).seconds : [];
  const seconds = [...new Set([...existingSeconds, ...secondEntries])];
  return { ...(proposal as any), collaborators: [...byUser.values()], seconds } as T;
}
