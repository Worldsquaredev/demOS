import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';

const patchSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  bio: z.string().max(500).optional(),
});

// GET /api/users/me — the signed-in member's own profile (name and bio).
export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const user = await prisma.user.findUnique({ where: { id: userId } }).catch(() => null);
    return NextResponse.json({ id: userId, name: user?.name ?? null, bio: user?.bio ?? null },
      { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load profile' }, { status: 500 });
  }
}

// PATCH /api/users/me — update the signed-in member's profile fields.
export async function PATCH(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: parsed.data,
    });
    // 5h: a colliding nickname warns, never refuses — labels get an ID
    // tag at display time so two same-named members stay distinguishable.
    let collision = false;
    if (parsed.data.name) {
      try {
        const { serverView } = await import('@/lib/records/server-view');
        const { nameKey } = await import('../../../../lib/core/identity/names');
        const { membersOf } = await import('../../../../lib/core/records/views');
        const key = nameKey(parsed.data.name);
        const memberships = await serverView.heads('membership',
          (d: any) => d.accountId === userId && d.status === 'joined');
        const others = new Set<string>();
        for (const m of memberships) {
          for (const id of (await membersOf(serverView, m.data.communityId)).keys()) {
            if (id !== userId) others.add(id);
          }
        }
        for (const id of others) {
          const n = (await serverView.head('profile', id).catch(() => undefined))?.data?.name;
          if (typeof n === 'string' && n.trim() && nameKey(n.trim()) === key) { collision = true; break; }
        }
      } catch { /* collision check is advisory */ }
    }
    // Public projection — the stored record carries internal fields that
    // must never reach client code/logs.
    return NextResponse.json({
      id: user.id,
      name: user.name,
      image: user.image ?? null,
      bio: user.bio ?? null,
      createdAt: user.createdAt ?? null,
      updatedAt: user.updatedAt ?? null,
      collision,
    });
  } catch (error) {
    console.error('Error updating profile:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
