'use strict';
// node --test for the daily update scheduler: the 09:00 slot, the
// auto-off gate, transport/download retries, wantDownload, ready-file
// cleanup, the overlap guard and the first-tick delay — plus one
// end-to-end tick through a REAL signed manifest (trustedKeys seam)
// and a local HTTP fixture.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { startUpdateScheduler } = require('./update-scheduler.cjs');
const { CHECK_RETRY_MS, DOWNLOAD_RETRY_MS } = require('./update-schedule.cjs');
const state = require('./update-state.cjs');
const ou = require('./online-update.cjs');
const rm = require('./release-manifest.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'upd-sched-'));
const DAY = 24 * 60 * 60 * 1000;
const SLOT = new Date(2026, 2, 10, 9, 0, 0);          // Tue 2026-03-10 09:00 local
const AT = (h, m = 0) => new Date(2026, 2, 10, h, m, 0);
const OFFER = { version: '9.9.9', releaseId: 'v9.9.9', size: 10, url: 'http://x/setup.exe', sha256: 'a'.repeat(64) };

function sched(t, over = {}) {
  return startUpdateScheduler({
    dataDir: t.dir, now: () => t.now, current: () => '0.1.0', firstDelayMs: 0,
    check: t.check ?? (async () => ({ current: '0.1.0', available: null, checkedAt: t.now.toISOString() })),
    download: t.download ?? (async () => ({ ok: false, reason: 'unused' })),
    log: t.log ?? (() => {}),
    ...over,
  });
}

test('due on first run: checks, stores lastCheck + lastAutoCheckAt', async () => {
  const t = { dir: tmp(), now: AT(10), checks: 0 };
  t.check = async () => { t.checks += 1; return { current: '0.1.0', available: null, checkedAt: t.now.toISOString() }; };
  const s = sched(t, { intervalMs: 1e9 });
  await s.tick();
  s.stop();
  assert.equal(t.checks, 1);
  const st = state.readUpdateState(t.dir);
  assert.equal(st.lastAutoCheckAt, AT(10).toISOString());
  assert.equal(st.lastCheck.available, null);
  // a same-slot second tick is not due
  await s.tick();
  assert.equal(t.checks, 1);
});

test('not due before 09:00 after yesterday\'s check; due after 09:00', async () => {
  const t = { dir: tmp(), now: AT(8), checks: 0 };
  t.check = async () => { t.checks += 1; return { current: '0.1.0', available: null, checkedAt: '' }; };
  state.writeUpdateState(t.dir, { lastAutoCheckAt: new Date(SLOT.getTime() - DAY + 30 * 60000).toISOString() });
  const s = sched(t, { intervalMs: 1e9 });
  await s.tick();
  assert.equal(t.checks, 0);                      // 08:00: yesterday's slot already claimed
  t.now = AT(10);
  await s.tick();
  assert.equal(t.checks, 1);                      // today's slot unclaimed
  s.stop();
});

test('clock rolled back: state stamped weeks ahead still lets the daily check run', async () => {
  // The owner's PC ran 25 days ahead, then Windows corrected the clock:
  // lastAutoCheckAt, nextAttemptAt and downloadFailedAt were all in the future.
  const t = { dir: tmp(), now: AT(10), checks: 0 };
  t.check = async () => { t.checks += 1; return { current: '0.1.0', available: null, checkedAt: t.now.toISOString() }; };
  const ahead = new Date(AT(10).getTime() + 25 * DAY).toISOString();
  state.writeUpdateState(t.dir, { lastAutoCheckAt: ahead, nextAttemptAt: ahead, downloadFailedAt: ahead });
  const s = sched(t, { intervalMs: 1e9 });
  await s.tick();
  s.stop();
  assert.equal(t.checks, 1);
  assert.equal(state.readUpdateState(t.dir).lastAutoCheckAt, AT(10).toISOString());
});

test('auto off: no check runs even when due', async () => {
  const t = { dir: tmp(), now: AT(10), checks: 0 };
  t.check = async () => { t.checks += 1; return { current: '0.1.0', available: null, checkedAt: '' }; };
  state.setAutoUpdate(t.dir, false);
  const s = sched(t, { intervalMs: 1e9 });
  await s.tick();
  s.stop();
  assert.equal(t.checks, 0);
});

test('transport error: retry after 30 min, slot not consumed', async () => {
  const t = { dir: tmp(), now: AT(10), checks: 0 };
  t.check = async () => { t.checks += 1; return { current: '0.1.0', available: null, error: 'unreachable', checkedAt: '' }; };
  const s = sched(t, { intervalMs: 1e9 });
  await s.tick();
  let st = state.readUpdateState(t.dir);
  assert.equal(st.lastAutoCheckAt, undefined);                    // slot still open
  assert.equal(st.nextAttemptAt, new Date(AT(10).getTime() + CHECK_RETRY_MS).toISOString());
  t.now = AT(10, 20);
  await s.tick();
  assert.equal(t.checks, 1);                                      // backoff still running
  t.now = new Date(AT(10).getTime() + CHECK_RETRY_MS + 1);
  await s.tick();
  assert.equal(t.checks, 2);
  s.stop();
});

test('offer => download => ready; same-version+sha256 skips re-download', async () => {
  const t = { dir: tmp(), now: AT(10), downloads: 0 };
  const file = path.join(t.dir, 'kit', 'online', 'setup.exe');
  t.check = async () => ({ current: '0.1.0', available: OFFER, checkedAt: t.now.toISOString() });
  t.download = async ({ dataDir, offer }) => {
    t.downloads += 1;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x'.repeat(offer.size));
    return { ok: true, file };
  };
  const s = sched(t, { intervalMs: 1e9 });
  await s.tick();
  s.stop();
  const st = state.readUpdateState(t.dir);
  assert.equal(st.ready.version, '9.9.9');
  assert.equal(st.ready.file, file);
  // next slot: still offered, already staged — no second download
  t.now = AT(10).getTime() + DAY;
  t.now = new Date(t.now);
  await s.tick();
  assert.equal(t.downloads, 1);
});

test('download failure: downloadFailedAt set, retried after 1 h', async () => {
  const t = { dir: tmp(), now: AT(10), downloads: 0, checks: 0 };
  t.check = async () => { t.checks += 1; return { current: '0.1.0', available: OFFER, checkedAt: '' }; };
  t.download = async () => { t.downloads += 1; return { ok: false, reason: 'sha256-mismatch' }; };
  const s = sched(t, { intervalMs: 1e9 });
  await s.tick();
  let st = state.readUpdateState(t.dir);
  assert.equal(st.ready, undefined);
  assert.equal(st.downloadReason, 'sha256-mismatch');
  assert.equal(st.downloadFailedAt, AT(10).toISOString());
  t.now = AT(10, 30);
  await s.tick();
  assert.equal(t.downloads, 1);                                   // backoff
  t.now = new Date(AT(10).getTime() + DOWNLOAD_RETRY_MS + 1);
  await s.tick();
  assert.equal(t.downloads, 2);
  s.stop();
});

test('wantDownload triggers a check even mid-slot', async () => {
  const t = { dir: tmp(), now: AT(12), checks: 0 };
  state.writeUpdateState(t.dir, {
    lastAutoCheckAt: AT(9, 30).toISOString(), wantDownload: true,
  });
  t.check = async () => { t.checks += 1; return { current: '0.1.0', available: null, checkedAt: '' }; };
  const s = sched(t, { intervalMs: 1e9 });
  await s.tick();
  s.stop();
  assert.equal(t.checks, 1);
  assert.equal(state.readUpdateState(t.dir).wantDownload, undefined);
});

test('stale ready (running version caught up) is deleted', async () => {
  const t = { dir: tmp(), now: AT(10) };
  const file = path.join(t.dir, 'kit', 'online', 'old.exe');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'x');
  state.writeUpdateState(t.dir, { ready: { version: '0.1.0', releaseId: 'v0.1.0', file, size: 1, sha256: 'x', url: 'u' } });
  const s = sched(t, { intervalMs: 1e9 });
  await s.tick();
  s.stop();
  assert.equal(fs.existsSync(file), false);
  assert.equal(state.readUpdateState(t.dir).ready, undefined);
});

