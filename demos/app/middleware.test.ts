/** @jest-environment node */
import { NextRequest } from 'next/server';
import { middleware } from './middleware';

const req = (
  path: string,
  init: { method?: string; headers?: Record<string, string> } = {},
) =>
  new NextRequest(`http://127.0.0.1:3150${path}`, {
    method: init.method ?? 'POST',
    headers: { host: '127.0.0.1:3150', ...init.headers },
  });

const setDesktop = (v?: string) => {
  if (v === undefined) delete process.env.DEMOS_DESKTOP;
  else process.env.DEMOS_DESKTOP = v;
};

afterEach(() => setDesktop());

describe('middleware hardening', () => {
  it('passes same-origin POSTs', () => {
    const r = middleware(
      req('/api/proposals', { headers: { origin: 'http://127.0.0.1:3150', 'content-type': 'application/json' } }),
    );
    expect(r.status).toBe(200);
  });

  it('rejects cross-site Origin on POST', () => {
    const r = middleware(
      req('/api/proposals', { headers: { origin: 'http://evil.example' } }),
    );
    expect(r.status).toBe(403);
  });

  it('rejects cross-site Sec-Fetch-Site when Origin is absent', () => {
    const r = middleware(
      req('/api/proposals', { headers: { 'sec-fetch-site': 'cross-site' } }),
    );
    expect(r.status).toBe(403);
    expect(
      middleware(req('/api/proposals', { headers: { 'sec-fetch-site': 'same-origin' } })).status,
    ).toBe(200);
  });

  it('device API requires JSON content type', () => {
    expect(middleware(req('/api/device/lock', { headers: { 'content-type': 'text/plain' } })).status).toBe(415);
    expect(middleware(req('/api/device/lock', { headers: { 'content-type': 'application/json' } })).status).toBe(200);
  });

  it('storage/sync is exempt from origin/ct rules', () => {
    expect(middleware(req('/api/storage/sync', { headers: { 'content-type': 'text/plain' } })).status).toBe(200);
    expect(middleware(req('/api/storage/sync', { headers: { origin: 'http://node.peer' } })).status).toBe(200);
  });

  it('DEMOS_DESKTOP=1 rejects non-loopback Host but never sync', () => {
    setDesktop('1');
    const evil = new NextRequest('http://evil.example/api/device/status', {
      method: 'POST',
      headers: { host: 'evil.example' },
    });
    expect(middleware(evil).status).toBe(403);
    expect(middleware(req('/api/device/lock', { headers: { 'content-type': 'application/json' } })).status).toBe(200);
    // GET is unaffected by origin rules even in desktop mode
    expect(middleware(new NextRequest('http://127.0.0.1:3150/api/device/status', { headers: { host: '127.0.0.1:3150' } })).status).toBe(200);
    const evilSync = new NextRequest('http://evil.example/api/storage/sync', {
      method: 'GET',
      headers: { host: 'evil.example' },
    });
    expect(middleware(evilSync).status).toBe(403);
  });

  it('DEMOS_DESKTOP=1 admits x-demos-lan peer-signed routes on any Host but keeps UI loopback-only', () => {
    setDesktop('1');
    const lan = (path: string, method = 'GET', extra: Record<string, string> = {}) =>
      new NextRequest(`http://192.168.1.20:43180${path}`, {
        method,
        headers: { host: '192.168.1.20:43180', 'x-demos-lan': '1', ...extra },
      });
    // Proxied peer endpoints pass the Host check (they auth by signature).
    expect(middleware(lan('/api/storage/sync')).status).toBe(200);
    expect(middleware(lan('/api/storage/sync', 'POST', { 'content-type': 'application/json' })).status).toBe(200);
    expect(middleware(lan('/api/storage/peers')).status).toBe(200);
    expect(middleware(lan('/api/storage/dht')).status).toBe(200);
    // Relay onion hops are peer-signed too — the proxy preserves the
    // external Host so the signature verifies.
    expect(middleware(lan('/api/relay/onion', 'POST', { 'content-type': 'application/json' })).status).toBe(200);
    expect(middleware(new NextRequest('http://192.168.1.20:43180/api/relay/onion', {
      method: 'POST', headers: { host: '192.168.1.20:43180' },
    })).status).toBe(403);
    // UI/device APIs stay loopback-only, tagged or not.
    expect(middleware(lan('/api/device/status')).status).toBe(403);
    expect(middleware(lan('/api/proposals')).status).toBe(403);
    // Without the proxy tag a non-loopback Host is still rejected.
    expect(middleware(new NextRequest('http://192.168.1.20:43180/api/storage/sync', {
      headers: { host: '192.168.1.20:43180' },
    })).status).toBe(403);
  });
});

// (c) means every client POST to /api/device/* must declare JSON, or the
// middleware answers 415 and the button silently does nothing.
describe('client device POSTs declare JSON', () => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) files.push(p);
    }
  };
  ['components', 'welcome', 'login', 'settings', 'hooks', 'lib'].forEach((d) => {
    const p = path.join(__dirname, d);
    if (fs.existsSync(p)) walk(p);
  });

  it('every fetch POST to /api/device/ sends Content-Type: application/json', () => {
    const offenders: string[] = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      const re = /fetch\(\s*["'`]\/api\/device\/[^"'`]*["'`]\s*,\s*\{([\s\S]*?)\}\s*\)/g;
      for (const m of src.matchAll(re)) {
        if (/method:\s*["']POST["']/.test(m[1]) && !/application\/json/.test(m[1])) {
          offenders.push(`${path.relative(__dirname, f)}: ${m[0].slice(0, 80)}`);
        }
      }
    }
    expect(files.length).toBeGreaterThan(10);
    expect(offenders).toEqual([]);
  });
});
