import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage, proposalVersionStorage, serializeProposalMutation } from '@/lib/hybrid-storage-proposal';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { pollStorage } from '@/lib/hybrid-storage-poll-vote';
import { v4 as uuidv4 } from 'uuid';
import { normalizeAttachmentForStorage, proposalAttachmentStorage, removeAttachmentFile } from '@/lib/proposals/local-attachment-storage';
import hybridStorage from '@/lib/hybrid-storage';
import { planTagIds, commitTagPlan, resolveTagRefs } from '@/lib/hybrid-storage-tag';
import { canAccessProposal, roleOf } from '@/lib/proposal-collaborators';
import { withEntries } from '@/lib/records/entries';
import { StorageTransaction } from '@/lib/storage-transaction';
import { ensureAutomaticSubmission, SubmissionError } from '@/lib/community-delivery-service';

const normalizeSections = (raw: unknown, proposalId: string) => {
  if (!Array.isArray(raw) || raw.length > 50) return null;
  const sections = [];
  for (let i = 0; i < raw.length; i++) {
    const s = raw[i];
    if (!s || typeof s !== 'object') return null;
    const title = typeof s.title === 'string' ? s.title : '';
    const content = typeof s.content === 'string' ? s.content : '';
    if (title.length > 200 || content.length > 100_000) return null;
    // Attachments keep whitelisted metadata only; the stored URL is
    // always rebuilt to the canonical route so client-supplied
    // javascript:/remote URLs can never reach the page.
    const attachments = Array.isArray(s.attachments)
      ? s.attachments
          .map((a: any) => normalizeAttachmentForStorage(proposalId, a))
          .filter((a: any) => a !== null)
      : [];
    sections.push({
      id: typeof s.id === 'string' ? s.id : `section-${i}`,
      title,
      content,
      order: typeof s.order === 'number' ? s.order : i,
      attachments,
    });
  }
  return sections;
};

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// GET /api/proposals/[id] - Get a proposal by ID
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { id } = await params;
    const proposal = await withEntries(await proposalStorage.get(id));
    if (!proposal) return new NextResponse('Proposal not found', { status: 404 });
    // Authors and collaborators can read it; so can members of the
    // community it's linked to (community rules may narrow this later).
    if (!canAccessProposal(proposal, userId)) {
      const memberAccess = proposal.communityId
        ? await communityStorage.isMember(proposal.communityId, userId)
        : false;
      if (!memberAccess) return new NextResponse('Forbidden', { status: 403 });
    }

    // Lazy close/pass evaluation uses the domain's snapshotted electorate.
    // Open sources are deliberately a no-op; this must not prevent reading.
    try {
      await ensureAutomaticSubmission(id, userId);
    } catch (error) {
      if (!(error instanceof SubmissionError)) console.error('Automatic submission failed:', error);
    }

    // tagIds are the stored form; readers get them resolved to {id,name}.
    const tags = await resolveTagRefs(proposal.tagIds);
    // 5b/G: derived outcome line (stage polls, challenge, review) —
    // never stored, so it is always honest about the records held.
    const { serverView } = await import('@/lib/records/server-view');
    const { proposalOutcome } = await import('../../../../lib/core/governance/outcome');
    const outcome = proposal.communityId
      ? await proposalOutcome(serverView, id).catch(() => null)
      : null;
    return NextResponse.json({ ...proposal, tags, outcome });
  } catch (error) {
    console.error('Error fetching proposal:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// PUT /api/proposals/[id] - Update a proposal
export const PUT = serializeProposalMutation(put);
async function put(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const transaction = new StorageTransaction();
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const body = await request.json();
    const { title, description, status, content, communityId, sections, tags } = body;
    const { id } = await params;
    const stored = await proposalStorage.get(id);
    if (!stored) return new NextResponse('Proposal not found', { status: 404 });
    const proposal = await withEntries(stored); // collaborators[] is computed now

    const role = roleOf(proposal, userId);
    const canEdit = role === 'author' || role === 'admin' || role === 'editor';
    if (!canEdit) return new NextResponse('Forbidden', { status: 403 });

    if (title !== undefined && (typeof title !== 'string' || title.trim().length === 0 || title.length > 200)) {
      return new NextResponse('Invalid title', { status: 400 });
    }
    if (description !== undefined && (typeof description !== 'string' || description.length > 2000)) {
      return new NextResponse('Invalid description', { status: 400 });
    }
    if (status !== undefined && !['draft', 'in_review', 'published', 'archived'].includes(status)) {
      return new NextResponse('Invalid status', { status: 400 });
    }
    if (communityId !== undefined && communityId !== null && (typeof communityId !== 'string' || communityId.length === 0)) {
      return new NextResponse('Invalid community', { status: 400 });
    }
    if (content !== undefined && (content === null || typeof content !== 'object' || JSON.stringify(content).length > 100_000)) {
      return new NextResponse('Invalid content', { status: 400 });
    }
    const normalizedSections = sections === undefined ? undefined : normalizeSections(sections, id);
    if (sections !== undefined && normalizedSections === null) {
      return new NextResponse('Invalid sections', { status: 400 });
    }
    // Tags: a mix of existing tag ids and new names — ids resolve first,
    // names dedupe by slug or are created for this user (max 20). This
    // phase is pure validation/planning: NOTHING is written yet, so a
    // rejected save (400/403/409) leaves the tag catalog untouched.
    const tagPlan = tags === undefined ? undefined : await planTagIds(tags);
    if (tags !== undefined && tagPlan === null) {
      return new NextResponse('Invalid tags', { status: 400 });
    }

    // Editing freezes the moment any poll is linked to this proposal, so
    // everyone votes on the text they saw. 5c/A: governed (non-classic,
    // non-ruleChange) proposals follow the engine's revision rules
    // instead — revisions are allowed while a consent round is open and
    // the engine itself rejects edits after a deciding stage begins.
    const polls = await pollStorage.getAll();
    let needsRevisionBump = false;
    if (polls.some((p: any) => p.proposalId === id)) {
      let governed = false;
      if (proposal.communityId && proposal.communityId !== 'global' && !proposal.ruleChange) {
        const { serverView } = await import('@/lib/records/server-view');
        const community = await serverView.head('community', proposal.communityId).catch(() => undefined);
        governed = !!proposal.linksChange ||
          (community?.data?.rules?.decisionMethod ?? 'classic') !== 'classic';
      }
      if (!governed) {
        return new NextResponse('This proposal is frozen because voting has opened.', { status: 409 });
      }
      if (governed) needsRevisionBump = true;
    }

    // Proposals may only be linked to communities the editor belongs to.
    if (communityId && !(await communityStorage.isMember(communityId, userId))) {
      return new NextResponse('You can only link proposals to your own communities', { status: 403 });
    }
    if (status === 'published' && role !== 'author' && role !== 'admin') {
      return new NextResponse('Only admins or the author can publish proposals', { status: 403 });
    }

    // Every check has passed — only now may new catalog tags be created.
    const tagCommit = tagPlan ? await commitTagPlan(tagPlan, userId, transaction) : undefined;

    const fields: Record<string, unknown> = {};
    if (title !== undefined) fields.title = title.trim();
    if (description !== undefined) fields.description = description;
    if (content !== undefined) fields.content = content;
    if (status !== undefined) fields.status = status;
    if (communityId !== undefined) fields.communityId = communityId;
    if (normalizedSections !== undefined) fields.sections = normalizedSections;
    if (tagCommit !== undefined) fields.tagIds = tagCommit.tagIds;
    if (status === 'published') fields.publishedAt = new Date().toISOString();
    // 5c/A: a text change on a governed proposal must carry revision+1
    // — it supersedes the open consent round.
    const governedTextChanged = needsRevisionBump
      && ((title !== undefined && title.trim() !== proposal.title)
        || (description !== undefined && description !== proposal.description));
    if (governedTextChanged) {
      fields.revision = (typeof proposal.revision === 'number' ? proposal.revision : 0) + 1;
    }

    // Every save is a durable revision readers can inspect. Proposals
    // created before versioning get their pre-edit state backfilled as
    // version 1, so the first edit never silently discards history.
    let updated: any = null;
    {
      transaction.undo(() => proposalStorage.restore(id, proposal));
      const existingVersions = await proposalVersionStorage.getAll(id);
      if (existingVersions.length === 0) {
        const initialVersion = {
          id: uuidv4(),
          proposalId: id,
          version: 1,
          title: proposal.title,
          description: proposal.description ?? '',
          content: proposal.content ?? {},
          sections: proposal.sections ?? [],
          tagIds: proposal.tagIds ?? [],
          authorId: proposal.authorId ?? userId,
          createdAt: proposal.updatedAt ?? proposal.createdAt ?? new Date().toISOString(),
        };
        transaction.undo(() => proposalVersionStorage.delete(initialVersion.id));
        await proposalVersionStorage.put(initialVersion.id, initialVersion);
      }

      try {
        updated = await proposalStorage.update(id, fields);
      } catch (e: any) {
        // Engine rejection (frozen stage, missing revision bump) → 409.
        if (e?.name === 'RecordRejected' || /frozen|revision/.test(e?.message ?? '')) {
          throw Object.assign(new Error(e?.message ?? 'rejected'), { statusCode: 409 });
        }
        throw e;
      }
      if (!updated) throw new Error('Proposal update failed');

      const version = {
        id: uuidv4(),
        proposalId: id,
        version: (existingVersions[0]?.version ?? 1) + 1,
        title: updated.title,
        description: updated.description ?? '',
        content: updated.content ?? {},
        sections: updated.sections ?? [],
        tagIds: updated.tagIds ?? [],
        authorId: userId,
        createdAt: new Date().toISOString(),
      };
      transaction.undo(() => proposalVersionStorage.delete(version.id));
      await proposalVersionStorage.put(version.id, version);
    }

    return NextResponse.json(updated);
  } catch (error: any) {
    console.error('Error updating proposal:', error);
    const rollbackErrors = await transaction.rollback();
    if (error?.name === 'RecordRejected') {
      return NextResponse.json({ error: error.message ?? 'This proposal cannot be edited while deciding stages are open.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Internal Server Error', ...(rollbackErrors.length ? { rollbackFailed: true, rollbackErrors } : {}) }, { status: 500 });
  }
}

// DELETE /api/proposals/[id] - Delete a proposal
export const DELETE = serializeProposalMutation(remove);
async function remove(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { id } = await params;
    const proposal = await proposalStorage.get(id);
    if (!proposal) return new NextResponse('Proposal not found', { status: 404 });
    if (proposal.authorId !== userId) {
      return new NextResponse('Only the author can delete this proposal', { status: 403 });
    }

    // Local removal only: replicated records may return on a later sync.
    // Remove every historical entry, not just heads, to avoid resurrection.
    for (const version of await proposalVersionStorage.getAll(id)) {
      await proposalVersionStorage.delete(version.id);
    }
    for (const attachment of await proposalAttachmentStorage.forProposal(id)) {
      await removeAttachmentFile(attachment);
      await proposalAttachmentStorage.delete(attachment.id);
    }
    for (const type of ['second', 'collaboration']) {
      for (const record of await hybridStorage.query<any>(type)) {
        if (record.data?.proposalId === id) await hybridStorage.delete(record.cid);
      }
    }
    await proposalStorage.delete(id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('Error deleting proposal:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
