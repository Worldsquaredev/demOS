import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { v4 as uuidv4 } from 'uuid';
import { authOptions } from '@/lib/auth';
import { readBoundedText } from '@/lib/bounded-body';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { proposalStorage, proposalVersionStorage } from '@/lib/hybrid-storage-proposal';
import { serverView } from '@/lib/records/server-view';
import { RecordRejected } from '@/lib/records/write';
import { communityLinks } from '../../../../../lib/core/governance/links';
import { applyLinksChange, describeLinksChange, diffLinks, isLinksChange } from '../../../../../lib/core/records/links';

// POST /api/communities/[id]/links - propose adding, renaming or removing
// exterior comms links. Nothing changes until the group's decision passes.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    const community = await communityStorage.get(id);
    if (!community || id === 'global') {
      return NextResponse.json({ error: 'Community not found' }, { status: 404 });
    }
    if (!(await communityStorage.isMember(id, userId))) {
      return NextResponse.json({ error: 'Only community members can propose link changes' }, { status: 403 });
    }

    const raw = await readBoundedText(request, 16 * 1024);
    if (raw === null) return NextResponse.json({ error: 'Too large' }, { status: 413 });
    let change: unknown;
    try { change = JSON.parse(raw); } catch {
      return NextResponse.json({ error: 'Malformed body' }, { status: 400 });
    }
    if (!isLinksChange(change)) {
      return NextResponse.json({ error: 'Links must be https addresses' }, { status: 400 });
    }
    const { links } = await communityLinks(serverView, id);
    if (!diffLinks(links, applyLinksChange(links, change))) {
      return NextResponse.json({ error: 'That would not change the links' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const proposalId = uuidv4();
    const description = describeLinksChange(change).join('\n');
    const proposal = {
      id: proposalId,
      type: 'proposal',
      title: `Change the links for ${community.name}`,
      description,
      communityId: id,
      content: {},
      linksChange: change,
      authorId: userId,
      ownerId: userId,
      author: { id: userId, name: session?.user?.name ?? null, image: session?.user?.image ?? null },
      sections: [],
      createdAt: now,
      updatedAt: now,
      status: 'published',
      publishedAt: now,
    };
    await proposalStorage.put(proposalId, proposal);
    const versionId = uuidv4();
    await proposalVersionStorage.put(versionId, {
      id: versionId,
      proposalId,
      version: 1,
      title: proposal.title,
      description,
      content: {},
      sections: proposal.sections,
      authorId: userId,
      createdAt: now,
    });
    return NextResponse.json(proposal, { status: 201 });
  } catch (error) {
    if (error instanceof RecordRejected && error.reason === 'community-closed') {
      return NextResponse.json({ error: 'This community is closed' }, { status: 403 });
    }
    console.error('Error proposing link change:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
