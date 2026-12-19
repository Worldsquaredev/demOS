import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage, proposalVersionStorage } from '@/lib/hybrid-storage-proposal';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { normalizeAttachmentForStorage } from '@/lib/proposals/local-attachment-storage';
import { planTagIds, commitTagPlan, resolveTagRefs } from '@/lib/hybrid-storage-tag';
import { v4 as uuidv4 } from 'uuid';
import { StorageTransaction } from '@/lib/storage-transaction';
import { institutionStorage } from '@/lib/community-delivery-service';

// GET /api/proposals - List all proposals for the current user
export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;
    if (!userId) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const proposals = await proposalStorage.getForUser(userId, session?.user?.email);
    proposals.sort((a: any, b: any) =>
      new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime()
    );
    // Stored tagIds resolve to {id,name} for readers.
    const withTags = await Promise.all(
      proposals.map(async (p: any) => ({ ...p, tags: await resolveTagRefs(p.tagIds) }))
    );
    return NextResponse.json(withTags);
  } catch (error) {
    console.error('Error fetching proposals:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// POST /api/proposals - Create a new proposal
export async function POST(request: Request) {
  const transaction = new StorageTransaction();
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;
    if (!userId) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const { title, description, templateId, communityId, sections, tags, content, autoSubmitTo, reviewAt, reviewOf, options, removal, mandateRoleId } = await request.json();

    // Same basic validation the update path applies — a create must not
    // accept what a PUT would reject.
    if (typeof title !== 'string' || title.trim().length === 0 || title.length > 200) {
      return new NextResponse('Invalid title', { status: 400 });
    }
    if (description !== undefined && (typeof description !== 'string' || description.length > 2000)) {
      return new NextResponse('Invalid description', { status: 400 });
    }
    if (content !== undefined && (content === null || typeof content !== 'object' || Array.isArray(content) || JSON.stringify(content).length > 100_000)) {
      return new NextResponse('Invalid content', { status: 400 });
    }
    if (sections !== undefined && (!Array.isArray(sections) || sections.length > 50)) {
      return new NextResponse('Invalid sections', { status: 400 });
    }
    // 5c/E: an options list (2-5 non-empty labels, 200 chars each) makes
    // the proposal go straight to a ranked choice poll.
    if (options !== undefined && (!Array.isArray(options) || options.length < 2 || options.length > 5 ||
        options.some((o: any) => typeof o !== 'string' || !o.trim() || o.length > 200))) {
      return new NextResponse('Options must be 2-5 non-empty labels of at most 200 characters', { status: 400 });
    }
    // 5d: a removal proposal carries {removal:{roleId,holderId}} — any
    // member may open one; passing it opens the removal vote.
    if (removal !== undefined && (removal === null || typeof removal !== 'object' ||
        typeof removal.roleId !== 'string' || !removal.roleId ||
        typeof removal.holderId !== 'string' || !removal.holderId)) {
      return new NextResponse('Invalid removal payload', { status: 400 });
    }
    if (removal !== undefined && !communityId) {
      return new NextResponse('Removal proposals need a community', { status: 400 });
    }

    // Community proposals belong to members only. Existence and
    // membership are checked before anything is written — a bad
    // communityId must not leave an orphaned proposal behind.
    if (communityId) {
      const community = await communityStorage.get(communityId);
      if (!community) {
        return new NextResponse('Community not found', { status: 404 });
      }
      const isMember =
        communityId === 'global' ||
        (community.memberIds ?? []).includes(userId) || community.createdById === userId;
      if (!isMember) {
        return new NextResponse('Only community members can create proposals here', { status: 403 });
      }
    }

    // Options (a ranked choice vote) exist only in communities that decide
    // by consent or majority; Global and classic communities vote For or
    // Against. Refuse here with a clear message rather than let the engine
    // reject the write (owner's PC, 2026-12-19: "bad-options").
    if (options !== undefined) {
      const { serverView } = await import('@/lib/records/server-view');
      const { effectiveRules } = await import('../../../lib/core/records/views');
      const method = communityId && communityId !== 'global'
        ? (await effectiveRules(serverView, communityId).catch(() => null))?.decisionMethod
        : undefined;
      if (!method || method === 'classic') {
        return new NextResponse(
          'Options are only available in communities that decide by consent or majority. Remove the options to save this proposal.',
          { status: 400 });
      }
    }

    if (autoSubmitTo !== undefined && autoSubmitTo !== null) {
      const institution = typeof autoSubmitTo === 'string' ? await institutionStorage.get(autoSubmitTo) : null;
      if (!institution?.active || !communityId || institution.communityId !== communityId) {
        return new NextResponse('Active institution in the proposal community required', { status: 400 });
      }
    }

    // Tags ride along at creation: same contract as PUT — existing tag
    // ids plus new names. Planning is pure (no writes); commit happens
    // only after every check above has passed.
    const tagPlan = tags === undefined ? undefined : await planTagIds(tags);
    if (tags !== undefined && tagPlan === null) {
      return new NextResponse('Invalid tags', { status: 400 });
    }
    const tagCommit = tagPlan ? await commitTagPlan(tagPlan, userId, transaction) : undefined;

    const now = new Date().toISOString();
    const proposalId = uuidv4();

    // Relations that prisma kept in join tables are embedded fields:
    // sections from the editor (or template when none sent), creator as
    // admin collaborator.
    const template = DEFAULT_TEMPLATES.find(t => t.id === templateId);
    const clientSections = Array.isArray(sections)
      ? sections
          .filter((s: any) => s && typeof s === 'object')
          .map((s: any, i: number) => ({
            id: typeof s.id === 'string' ? s.id : `section-${i}`,
            title: typeof s.title === 'string' ? s.title : '',
            content: typeof s.content === 'string' ? s.content : '',
            order: typeof s.order === 'number' ? s.order : i,
            // Stored attachment URLs are always rebuilt canonically;
            // client javascript:/remote URLs never survive.
            attachments: Array.isArray(s.attachments)
              ? s.attachments
                  .map((a: any) => normalizeAttachmentForStorage(proposalId, a))
                  .filter((a: any) => a !== null)
              : [],
          }))
      : [];
    const proposal = {
      id: proposalId,
      type: 'proposal',
      title: title.trim(),
      description,
      communityId: communityId ?? null,
      ...(autoSubmitTo ? { autoSubmitTo } : {}),
      // 5b/J: optional review date; review proposals link back with
      // reviewOf so silence resolves to "kept after review".
      ...(typeof reviewAt === 'string' && Number.isFinite(Date.parse(reviewAt)) ? { reviewAt } : {}),
      ...(typeof reviewOf === 'string' && reviewOf ? { reviewOf } : {}),
      ...(Array.isArray(options) ? { options: options.map((o: any) => o.trim()) } : {}),
      ...(removal !== undefined ? { removal: { roleId: removal.roleId, holderId: removal.holderId } } : {}),
      // 5d representatives: a proposal may be tagged to a mandate role —
      // the role page lists it for the holders to report on.
      ...(typeof mandateRoleId === 'string' && mandateRoleId ? { mandateRoleId } : {}),
      content: content ?? {},
      authorId: userId,
      ownerId: userId,
      author: {
        id: userId,
        name: session?.user?.name ?? null,
        image: session?.user?.image ?? null,
      },
      collaborators: [
        { userId, role: 'admin', invitedById: userId, acceptedAt: now },
      ],
      sections: clientSections.length
        ? clientSections
        : template
          ? template.sections.map((s, i) => ({ ...s, order: i }))
          : [],
      tagIds: tagCommit?.tagIds ?? [],
      createdAt: now,
      updatedAt: now,
      // Windows has no draft stage: a created proposal is shared at once.
      status: 'published',
      publishedAt: now,
    };

    {
      transaction.undo(async () => {
        await proposalStorage.delete(proposalId);
        if (await proposalStorage.get(proposalId)) throw new Error('Proposal deletion not confirmed');
      });
      await proposalStorage.put(proposalId, proposal);
      // Revision history starts at creation: version 1 is the saved draft.
      const versionId = uuidv4();
      transaction.undo(() => proposalVersionStorage.delete(versionId));
      await proposalVersionStorage.put(versionId, {
        id: versionId,
        proposalId,
        version: 1,
        title: proposal.title,
        description: proposal.description ?? '',
        content: proposal.content ?? {},
        sections: proposal.sections ?? [],
        tagIds: proposal.tagIds,
        authorId: userId,
        createdAt: now,
      });
    }
    return NextResponse.json(proposal, { status: 201 });
  } catch (error) {
    console.error('Error creating proposal:', error);
    const rollbackErrors = await transaction.rollback();
    return NextResponse.json({ error: 'Internal Server Error', ...(rollbackErrors.length ? { rollbackFailed: true, rollbackErrors } : {}) }, { status: 500 });
  }
}

// Default templates (move to a separate file in production)
const DEFAULT_TEMPLATES = [
  {
    id: 'business-proposal',
    name: 'Business Proposal',
    description: 'A professional business proposal template',
    category: 'Business',
    sections: [
      { id: 'executive-summary', title: 'Executive Summary', content: '' },
      { id: 'problem-statement', title: 'Problem Statement', content: '' },
      { id: 'proposed-solution', title: 'Proposed Solution', content: '' },
      { id: 'budget', title: 'Budget', content: '' },
      { id: 'timeline', title: 'Timeline', content: '' },
    ],
  },
  {
    id: 'project-proposal',
    name: 'Project Proposal',
    description: 'A template for project proposals',
    category: 'Project',
    sections: [
      { id: 'project-overview', title: 'Project Overview', content: '' },
      { id: 'objectives', title: 'Objectives', content: '' },
      { id: 'methodology', title: 'Methodology', content: '' },
      { id: 'deliverables', title: 'Deliverables', content: '' },
      { id: 'budget', title: 'Budget', content: '' },
    ],
  },
];
