import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('../_util', () => ({
  requireUnlockedSession: jest.fn(async () => null),
  json: (body: unknown, init?: ResponseInit) => Response.json(body, init),
  errorResponse: () => Response.json({ error: 'err' }, { status: 500 }),
}));

const exportBackup = jest.fn(async () => 'backup-file-text');
jest.mock('@/lib/device/keystore', () => ({
  checkBackupPassphrase: (p: string) => p.length >= 12,
  exportBackup: (...a: unknown[]) => exportBackup(...(a as [])),
  getUnlocked: () => ({ accountId: 'did:demos:abcdef1234567890' }),
}));

const execFile = jest.fn((_cmd: string, _args: string[], cb?: (e?: unknown) => void) => cb?.());
jest.mock('child_process', () => ({ execFile: (...a: unknown[]) => execFile(...(a as [string, string[], any])) }));

import { POST } from './route';
import { POST as REVEAL } from './reveal/route';
import { backupDir } from '@/lib/device/backup-dir';

let dir: string;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-bak-')); process.env.DEMOS_BACKUP_DIR = dir; });
afterAll(() => { delete process.env.DEMOS_BACKUP_DIR; fs.rmSync(dir, { recursive: true, force: true }); });

const post = (body: unknown) => POST(new Request('http://x/api/device/backup', { method: 'POST', body: JSON.stringify(body) }));

it('writes the backup to the visible backup dir and reports the path', async () => {
  const res = await post({ pin: 'p', passphrase: 'x'.repeat(12) });
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.savedTo).toBeTruthy();
  expect(path.dirname(body.savedTo)).toBe(backupDir());
  expect(fs.existsSync(body.savedTo)).toBe(true);
  expect(fs.readFileSync(body.savedTo, 'utf8')).toBe('backup-file-text');
  expect(body.fileName).toMatch(/^demos-backup-abcdef12-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}\.json$/);
});

it('reveal opens the last file the server wrote, never a client-supplied path', async () => {
  const { savedTo: lastSaved } = await (await post({ pin: 'p', passphrase: 'y'.repeat(12) })).json();
  const res = await REVEAL();
  expect(res.status).toBe(200);
  expect(execFile).toHaveBeenCalled();
  const [cmd, args] = execFile.mock.calls.at(-1)! as [string, string[]];
  if (process.platform === 'win32') {
    expect(cmd).toBe('explorer.exe');
    expect(args).toEqual(['/select,', lastSaved]);
  } else if (process.platform === 'darwin') {
    expect(cmd).toBe('open');
    expect(args).toEqual(['-R', lastSaved]);
  } else {
    expect(cmd).toBe('xdg-open');
    expect(args).toEqual([path.dirname(lastSaved)]);
  }
});
