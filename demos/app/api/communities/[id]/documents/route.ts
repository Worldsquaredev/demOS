import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { communityStorage, documentStorage } from '@/lib/hybrid-storage-community';
import { v4 as uuidv4 } from 'uuid';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

const docSchema = z.object({
  title: z.string().min(3).max(200),
  body: z.string().max(20000).optional(),
  url: z.string().url().optional().or(z.literal('')),
});

// GET — documents for the community (visible to members only — the
// community record itself is public, but documents are member content)
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;
    const community = await communityStorage.get(id);
    if (!community) {
      return NextResponse.json({ error: 'Community not found' }, { status: 404 });
    }
    if (!(await communityStorage.isMember(id, userId))) {
      return NextResponse.json({ error: 'Members only' }, { status: 403 });
    }

    const docs = await documentStorage.forCommunity(id);
    docs.sort((a: any, b: any) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
    return NextResponse.json({ data: docs });
  } catch (error) {
    console.error('Error fetching documents:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

// POST — members add a document record (text + optional external link;
// file hosting is deliberately not built yet)
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;
    if (!(await communityStorage.isMember(id, userId))) {
      return NextResponse.json({ error: 'Members only' }, { status: 403 });
    }

    const parsed = docSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }

    const now = new Date().toISOString();
    const doc = {
      id: uuidv4(),
      communityId: id,
      ...parsed.data,
      createdById: userId,
      createdAt: now,
      updatedAt: now,
    };
    await documentStorage.put(doc.id, doc);
    return NextResponse.json(doc, { status: 201 });
  } catch (error) {
    console.error('Error creating document:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
