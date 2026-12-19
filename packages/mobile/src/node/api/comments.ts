/**
 * Comments — semantics of commentStorage.getForTarget
 * (lib/hybrid-storage-social.ts) behind GET /api/comments: top-level
 * comments on the target, replies are their own `comment` records with
 * `parentId`, `deleted: true` tombstones are hidden, oldest first. The
 * thread inherits the target's visibility (unreadable == not found).
 */
import { canReadProposal } from './proposals';
import { writeRecord, RecordRejected } from '../write';
import { ApiError, byCreatedAsc, me, profileName, uuid, view } from './common';

export interface CommentItem {
  id: string;
  authorId: string | null;
  authorName: string | null;
  body: string;
  createdAt: string | null;
  edited: boolean;
  /** True when the unlocked account authored this comment. */
  mine: boolean;
  replies: CommentItem[];
}

export async function listComments(proposalId: string): Promise<CommentItem[]> {
  if (!(await canReadProposal(proposalId))) throw new ApiError('not-found');
  const v = view();
  const all = (await v.heads('comment')).map((c) => c.data);
  const my = me();
  const onTarget = (c: any) => c.targetId === proposalId || c.proposalId === proposalId;
  const item = async (c: any): Promise<CommentItem> => ({
    id: c.id,
    authorId: c.authorId ?? null,
    authorName: await profileName(v, c.authorId),
    body: typeof c.body === 'string' ? c.body : typeof c.content === 'string' ? c.content : '',
    createdAt: c.createdAt ?? null,
    edited: !!c.updatedAt && c.updatedAt !== c.createdAt,
    mine: !!my && (c.authorId === my || c.userId === my),
    replies: [],
  });
  const out: CommentItem[] = [];
  const top = all.filter((c) => onTarget(c) && !c.parentId && !c.deleted).sort(byCreatedAsc);
  for (const c of top) {
    const it = await item(c);
    const replies = all.filter((r) => r.parentId === c.id && !r.deleted).sort(byCreatedAsc);
    for (const r of replies) it.replies.push(await item(r));
    out.push(it);
  }
  return out;
}

/* ============================ M5b writes ============================ */

const wrapRejected = (e: unknown): never => {
  if (e instanceof RecordRejected) {
    throw new ApiError(e.reason === 'device-locked' ? 'device-locked' : 'rejected', e.reason);
  }
  throw e;
};

/** POST /api/comments on a proposal target. Replies are the replier's
 *  own comment record carrying parentId + the PROPOSAL as
 *  targetType/targetId — the engine resolves the parent comment and
 *  applies the proposal's access rule (validators.ts:510). The record
 *  carries `communityId` copied from the proposal so member replies
 *  satisfy the engine's memberOk branch, plus `content` mirroring the
 *  web's field (the engine itself validates `body`, 1–5000 chars). */
export async function addComment(
  proposalId: string, body: string, parentId?: string,
): Promise<CommentItem[]> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const text = (body ?? '').trim();
  if (!text || text.length > 5000) throw new ApiError('invalid', 'bad-body');
  const v = view();
  const p = await v.head('proposal', proposalId);
  if (!p) throw new ApiError('rejected', 'missing-target');
  if (!(await canReadProposal(proposalId))) throw new ApiError('not-found');
  if (parentId) {
    const parent = await v.head('comment', parentId);
    if (!parent) throw new ApiError('not-found');
  }
  try {
    await writeRecord({
      type: 'comment', id: uuid(),
      targetType: 'proposal', targetId: proposalId, proposalId,
      ...(p.data.communityId ? { communityId: p.data.communityId } : {}),
      body: text, content: text,
      parentId: parentId ?? null,
      userId: my,
    });
  } catch (e) { wrapRejected(e); }
  return listComments(proposalId);
}

/** PATCH /api/comments/[id] — author only; a new version with new body. */
export async function editComment(id: string, body: string): Promise<void> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const text = (body ?? '').trim();
  if (!text || text.length > 5000) throw new ApiError('invalid', 'bad-body');
  const v = view();
  const head = await v.head('comment', id);
  if (!head) throw new ApiError('not-found');
  if ((head.data.authorId ?? head.data.userId) !== my) {
    throw new ApiError('rejected', 'not-author');
  }
  const { authorId, chainSeq, updatedAt, createdAt, ...rest } = head.data;
  try {
    await writeRecord(
      { ...rest, id, type: 'comment', body: text, content: text },
      { previousCid: head.cid });
  } catch (e) { wrapRejected(e); }
}

/** DELETE /api/comments/[id] — same-author `deleted: true` tombstone.
 *  The engine accepts it without the body check (validators.ts:508). */
export async function deleteComment(id: string): Promise<void> {
  const my = me();
  if (!my) throw new ApiError('device-locked');
  const v = view();
  const head = await v.head('comment', id);
  if (!head) throw new ApiError('not-found');
  if ((head.data.authorId ?? head.data.userId) !== my) {
    throw new ApiError('rejected', 'not-author');
  }
  const { authorId, chainSeq, updatedAt, createdAt, ...rest } = head.data;
  try {
    await writeRecord(
      { ...rest, id, type: 'comment', deleted: true },
      { previousCid: head.cid });
  } catch (e) { wrapRejected(e); }
}
