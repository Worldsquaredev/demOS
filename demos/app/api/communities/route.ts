import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { writeRecord, RecordRejected } from '@/lib/records/write';
import { NEW_COMMUNITY_RULES } from '@/lib/community-governance';
import { PLACE_RULES } from '../../../lib/core/records/rules';

/** Name comparison for "already taken": case and spacing don't count. */
const normalizeName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

const createCommunitySchema = z.object({
  name: z.string().min(3).max(100),
  description: z.string().max(1000).optional(),
  visibility: z.enum(['public', 'private']).default('public'),
  // Round three (ADR 079): set when the creator says the group represents
  // everyone in a place with its own government.
  place: z.object({ name: z.string().trim().min(2).max(120) }).strict().optional(),
});

// GET /api/communities - List all communities (public)
export async function GET() {
  try {
    const communities = await communityStorage.getAll();
    communities.sort((a, b) =>
      (b.virtual === a.virtual ? 0 : b.virtual ? 1 : -1) ||
      new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime()
    );
    // CRDT internals (cid/vectorClock/timestamp) are storage plumbing —
    // never part of the public community shape.
    const projected = communities.map(({ cid: _c, vectorClock: _v, timestamp: _t, ...c }: any) => c);
    return NextResponse.json({ data: projected, total: projected.length });
  } catch (error) {
    console.error('Error fetching communities:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

// POST /api/communities - Create a community (auth required)
export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = createCommunitySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    // Dedupe: a normalized-name match means the community already exists —
    // point the creator at it rather than fork membership (D28).
    const existing = (await communityStorage.getAll()).find(
      (c: any) => normalizeName(c.name) === normalizeName(parsed.data.name)
    );
    if (existing) {
      return NextResponse.json(
        { error: 'A community with this name already exists', existing: { id: existing.id, name: existing.name } },
        { status: 409 }
      );
    }

    // A place group is open to everyone in the place it speaks for, and
    // runs the fixed place rulebook (advisory decisions).
    const place = parsed.data.place;
    if (place && parsed.data.visibility !== 'public') {
      return NextResponse.json({ error: 'A group that speaks for a place must be public' }, { status: 400 });
    }
    const now = new Date().toISOString();
    const community = {
      id: uuidv4(),
      name: parsed.data.name,
      description: parsed.data.description,
      visibility: parsed.data.visibility,
      ownerId: userId,
      createdById: userId,
      rules: place ? PLACE_RULES : NEW_COMMUNITY_RULES,
      ...(place ? { place: { name: place.name } } : {}),
      createdAt: now,
      updatedAt: now,
    };
    try {
      await writeRecord({ ...community, type: 'community' });
      // The owner's membership is the first entry — exempt from invites.
      await writeRecord({
        type: 'membership', id: `${community.id}|${userId}`,
        communityId: community.id, accountId: userId, status: 'joined',
      });
    } catch (e) {
      if (e instanceof RecordRejected) {
        return NextResponse.json({ error: e.reason }, { status: 403 });
      }
      throw e;
    }
    return NextResponse.json(
      { ...community, memberIds: [userId], memberCount: 1 },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error creating community:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
