import hybridStorage from './hybrid-storage';
import { pickHeads } from './crdt-merge';
import { v4 as uuidv4 } from 'uuid';
import { proposalStorage } from './hybrid-storage-proposal';
import { pollStorage } from './hybrid-storage-poll-vote';
import { electionStorage } from './hybrid-storage-election';
import { submissionStorage } from './hybrid-storage-submission';
import { communityStorage } from './hybrid-storage-community';
import { canAccessProposal } from './proposal-collaborators';
import { canViewPoll } from './poll-visibility';
import { canViewElection } from './election-visibility';

// Social objects: comment / like / share. Comments embed replies[]
// (parentId on child comments also supported for flat clients);
// gamification services already query these types — this adapter makes
// them real.
const unwrap = (r: any) => ({ ...(r.data ?? r), cid: r.cid });
const heads = async (type: string) =>
  pickHeads(await hybridStorage.query<any>(type)).map(unwrap);

async function commentTargetType(targetId: string): Promise<string | undefined> {
  if (await proposalStorage.get(targetId).catch(() => null)) return 'proposal';
  if (await pollStorage.get(targetId).catch(() => null)) return 'poll';
  if (await electionStorage.get(targetId).catch(() => null)) return 'election';
  if (await submissionStorage.get(targetId).catch(() => null)) return 'submission';
  return undefined;
}