test('overlapping ticks share the in-flight pass', async () => {
  const t = { dir: tmp(), now: AT(10), checks: 0 };
  let release;
  const gate = new Promise((r) => { release = r; });
  t.check = async () => { t.checks += 1; await gate; return { current: '0.1.0', available: null, checkedAt: '' }; };
  const s = sched(t, { intervalMs: 1e9 });
  const p1 = s.tick(); const p2 = s.tick();
  release();
  await Promise.all([p1, p2]);
  s.stop();
  assert.equal(t.checks, 1);
});

test('no automatic check before firstDelayMs; first tick runs after it', async () => {
  const t = { dir: tmp(), now: AT(10), checks: 0 };
  t.check = async () => { t.checks += 1; return { current: '0.1.0', available: null, checkedAt: '' }; };
  const s = sched(t, { intervalMs: 1e9, firstDelayMs: 400 });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(t.checks, 0);   // firstDelayMs not yet reached — no auto tick
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(t.checks, 1);   // first automatic tick ran after the delay
  s.stop();
});

test('end-to-end: real signed manifest through the trustedKeys seam + local HTTP', async () => {
  const t = { dir: tmp(), now: AT(10) };
  const key = rm.generateKeyPair();
  const payload = Buffer.from('fake installer bytes');
  const manifest = rm.signManifest({
    manifestVersion: 1, releaseId: 'v9.9.9', builtAt: '2026-03-10T00:00:00Z',
    packages: [{ platform: 'windows-x64', version: '9.9.9', file: 'setup.exe', sha256: crypto.createHash('sha256').update(payload).digest('hex'), size: payload.length }],
  }, key.privateKey);
  const server = http.createServer((req, res) => {
    if (req.url?.endsWith('demOS-manifest.json')) { res.end(JSON.stringify(manifest)); return; }
    res.end(payload);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const fetchImpl = async (url, init) => fetch(String(url).replace('https://github.com', `http://127.0.0.1:${port}`), init);
    const check = () => ou.checkOnlineUpdate({ fetchImpl, trustedKeys: [key.publicKey] });
    const s = sched(t, { intervalMs: 1e9, check, download: ({ dataDir, offer }) => ou.downloadOnlineUpdate({ dataDir, offer, fetchImpl }) });
    await s.tick();
    s.stop();
    const st = state.readUpdateState(t.dir);
    assert.equal(st.ready.version, '9.9.9');
    const staged = fs.readFileSync(st.ready.file);
    assert.deepEqual(staged, payload);
    assert.equal(path.basename(st.ready.file), 'setup.exe');
  } finally {
    server.close();
  }
});

test('downloadOnlineUpdate: wrong hash deletes the temp, never touches the final name', async () => {
  const dir = tmp();
  const payload = Buffer.from('tampered bytes');
  const final = path.join(dir, 'kit', 'online', 'setup.exe');
  let finalSeenDuringDownload = false;
  const fetchImpl = async () => ({
    ok: true, status: 200,
    body: new ReadableStream({
      start(c) {
        // The final name must stay absent while bytes are still in flight.
        finalSeenDuringDownload = fs.existsSync(final);
        c.enqueue(new Uint8Array(payload));
        c.close();
      },
    }),
  });
  const offer = { version: '9.9.9', releaseId: 'v9.9.9', size: payload.length, url: 'http://x/setup.exe', sha256: 'b'.repeat(64) };
  const r = await ou.downloadOnlineUpdate({ dataDir: dir, offer, fetchImpl });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'sha256-mismatch');
  assert.equal(finalSeenDuringDownload, false);
  assert.equal(fs.existsSync(final), false);
  const left = fs.readdirSync(path.join(dir, 'kit', 'online')).filter((f) => f.includes('.part-'));
  assert.deepEqual(left, []);
});

