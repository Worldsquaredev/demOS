/** @jest-environment node */
/** /api/whats-new: the "See what's new" pill's state on the desktop node. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

jest.mock('next-auth/next', () => ({ getServerSession: async () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
let version = '0.1.6';
jest.mock('../../desktop/app-version.cjs', () => ({ currentVersion: () => version }));
const spawned: string[][] = [];
jest.mock('node:child_process', () => ({
  spawn: (cmd: string, args: string[]) => { spawned.push([cmd, ...args]); return { unref: () => {} }; },
}));

import { GET, POST } from './route';

const post = (action: string) => POST(new Request('http://x/api/whats-new', {
  method: 'POST', body: JSON.stringify({ action }),
}));
let saved: string | undefined;
let dir = '';
beforeEach(() => {
  saved = process.env.DEMOS_DATA_DIR;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whats-new-'));
  process.env.DEMOS_DATA_DIR = dir;
  version = '0.1.6';
  spawned.length = 0;
});
afterEach(() => { process.env.DEMOS_DATA_DIR = saved; delete process.env.DEMOS_DESKTOP; });

const keyFile = (msAgo: number) => {
  const f = path.join(dir, 'device-key.json');
  fs.writeFileSync(f, '{}');
  const t = new Date(Date.now() - msAgo);
  fs.utimesSync(f, t, t);
};

it('a fresh install (account created after the server started) shows nothing', async () => {
  keyFile(-60_000);
  expect(await (await GET()).json()).toMatchObject({ show: false });
});

it('an account from before this version shows the pill, linking to its entry', async () => {
  keyFile(process.uptime() * 1000 + 60_000);
  expect(await (await GET()).json()).toEqual({
    show: true, version: '0.1.6', url: 'https://demos.us.com/changelog/#0.1.6',
  });
});

it('close hides it for this version; the next update shows it again', async () => {
  keyFile(process.uptime() * 1000 + 60_000);
  await GET();
  expect(await (await post('close')).json()).toMatchObject({ ok: true, opened: false });
  expect((await (await GET()).json()).show).toBe(false);
  version = '0.1.7';
  expect((await (await GET()).json()).show).toBe(true);
});

it('open in the installed Windows app hands the changelog address to the system browser', async () => {
  keyFile(process.uptime() * 1000 + 60_000);
  process.env.DEMOS_DESKTOP = '1';
  const r = await (await post('open')).json();
  if (process.platform === 'win32') {
    expect(r).toMatchObject({ opened: true });
    expect(spawned).toEqual([['explorer.exe', 'https://demos.us.com/changelog/#0.1.6']]);
  } else expect(r).toMatchObject({ opened: false });
  expect((await (await GET()).json()).show).toBe(false);
});

it("the footer's What's new opens the history page itself and leaves the update notice alone", async () => {
  keyFile(60_000);
  process.env.DEMOS_DESKTOP = '1';
  const r = await (await post('open-history')).json();
  expect(r).toMatchObject({ ok: true, url: 'https://demos.us.com/changelog/' });
  if (process.platform === 'win32') expect(spawned).toEqual([['explorer.exe', 'https://demos.us.com/changelog/']]);
  // No pill state is written: the notice still shows after an update.
  expect(fs.existsSync(path.join(dir, 'whats-new.json'))).toBe(false);
});
