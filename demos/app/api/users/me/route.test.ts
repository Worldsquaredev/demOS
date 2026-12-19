// Profile PATCH: sanitized projection + bio persistence. Real prisma
// compat facade over InMemoryAdapter; synthetic session only.
import { getServerSession } from 'next-auth/next';
import { GET, PATCH } from './route';
import hybridStorage from '@/lib/hybrid-storage';
import { prisma } from '@/lib/prisma';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

const asUser = (user: any | null) =>
  jest.mocked(getServerSession).mockResolvedValue((user ? { user } : null) as any);

const patchReq = (body: any) =>
  new Request('https://t.test/api/users/me', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  jest.clearAllMocks();
  await hybridStorage.clear();
});

describe('PATCH /api/users/me', () => {
  it('persists name and bio and returns a sanitized projection', async () => {
    const created = await prisma.user.create({
      data: { name: 'Old', role: 'USER' },
    });
    asUser({ id: created.id });

    const res = await PATCH(patchReq({ name: 'New Name', bio: 'Must be persisted' }));
    expect(res.status).toBe(200);
    const body = await res.json();

    // No credential or identity internals in the response.
    expect(body.password).toBeUndefined();
    expect(body.passwordHash).toBeUndefined();
    expect(body.did).toBeUndefined();
    expect(body.bio).toBe('Must be persisted');

    // The bio actually persisted — re-read through the real facade.
    const reread = await prisma.user.findUnique({ where: { id: created.id } });
    expect(reread?.bio).toBe('Must be persisted');
    expect(reread?.name).toBe('New Name');
  });

  it('keeps the bio at the top level of the profile record, where phones read it', async () => {
    const created = await prisma.user.create({ data: { name: 'Joe', role: 'USER' } });
    asUser({ id: created.id });
    expect((await PATCH(patchReq({ bio: 'Founder' }))).status).toBe(200);
    const profiles = (await hybridStorage.query({ type: 'profile' } as any)) as any[];
    const latest = profiles.filter((p) => p.data.id === created.id)
      .sort((a, b) => (b.data.updatedAt ?? 0) - (a.data.updatedAt ?? 0))[0];
    expect(latest.data.bio).toBe('Founder');
    // GET returns it for the profile page.
    const got = await (await GET()).json();
    expect(got).toMatchObject({ id: created.id, name: 'Joe', bio: 'Founder' });
  });

  it('shows a bio a phone wrote (top level) and still reads an old desktop bio (metadata)', async () => {
    const created = await prisma.user.create({ data: { name: 'Ann', role: 'USER' } });
    const [own] = ((await hybridStorage.query({ type: 'profile' } as any)) as any[]).filter((p) => p.data.id === created.id);
    await hybridStorage.store({ ...own.data, bio: 'Written on my phone', updatedAt: Date.now() + 1000 } as any);
    expect((await prisma.user.findUnique({ where: { id: created.id } }))?.bio).toBe('Written on my phone');
    const old = await prisma.user.create({ data: { name: 'Old', role: 'USER' } });
    const [oldOwn] = ((await hybridStorage.query({ type: 'profile' } as any)) as any[]).filter((p) => p.data.id === old.id);
    const { bio: _none, ...withoutTop } = oldOwn.data;
    await hybridStorage.store({ ...withoutTop, metadata: { ...oldOwn.data.metadata, bio: 'From 0.1.6' }, updatedAt: Date.now() + 1000 } as any);
    expect((await prisma.user.findUnique({ where: { id: old.id } }))?.bio).toBe('From 0.1.6');
  });

  it('a name change on the PC keeps a bio added on the phone (phones date versions as ISO text)', async () => {
    const created = await prisma.user.create({ data: { name: 'Joe', role: 'USER' } });
    const [base] = ((await hybridStorage.query({ type: 'profile' } as any)) as any[]).filter((p) => p.data.id === created.id);
    // The phone's version: a child of the desktop's, updatedAt as ISO text.
    const phone = await hybridStorage.store(
      { ...base.data, bio: "I'm the founder", updatedAt: new Date(Date.now() + 1000).toISOString() } as any,
      undefined, undefined, undefined, base.cid);
    asUser({ id: created.id });
    expect((await PATCH(patchReq({ name: 'Joey' }))).status).toBe(200);
    const versions = ((await hybridStorage.query({ type: 'profile' } as any)) as any[]).filter((p) => p.data.id === created.id);
    const joey = versions.find((v) => v.data.name === 'Joey');
    expect(joey.previousCid).toBe((phone as any).cid);
    expect(joey.data.bio).toBe("I'm the founder");
    expect((await prisma.user.findUnique({ where: { id: created.id } }))?.bio).toBe("I'm the founder");
  });

  it('refuses a bio longer than 500 characters (the shared limit)', async () => {
    const created = await prisma.user.create({ data: { name: 'Long', role: 'USER' } });
    asUser({ id: created.id });
    expect((await PATCH(patchReq({ bio: 'x'.repeat(501) }))).status).toBe(400);
  });

  it('401s anonymous callers', async () => {
    asUser(null);
    expect((await PATCH(patchReq({ name: 'X' }))).status).toBe(401);
  });
});