test('cleanup drops other .exe and stale .part, keeps fresh .part and state.json', async () => {
  const t = { dir: tmp(), now: AT(10) };
  const dir = path.join(t.dir, 'kit', 'online');
  fs.mkdirSync(dir, { recursive: true });
  const ready = path.join(dir, 'setup.exe');
  const older = path.join(dir, 'older.exe');
  const stale = path.join(dir, 'old.part-deadbeef00');
  const fresh = path.join(dir, 'new.part-cafe00');
  for (const f of [ready, older, stale, fresh]) fs.writeFileSync(f, 'x');
  const longAgo = new Date(t.now.getTime() - 2 * 60 * 60 * 1000);
  fs.utimesSync(stale, longAgo, longAgo);
  state.writeUpdateState(t.dir, {});
  t.check = async () => ({ current: '0.1.0', available: OFFER, checkedAt: t.now.toISOString() });
  t.download = async () => ({ ok: true, file: ready });
  const s = sched(t, { intervalMs: 1e9 });
  await s.tick();
  s.stop();
  assert.equal(fs.existsSync(ready), true);
  assert.equal(fs.existsSync(older), false);
  assert.equal(fs.existsSync(stale), false);
  assert.equal(fs.existsSync(fresh), true);
  assert.equal(fs.existsSync(path.join(dir, 'state.json')), true);
});