export const commentStorage = {
  /** Comments for a target (proposal/poll/election/submission id).
      Replies are their own comment records (parentId); each author writes
      only their own — they're assembled into replies[] for the UI. */
  async getForTarget(targetId: string) {
    const all = await heads('comment');
    const onTarget = (c: any) =>
      c.targetId === targetId || c.proposalId === targetId ||
      c.pollId === targetId || c.electionId === targetId ||
      c.submissionId === targetId;
    const top = all.filter((c: any) => onTarget(c) && !c.parentId);
    const repliesOf = (pid: string) =>
      all.filter((c: any) => c.parentId === pid && !c.deleted)
        .sort((a: any, b: any) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
    return top
      .map((c: any) => ({ ...c, replies: [...(c.replies ?? []), ...repliesOf(c.id)] }))
      .filter((c: any) => !c.deleted)
      .sort((a: any, b: any) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  },
  async get(id: string) {
    return (await heads('comment')).find((c: any) => c.id === id) ?? null;
  },
  async create(comment: any) {
    const id = comment.id ?? uuidv4();
    const data = {
      ...comment,
      id,
      // The record engine validates `body` and resolves the target by
      // `targetType`; the UI reads `content`, so keep both in step.
      body: comment.body ?? comment.content,
      targetType: comment.targetType ?? (comment.parentId ? undefined : await commentTargetType(comment.targetId)),
      replies: comment.replies ?? [],
      likes: comment.likes ?? 0,
      createdAt: comment.createdAt ?? new Date().toISOString(),
    };
    const { writeRecord } = await import('./records/write');
    await writeRecord({ ...data, type: 'comment', authorId: comment.userId });
    return data;
  },
  /** A reply is the replier's own comment record carrying parentId — the
      parent (owned by its author) is never rewritten. */
  async addReply(parentId: string, reply: any) {
    const parent = await this.get(parentId);
    if (!parent) return null;
    const r = { id: uuidv4(), parentId, likes: 0, createdAt: new Date().toISOString(), ...reply };
    await this.create({
      ...r,
      targetId: parent.targetId, targetType: parent.targetType,
      proposalId: parent.proposalId, pollId: parent.pollId,
      electionId: parent.electionId, submissionId: parent.submissionId,
    });
    return { parent, reply: r };
  },
  /** Author-only edit: a new version of the same comment record. */
  async edit(id: string, fields: Record<string, any>) {
    const parent = await this.get(id);
    if (!parent) return null;
    const { writeRecord } = await import('./records/write');
    const { serverView } = await import('./records/server-view');
    const head = await serverView.head('comment', id);
    const { cid, ...data } = parent;
    const next = { ...data, ...fields, ...(typeof fields.content === 'string' ? { body: fields.content } : {}) };
    await writeRecord({ ...next, id, type: 'comment', updatedAt: new Date().toISOString() }, { previousCid: head?.cid });
    return next;
  },
  /** Deletion is a `deleted: true` tombstone — it syncs; signed history stays. */
  async delete(id: string) {
    return this.edit(id, { deleted: true });
  },
};

const engagement = (type: 'like' | 'share') => ({
  /** Toggle/create for a target; one per (userId, targetId) for likes. */
  async forTarget(targetId: string) {
    return (await heads(type)).filter((x: any) => x.targetId === targetId);
  },
  async getForUser(userId: string, targetId: string) {
    return (await this.forTarget(targetId)).find((x: any) => x.userId === userId) ?? null;
  },
  async create(userId: string, targetId: string, fields: Record<string, any> = {}) {
    // ADR 033: per-account entry `targetId|accountId`; likes carry
    // `active` (a new version toggles), shares are immutable.
    const id = `${targetId}|${userId}`;
    const { serverView } = await import('./records/server-view');
    const { writeRecord } = await import('./records/write');
    const head = await serverView.head(type, id);
    const data = {
      ...fields, type, id, accountId: userId, userId, targetId,
      ...(type === 'like' ? { active: true } : {}),
      createdAt: new Date().toISOString(),
    };
    await writeRecord(data, { previousCid: head?.cid });
    return data;
  },
  async delete(id: string) {
    const versions = (await hybridStorage.query<any>(type))
      .filter((o: any) => (o.data as any)?.id === id);
    const results = await Promise.all(versions.map((o: any) => hybridStorage.delete(o.cid)));
    return results.some(Boolean);
  },
});

export const likeStorage = engagement('like');
export const shareStorage = engagement('share');

// Content flags — the moderation layer. One report per (userId, targetId);
// category drives the visibility outcome (see lib/moderation.ts).
// ── Comment access + projection ─────────────────────────────────────
// A comment thread inherits the visibility of its target: private
// proposals/polls/elections/submissions must not leak their discussion
// to outsiders (previously any targetId was anonymously readable).

const isCommunityMember = (userId: string | null | undefined) =>
  (communityId: string) =>
    userId ? communityStorage.isMember(communityId, userId).catch(() => false) : Promise.resolve(false);

const isSubmissionRecipient = (s: any, userId: string | null | undefined, email?: string | null) =>
  (s.metadata?.recipients ?? []).some((r: any) =>
    (typeof r === 'string' ? r : r?.email ?? r?.userId) === userId ||
    (email && (typeof r === 'string' ? r : r?.email) === email)
  );

/** May this caller read (and therefore post on) the comment thread of
    the given target? Unknown or invisible targets are treated alike so
    the response cannot distinguish "private" from "missing". */
export const canReadCommentTarget = async (
  targetId: string,
  userId: string | null | undefined,
  email?: string | null
): Promise<boolean> => {
  const proposal = await proposalStorage.get(targetId).catch(() => null);
  if (proposal) {
    if (canAccessProposal(proposal, userId)) return true;
    return !!(
      proposal.communityId &&
      userId &&
      (await communityStorage.isMember(proposal.communityId, userId).catch(() => false))
    );
  }
  const poll = await pollStorage.get(targetId).catch(() => null);
  if (poll) return canViewPoll(poll, userId, isCommunityMember(userId));
  const election = await electionStorage.get(targetId).catch(() => null);
  if (election) return canViewElection(election, userId, isCommunityMember(userId));
  const submission = await submissionStorage.get(targetId).catch(() => null);
  if (submission) {
    return submission.createdBy === userId || isSubmissionRecipient(submission, userId, email);
  }
  return false;
};

/** Public comment shape: name/avatar are public identity; the author's
    email address never leaves the server. */
export const sanitizeComment = (c: any) => ({
  ...c,
  user: c?.user
    ? { id: c.user.id ?? null, name: c.user.name ?? null, image: c.user.image ?? null }
    : c?.user ?? null,
  replies: (c?.replies ?? []).map((r: any) => ({
    ...r,
    user: r?.user
      ? { id: r.user.id ?? null, name: r.user.name ?? null, image: r.user.image ?? null }
      : r?.user ?? null,
  })),
});

export const REPORT_TARGET_TYPES = ['comment', 'proposal', 'poll', 'election', 'submission', 'account', 'community'] as const;
export async function canReportTarget(targetId: string, targetType: string, userId: string, email?: string | null) {
  if (targetType === 'community') {
    // Round three: a group can be reported for claiming a place.
    const { serverView } = await import('./records/server-view');
    return targetId !== 'global' && !!(await serverView.head('community', targetId));
  }
  if (targetType === 'account') {
    const { serverView } = await import('./records/server-view');
    return (await serverView.heads('sigchain-link', d => d.op === 'genesis' && d.accountId === targetId)).length > 0;
  }
  if (targetType === 'comment') {
    const comment = await commentStorage.get(targetId) ??
      (await heads('comment')).find((c: any) => (c.replies ?? []).some((r: any) => r.id === targetId));
    const parentId = comment && (comment.targetId ?? comment.proposalId ?? comment.pollId ?? comment.electionId ?? comment.submissionId);
    return !!parentId && canReadCommentTarget(parentId, userId, email);
  }
  if (targetType === 'proposal') {
    const p = await proposalStorage.get(targetId);
    return !!p && (canAccessProposal(p, userId) || !!(p.communityId && await communityStorage.isMember(p.communityId, userId)));
  }
  if (targetType === 'poll') {
    const p = await pollStorage.get(targetId);
    return !!p && canViewPoll(p, userId, isCommunityMember(userId));
  }
  if (targetType === 'election') {
    const e = await electionStorage.get(targetId);
    return !!e && canViewElection(e, userId, isCommunityMember(userId));
  }
  if (targetType === 'submission') {
    const s = await submissionStorage.get(targetId);
    return !!s && (s.createdBy === userId || isSubmissionRecipient(s, userId, email));
  }
  return false;
}

export const reportStorage = {
  async forTarget(targetId: string, targetType?: string) {
    return (await heads('report')).filter((r: any) => r.targetId === targetId &&
      (!targetType || (r.targetType ?? 'comment') === targetType));
  },
  async getAll() {
    return heads('report');
  },
  async create(userId: string, fields: Record<string, any>) {
    // One flag per user per target — dedupe by replacing.
    const existing = (await this.forTarget(fields.targetId, fields.targetType ?? 'comment'))
      .find((r: any) => r.userId === userId);
    const data = {
      ...fields, type: 'report',
      id: `${fields.targetType ?? 'unknown'}|${fields.targetId ?? 'unknown'}|${userId}`,
      accountId: userId, userId,
      createdAt: new Date().toISOString(),
    };
    // Reports are immutable per-account entries: a repeat flag by the same
    // account is a no-op (the first one stands).
    if (!existing) {
      await (await import('./records/write')).writeRecord(data).catch((e: any) => {
        if (e?.reason === 'id-exists') return null;
        throw e;
      });
    }
    return data;
  },
};
