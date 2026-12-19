/**
 * /api/updates routes: state, settings, and install-from-staged.
 * The desktop .cjs modules are mocked — the node side is covered by
 * desktop/update-scheduler.test.cjs.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GET as stateGET } from './state/route';
import { POST as settingsPOST } from './settings/route';
import { POST as installPOST } from './install/route';

jest.mock('next-auth/next', () => ({ getServerSession: async () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

const spawned: string[] = [];
jest.mock('../../desktop/kit-update.cjs', () => ({
  spawnInstaller: (f: string) => { spawned.push(f); return { unref: () => {} }; },
}));
const checked: number[] = [];
jest.mock('../../desktop/online-update.cjs', () => ({
  checkOnlineUpdate: async () => {
    checked.push(1);
    return {
      current: '0.1.0',
      available: {
        version: '9.9.9', releaseId: 'v9.9.9',
        size: APKG.length, url: 'http://x/setup.exe', sha256: SHA,
      },
      checkedAt: '2026-03-10T10:00:00.000Z',
    };
  },
  downloadOnlineUpdate: async () => ({ ok: false, reason: 'should-not-download' }),
}));
jest.mock('../../desktop/app-version.cjs', () => ({ currentVersion: () => '0.1.0' }));

const crypto = require('node:crypto');
const APKG = Buffer.from('staged installer');
const SHA = crypto.createHash('sha256').update(APKG).digest('hex');
const state = require('../../desktop/update-state.cjs');

let dir: string;
let exited = 0;
const realExit = process.exit;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-route-'));
  process.env.DEMOS_DATA_DIR = dir;
  spawned.length = 0;
  checked.length = 0;
  exited = 0;
  process.exit = ((code?: number) => { exited = code ?? 0; }) as never;
});
afterEach(() => {
  process.exit = realExit;
  delete process.env.DEMOS_DATA_DIR;
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('GET /api/updates/state', () => {
  it('reports auto, current, lastCheck and a valid staged file', async () => {
    const staged = path.join(dir, 'kit', 'online', 'setup.exe');
    fs.mkdirSync(path.dirname(staged), { recursive: true });
    fs.writeFileSync(staged, APKG);
    state.writeUpdateState(dir, {
      lastCheck: { current: '0.1.0', available: { version: '9.9.9' }, checkedAt: 't' },
      ready: { version: '9.9.9', releaseId: 'v9.9.9', file: staged, size: APKG.length, sha256: SHA, url: 'u' },
    });
    const body = await (await stateGET()).json();
    expect(body.auto).toBe(true);
    expect(body.current).toBe('0.1.0');
    expect(body.lastCheck.available.version).toBe('9.9.9');
    expect(body.ready).toEqual({ version: '9.9.9', size: APKG.length });
  });

  it('hides a staged file that is not newer than the running version', async () => {
    const staged = path.join(dir, 'kit', 'online', 'setup.exe');
    fs.mkdirSync(path.dirname(staged), { recursive: true });
    fs.writeFileSync(staged, APKG);
    state.writeUpdateState(dir, { ready: { version: '0.1.0', releaseId: 'v0.1.0', file: staged, size: 1, sha256: 'x', url: 'u' } });
    const body = await (await stateGET()).json();
    expect(body.ready).toBeNull();
  });

  it('defaults auto on when settings are missing', async () => {
    const body = await (await stateGET()).json();
    expect(body.auto).toBe(true);
  });

  it.each(['0.1.0', '0.0.9'])('hides cached offer %s after it is installed or superseded', async (version) => {
    const staged = path.join(dir, 'kit', 'online', 'setup.exe');
    fs.mkdirSync(path.dirname(staged), { recursive: true });
    fs.writeFileSync(staged, APKG);
    const lastCheck = { current: '0.0.8', available: { version }, checkedAt: 't' };
    state.writeUpdateState(dir, {
      lastCheck,
      ready: { version, file: staged, size: APKG.length },
    });

    const body = await (await stateGET()).json();
    expect(body).toMatchObject({
      current: '0.1.0',
      ready: null,
      lastCheck: { ...lastCheck, available: null },
    });
    expect(state.readUpdateState(dir).lastCheck).toEqual(lastCheck);
  });
});

describe('POST /api/updates/settings', () => {
  it('persists the preference for the scheduler', async () => {
    const req = new Request('http://x/api/updates/settings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ auto: false }),
    });
    const body = await (await settingsPOST(req)).json();
    expect(body).toEqual({ auto: false });
    expect(state.getAutoUpdate(dir)).toBe(false);
  });
});

describe('GET /api/updates/check', () => {
  it('stores lastCheck and sets wantDownload for an offer with auto on', async () => {
    const { GET } = await import('./check/route');
    const body = await (await GET()).json();
    expect(body.available.version).toBe('9.9.9');
    const st = state.readUpdateState(dir);
    expect(st.lastCheck.available.version).toBe('9.9.9');
    expect(st.wantDownload).toBe(true);
  });
});

describe('POST /api/updates/install', () => {
  it('re-hashes the staged file, spawns it and exits', async () => {
    const staged = path.join(dir, 'kit', 'online', 'setup.exe');
    fs.mkdirSync(path.dirname(staged), { recursive: true });
    fs.writeFileSync(staged, APKG);
    state.writeUpdateState(dir, {
      ready: { version: '9.9.9', releaseId: 'v9.9.9', file: staged, size: APKG.length, sha256: SHA, url: 'u' },
    });
    const body = await (await installPOST()).json();
    expect(body).toMatchObject({ ok: true, installing: true, version: '9.9.9', file: staged });
    expect(spawned).toEqual([staged]);
    await wait(450);
    expect(exited).toBe(0); // process.exit(0) was called with code 0
  });

  it('rejects a staged file whose hash no longer matches', async () => {
    const staged = path.join(dir, 'kit', 'online', 'setup.exe');
    fs.mkdirSync(path.dirname(staged), { recursive: true });
    fs.writeFileSync(staged, 'tampered');
    state.writeUpdateState(dir, {
      ready: { version: '9.9.9', releaseId: 'v9.9.9', file: staged, size: APKG.length, sha256: SHA, url: 'u' },
    });
    const body = await (await installPOST()).json();
    expect(body.ok).toBe(false);
    expect(spawned).toHaveLength(0);
  });
});
