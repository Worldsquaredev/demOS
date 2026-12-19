/** @jest-environment node */
import { GET, POST } from './route';
import { getServerSession } from 'next-auth/next';
import { getUnlocked } from '@/lib/device/keystore';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/device/keystore', () => ({ getUnlocked: jest.fn() }));

const post = (body: unknown) => POST(new Request('http://localhost/api/device/peer-contact', {
  method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
}));

afterEach(async () => {
  delete process.env.DEMOS_PEER_CONTACT_ORIGIN;
  await rm(join(process.env.DEMOS_DATA_DIR!, 'peer-contact-settings.json'), { force: true });
});

it('requires a local unlocked session to read or change the preference', async () => {
  jest.mocked(getServerSession).mockResolvedValue(null);
  expect((await GET()).status).toBe(401);
  expect((await post({ enabled: false })).status).toBe(401);
  jest.mocked(getServerSession).mockResolvedValue({ user: { id: 'synthetic-account' } });
  jest.mocked(getUnlocked).mockReturnValue(null);
  expect((await post({ enabled: false })).status).toBe(423);
});

it('only shows a working default-on control on a node with an eligible address', async () => {
  jest.mocked(getServerSession).mockResolvedValue({ user: { id: 'synthetic-account' } });
  jest.mocked(getUnlocked).mockReturnValue({} as NonNullable<ReturnType<typeof getUnlocked>>);
  expect(await (await GET()).json()).toEqual({ available: false, enabled: false });
  expect((await post({ enabled: true })).status).toBe(409);
  process.env.DEMOS_PEER_CONTACT_ORIGIN = 'https://own.example.test';
  expect(await (await GET()).json()).toEqual({ available: true, enabled: true });
  expect((await post({ enabled: 'no' })).status).toBe(400);
  expect((await post({ enabled: false })).status).toBe(200);
  expect(await (await GET()).json()).toEqual({ available: true, enabled: false });
});
