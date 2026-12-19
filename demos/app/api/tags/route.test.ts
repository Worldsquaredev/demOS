import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { GET, POST } from './route';
import { tagSlug } from '@/lib/hybrid-storage-tag';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

let tags: any[] = [];

jest.mock('@/lib/hybrid-storage-tag', () => {
  const actual: any = jest.requireActual('@/lib/hybrid-storage-tag');
  return {
    ...actual,
    tagStorage: {
      getAll: jest.fn(async () => tags),
      get: jest.fn(async (id: string) => tags.find((t) => t.id === id) ?? null),
      findBySlug: jest.fn(async (slug: string) => tags.find((t) => t.slug === slug) ?? null),
      create: jest.fn(async (name: string, createdBy: string) => {
        const tag = {
          id: `tag-${actual.tagSlug(name)}`,
          type: 'tag',
          name: name.trim(),
          slug: actual.tagSlug(name),
          createdBy,
          createdAt: new Date().toISOString(),
        };
        tags.push(tag);
        return tag;
      }),
      findOrCreate: jest.fn(async (name: string, createdBy: string) => {
        const slug = actual.tagSlug(name);
        if (!slug) return null;
        const existing = tags.find((t) => t.slug === slug);
        if (existing) return existing;
        const tag = {
          id: `tag-${slug}`,
          type: 'tag',
          name: name.trim(),
          slug,
          createdBy,
          createdAt: new Date().toISOString(),
        };
        tags.push(tag);
        return tag;
      }),
    },
  };
});

const asUser = (id: string | null) =>
  jest.mocked(getServerSession).mockResolvedValue(id ? ({ user: { id } } as any) : (null as any));

const post = (body: unknown) =>
  new Request('https://example.test/api/tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('/api/tags', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    tags = [];
    asUser('u1');
  });

  it('creates a tag and dedupes by slug case-insensitively', async () => {
    const first = await POST(post({ name: 'Budget' }) as any);
    expect(first.status).toBe(201);
    const created = await first.json();
    expect(created).toMatchObject({ name: 'Budget', slug: 'budget' });

    const dupe = await POST(post({ name: '  BUDGET ' }) as any);
    expect(dupe.status).toBe(200);
    expect(await dupe.json()).toEqual(created);
    expect(tags).toHaveLength(1);
  });

  it('lists tags publicly, alphabetical by name', async () => {
    asUser(null);
    tags = [
      { id: 'tag-b', name: 'b', slug: 'b', createdBy: 'x', createdAt: 'x' },
      { id: 'tag-a', name: 'A', slug: 'a', createdBy: 'x', createdAt: 'x' },
    ];
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.map((t: any) => t.name)).toEqual(['A', 'b']);
    expect(JSON.stringify(body)).not.toContain('createdBy');
  });

  it('denies tag creation to anonymous visitors', async () => {
    asUser(null);
    const res = await POST(post({ name: 'Sneaky' }) as any);
    expect(res.status).toBe(401);
    expect(tags).toHaveLength(0);
  });

  it.each([[{ name: '' }], [{ name: '   ' }], [{ name: 'x'.repeat(41) }], [{ name: 42 }], [{}], [{ name: '!!!' }]])(
    'rejects an invalid tag name %j with 400',
    async (body) => {
      const res = await POST(post(body) as any);
      expect(res.status).toBe(400);
      expect(tags).toHaveLength(0);
    }
  );

  it('slugifies names deterministically', () => {
    expect(tagSlug('Public Transit!')).toBe('public-transit');
    expect(tagSlug('  Côte   d’Or ')).not.toBe('');
  });
});
