/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { getServerSession } from 'next-auth/next';
import { GET as manifestGET } from './manifest/route';
import { GET as packageGET } from './package/route';
import { GET as statusGET } from './status/route';
import { POST as fetchPOST } from './fetch/route';
import { GET as peersGET } from './peers/route';
import { listCandidates } from '@/lib/network/discovery';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/network/discovery', () => ({ listCandidates: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
const rm = require('../../desktop/release-manifest.cjs');
const session = (user: unknown) => jest.mocked(getServerSession).mockResolvedValue(user as never);

describe('public kit routes', () => {
  let dir: string;
  let previous: string | undefined;
  const entry = { platform: 'android-apk', version: '1.0.0', sha256: 'a'.repeat(64), size: 3 };
  const req = (query = '') => new Request(`http://localhost/api/kit/package${query}`);
  const write = (file: string, value: unknown) => fs.writeFileSync(path.join(dir, 'kit', file), JSON.stringify(value));
  beforeEach(() => {
    previous = process.env.DEMOS_DATA_DIR;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-kit-route-'));
    process.env.DEMOS_DATA_DIR = dir;
    fs.mkdirSync(path.join(dir, 'kit'));
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.DEMOS_DATA_DIR;
    else process.env.DEMOS_DATA_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  function stage(servable = true) {
    write('manifest.json', { releaseId: 'fixture', packages: [entry] });
    write('kit-status.json', { packages: [{ ...entry, releaseId: 'fixture', servable }] });
    fs.writeFileSync(path.join(dir, 'kit', 'demos-android.apk'), 'apk');
  }
  it('returns 404 no-kit when absent', async () => {
    const res = await manifestGET(req());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'no-kit' });
  });
  it('returns the manifest and local status without session authentication', async () => {
    stage();
    expect((await manifestGET(req())).status).toBe(200);
    expect((await statusGET(req())).status).toBe(200);
  });
  it('streams the hard-mapped package, ignoring file query parameters', async () => {
    stage();
    const res = await packageGET(req('?platform=android-apk&file=../../secret'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe('3');
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
    expect(await res.text()).toBe('apk');
  });
  it('never streams an entry not marked servable', async () => {
    stage(false);
    expect((await packageGET(req('?platform=android-apk'))).status).toBe(404);
  });
  it.each(['../../secret', '__proto__', 'windows-arm'])('rejects platform %s', async platform => {
    expect((await packageGET(req(`?platform=${encodeURIComponent(platform)}`))).status).toBe(400);
  });
});

describe('GET /api/kit/peers — session-gated UI view', () => {
  beforeEach(() => jest.mocked(listCandidates).mockReturnValue([]));
  it('rejects anonymous callers', async () => {
    session(null);
    expect((await peersGET()).status).toBe(401);
  });
  it('returns only did, origin and lastSeen for the signed-in owner', async () => {
    session({ user: { id: 'acct-1' } });
    jest.mocked(listCandidates).mockReturnValue([
      { did: 'did:ethr:p1', origin: 'http://192.168.1.5:43180', lastSeen: 7, source: 'lan', failures: 2, secret: 'x' },
      { did: '', origin: 'http://bootstrap', lastSeen: 8, source: 'bootstrap' },
    ] as never);
    const res = await peersGET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ did: 'did:ethr:p1', origin: 'http://192.168.1.5:43180', lastSeen: 7 }]);
  });
});

describe('POST /api/kit/fetch — verified receive into the kit dir', () => {
  let dir: string;
  let keysDir: string;
  let server: http.Server;
  let origin: string;
  const kp = rm.generateKeyPair();
  const bytes = Buffer.from('signed installer bytes');
  const manifest = rm.signManifest({
    manifestVersion: 1, releaseId: 'route-kit', builtAt: '2026-11-13T00:00:00Z',
    packages: [{ platform: 'windows-x64', version: '0.1.0', file: 'demos-windows-setup.exe',
      size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }],
  }, kp.privateKey);
  const post = (body: unknown) => fetchPOST(new Request('http://localhost/api/kit/fetch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
  beforeAll(async () => {
    server = http.createServer((request, res) => {
      const url = new URL(request.url!, 'http://x');
      if (url.pathname === '/api/kit/manifest') { res.end(JSON.stringify(manifest)); return; }
      if (url.pathname === '/api/kit/package') { res.end(bytes); return; }
      res.writeHead(404); res.end('{}');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); });
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-kit-fetch-route-'));
    keysDir = path.join(dir, 'keys');
    fs.mkdirSync(keysDir, { recursive: true });
    fs.writeFileSync(path.join(keysDir, 'peer.pub'), `${kp.publicKey}\n`);
    process.env.DEMOS_DATA_DIR = dir;
    process.env.DEMOS_RELEASE_KEYS_DIR = keysDir;
  });
  afterEach(() => {
    delete process.env.DEMOS_DATA_DIR;
    delete process.env.DEMOS_RELEASE_KEYS_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it('requires a session', async () => {
    session(null);
    expect((await post({ origin })).status).toBe(401);
  });
  it('validates the origin', async () => {
    session({ user: { id: 'a' } });
    expect((await post({ origin: 'javascript:x' })).status).toBe(400);
    expect((await post({})).status).toBe(400);
  });
  it('stores only verified bytes and reports the result', async () => {
    session({ user: { id: 'a' } });
    const res = await post({ origin, platforms: ['windows-x64'] });
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, releaseId: 'route-kit', signer: 'development' });
    expect(fs.readFileSync(path.join(dir, 'kit', 'demos-windows-setup.exe'))).toEqual(bytes);
  });
});
