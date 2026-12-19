/** @jest-environment node */
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getServerSession } from 'next-auth/next';
import { getUnlocked } from '@/lib/device/keystore';
import { GET, POST } from './route';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/device/keystore', () => ({ getUnlocked: jest.fn() }));

const post = (body: unknown) => POST(new Request('http://localhost/api/device/rendezvous/host', {
  method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
}));
const file = () => join(process.env.DEMOS_DATA_DIR!, 'rendezvous-host.json');

beforeEach(() => {
  jest.replaceProperty(process, 'env', { ...process.env, DEMOS_DESKTOP: '1' });
  jest.mocked(getServerSession).mockResolvedValue({ user: { id: 'synthetic-account' } });
  jest.mocked(getUnlocked).mockReturnValue({} as NonNullable<ReturnType<typeof getUnlocked>>);
});
afterEach(async () => {
  await rm(file(), { force: true });
  jest.restoreAllMocks();
});

it('requires an unlocked session and a desktop sidecar', async () => {
  jest.mocked(getServerSession).mockResolvedValueOnce(null);
  expect((await GET()).status).toBe(401);
  jest.mocked(getUnlocked).mockReturnValueOnce(null);
  expect((await post({ enabled: true })).status).toBe(423);
  delete process.env.DEMOS_DESKTOP;
  expect((await GET()).status).toBe(404);
  expect((await post({ enabled: true })).status).toBe(404);
});

it('defaults off and saves the new preference separately from current listener status', async () => {
  const defaults = { enabled: false, port: 43280, bindHost: '127.0.0.1', publicOrigin: '' };
  expect(await (await GET()).json()).toEqual({ ...defaults, listener: null, overridden: false });
  const enabled = { ...defaults, enabled: true, publicOrigin: 'https://josef.example.net:43281' };
  expect(await (await post(enabled)).json()).toEqual({ ...enabled, listener: null, overridden: false });
  expect(JSON.parse(await readFile(file(), 'utf8'))).toEqual(enabled);
  const listener = { bindHost: '127.0.0.1', port: 43280 };
  process.env.DEMOS_RENDEZVOUS_LISTENER = JSON.stringify(listener);
  process.env.DEMOS_RENDEZVOUS_HOST_OVERRIDDEN = '1';
  expect(await (await GET()).json()).toEqual({ ...enabled, listener, overridden: true });
  expect(await (await post({ enabled: false })).json()).toEqual({ ...enabled, enabled: false, listener, overridden: true });
  expect(JSON.parse(await readFile(file(), 'utf8'))).toEqual({ ...enabled, enabled: false });
});

it('rejects reserved ports and invalid origins without changing the file', async () => {
  for (const port of [43179, 43180, 43181, 43182, 43183]) {
    expect((await post({ enabled: true, port })).status).toBe(400);
  }
  for (const publicOrigin of ['http://josef.example.net:43281', 'https://192.0.2.1', 'https://josef.example.net/']) {
    expect((await post({ enabled: true, publicOrigin })).status).toBe(400);
  }
  await expect(readFile(file(), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
});

it('preserves a manually configured bind and port when toggled', async () => {
  const settings = { enabled: true, bindHost: '0.0.0.0', port: 45000, publicOrigin: '' };
  await writeFile(file(), JSON.stringify(settings));
  expect((await post({ enabled: false })).status).toBe(200);
  expect(JSON.parse(await readFile(file(), 'utf8'))).toEqual({ ...settings, enabled: false });
});
