import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { tagStorage, tagSlug, publicTag, MAX_TAG_NAME_LENGTH } from '@/lib/hybrid-storage-tag';

// GET /api/tags - List all tags, alphabetical by name.
// Reading tags is open (a tag is a label, not user data); creating them
// requires sign-in below.
export async function GET() {
  try {
    const tags = await tagStorage.getAll();
    const sorted = [...tags].sort((a, b) => a.name.localeCompare(b.name));
    return NextResponse.json(sorted.map(publicTag));
  } catch (error) {
    console.error('Error fetching tags:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// POST /api/tags { name } - Create a tag, or return the existing one.
// Dedupe is by slug, case-insensitive: "Budget" and "budget" are the
// same tag.
export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;
    if (!userId) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const { name } = await request.json().catch(() => ({}));
    if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > MAX_TAG_NAME_LENGTH) {
      return new NextResponse(`Tag names must be 1–${MAX_TAG_NAME_LENGTH} characters`, { status: 400 });
    }
    if (!tagSlug(name)) {
      return new NextResponse('Tag names must contain at least one letter or digit', { status: 400 });
    }

    const existing = await tagStorage.findBySlug(tagSlug(name));
    if (existing) {
      return NextResponse.json(publicTag(existing), { status: 200 });
    }
    const tag = await tagStorage.create(name, userId);
    return NextResponse.json(publicTag(tag), { status: 201 });
  } catch (error) {
    console.error('Error creating tag:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
