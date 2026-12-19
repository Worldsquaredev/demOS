/** @jest-environment node */
/**
 * Pull-loop tests (ADR 035): mocked fetch, real ingest path. Covers
 * configured peer + discovered candidates, per-origin cursors persisted
 * to sync-cursors.json, and signature-gated ingest of pushed objects.
 */
import fs from 'fs';
import path from 'path';
import hybridStorage from './hybrid-storage';
import { addCandidate } from './network/discovery';
import { setContactSharing } from './network/contact-sharing';
import { verifyPeerAuth, PEER_AUTH_MESSAGE } from './peer-auth';
import { GET as serveSync } from '../api/storage/sync/route';
import { CryptoUtilsViem } from '../../lib/hybrid/crypto';
import { inShare, shareIndex } from '../../lib/core/records/sealed';
import { signResponse, RESPONSE_CHALLENGE_HEADER, RESPONSE_DID_HEADER, RESPONSE_PROOF_HEADER } from '../../lib/core/records/dht';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

/** ADR 085: a group id outside this node's share (records of a group share one share). */
async function offGroup(base: string): Promise<string> {
  const { groupShare, shareIndex } = await import('../../lib/core/records/sealed');
  const { networkSigner } = await import('./network/network-key');
  const idx = shareIndex(networkSigner().did);
  for (let i = 0; ; i++) { const g = `${base}-${i}`; if (groupShare(g) !== idx) return g; }
}


const CURSOR_FILE = () => path.join(process.env.DEMOS_DATA_DIR!, 'sync-cursors.json');

type Handler = (url: string, init?: any) => Promise<{ ok: boolean; status?: number; json: () => Promise<any> }>;
const okJson = (body: any) => ({ ok: true, status: 200, json: async () => body });
const errJson = (status: number) => ({ ok: false, status, json: async () => ({ error: 'x' }) });
const fixtureKey = generatePrivateKey();
const fixtureDid = `did:ethr:${privateKeyToAccount(fixtureKey).address.toLowerCase()}`;
const signedSync = (page: (url: string, init?: any) => unknown, key = fixtureKey) =>
  async (url: string, init?: any) => {
    const body = JSON.stringify(await page(url, init));
    const challenge = new Headers(init?.headers).get(RESPONSE_CHALLENGE_HEADER);
    expect(challenge).toMatch(/^[0-9a-f]{32}$/);
    const { did, proof } = await signResponse(key, url, challenge!, body);
    return new Response(body, { headers: { [RESPONSE_DID_HEADER]: did, [RESPONSE_PROOF_HEADER]: proof } });
  };

let realFetch: typeof global.fetch;
const calls: { url: string; method: string }[] = [];
const routes = new Map<string, Handler | ((url: string, init?: any) => any)>();

const installFetch = () => {
  calls.length = 0;
  global.fetch = (async (input: any, init?: any) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? 'GET' });
    for (const [prefix, handler] of routes) {
      if (url.startsWith(prefix)) {
        const out = await handler(url, init);
        return out?.ok !== undefined ? out : okJson(out);
      }
    }
    return errJson(404);
  }) as any;
};

const didOf = async () => (await hybridStorage.getStatus()).identity as string;

const signedRecord = async (data: Record<string, unknown>) =>
  hybridStorage.store(data as any);

beforeEach(async () => {
  realFetch = global.fetch;
  installFetch();
  routes.clear();
  await hybridStorage.clear();
  // The runInBand worker shares DEMOS_DATA_DIR: peers.json candidates
  // persisted by other suites must not crowd the 3-per-tick pull window.
  Object.assign((globalThis as any).__demosDiscovery, { peers: [], starters: undefined, loaded: false });
  fs.rmSync(path.join(process.env.DEMOS_DATA_DIR!, 'peers.json'), { force: true });
});

afterEach(() => {
  global.fetch = realFetch;
  delete process.env.DEMOS_PEER_URL;
  delete process.env.DEMOS_OPEN_PEER_SYNC;
  delete process.env.DEMOS_TRUSTED_PEERS;
  delete process.env.DEMOS_PEER_ALLOWLIST;
  delete process.env.NEXT_PUBLIC_DEMOS_STARTER_PEERS;
  fs.rmSync(path.join(process.env.DEMOS_DATA_DIR!, 'peer-contact-settings.json'), { force: true });
});

describe('pull loop', () => {
  it('uses a starter to learn an unknown peer, then exchanges signed records with it while the starter is down', async () => {
    const unavailable = 'https://unavailable.example.test';
    const starter = 'https://starter.example.test';
    const remoteKey = generatePrivateKey();
    const remoteAccount = privateKeyToAccount(remoteKey);
    const introduction = { origin: 'https://volunteer.example.test', did: `did:ethr:${remoteAccount.address.toLowerCase()}`, contact: true };
    process.env.NEXT_PUBLIC_DEMOS_STARTER_PEERS = `${starter},${unavailable}`;
    await setContactSharing(false);
    expect(fs.existsSync(path.join(process.env.DEMOS_DATA_DIR!, 'peers.json'))).toBe(false);
    // The existing closed-federation policy does not trust a starter as a member.
    await hybridStorage._pullTick();
    expect(calls).toEqual([]);
    process.env.DEMOS_OPEN_PEER_SYNC = '1';
    routes.set(`${starter}/api/storage/sync?`, signedSync(() => ({ data: [], nextSeq: 0, headSeq: 0, storeId: 'starter' })));
    routes.set(`${starter}/api/storage/peers`, (_url, init) => {
      expect(new Headers(init.headers).get('x-demos-peer-contacts')).toBe('1');
      expect(new Headers(init.headers).get('x-demos-node-signature')).toMatch(/^0x/);
      return [introduction];
    });
    await hybridStorage._pullTick();
    expect(calls.some(c => c.url.startsWith(`${unavailable}/api/storage/sync?`))).toBe(true);
    expect(calls.some(c => c.url.startsWith(introduction.origin))).toBe(false);
    expect((await hybridStorage.getStatus()).sync).toMatchObject({ connectivity: 'connected', peer: starter });
    const disk = JSON.parse(fs.readFileSync(path.join(process.env.DEMOS_DATA_DIR!, 'peers.json'), 'utf8'));
    expect(disk).toEqual([expect.objectContaining({ ...introduction, source: 'exchange' })]);
    // Choose a public fixture in the local D31 share without overriding retention.
    const localShare = shareIndex((await import('./network/network-key')).networkSigner().did);
    const makeRecord = (i: number) => CryptoUtilsViem.createSignedObject(
      { type: 'pullNote', id: `new-peer-note-${i}`, authorId: introduction.did }, remoteKey, remoteAccount.address.toLowerCase(),
    );
    let remoteRecord = await makeRecord(0);
    for (let i = 1; i < 128 && !inShare(remoteRecord.cid, localShare); i++) remoteRecord = await makeRecord(i);
    expect(inShare(remoteRecord.cid, localShare)).toBe(true);
    expect(await hybridStorage.get(remoteRecord.cid)).toBeUndefined();
    routes.set(`${starter}/api/storage/sync?`, () => errJson(503));
    routes.set(`${introduction.origin}/api/storage/sync?`, signedSync(async (url, init) => {
      const auth = await verifyPeerAuth(new Request(url, init));
      expect(auth).toMatchObject({ ok: true, did: await didOf(), trusted: false });
      return { data: [{ ...remoteRecord, recvSeq: 1 }], nextSeq: 1, headSeq: 1, storeId: 'introduced' };
    }, remoteKey));
    calls.length = 0;
    await hybridStorage._pullTick();
    expect(calls.some(c => c.url.startsWith(`${starter}/api/storage/sync?`))).toBe(true);
    expect(calls.some(c => c.url.startsWith(`${introduction.origin}/api/storage/sync?`))).toBe(true);
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[introduction.origin]?.storeId).toBe('introduced');
    expect(await hybridStorage.get(remoteRecord.cid)).toMatchObject(JSON.parse(JSON.stringify(remoteRecord)));
    expect((await hybridStorage.getStatus()).sync).toMatchObject({ connectivity: 'connected', peer: introduction.origin });

    // The introduced peer can also retrieve a different record from the new node.
    const localRecord = await signedRecord({ type: 'pullNote', id: 'new-install-note', authorId: await didOf() });
    const url = 'https://new-install.example.test/api/storage/sync?type=pullNote&limit=10';
    const timestamp = Date.now();
    const response = await serveSync(new Request(url, { headers: {
      'x-demos-node-did': introduction.did,
      'x-demos-node-timestamp': String(timestamp),
      'x-demos-node-signature': await remoteAccount.signMessage({ message: PEER_AUTH_MESSAGE(introduction.did, timestamp, url) }),
    } }));
    expect(response.status).toBe(200);
    const received = (await response.json()).data.find((record: { cid: string }) => record.cid === localRecord.cid);
    expect(received).toMatchObject(JSON.parse(JSON.stringify(localRecord)));
    expect(await CryptoUtilsViem.verifySignedObject(received)).toBe(true);
  });

  it('does not report a connection on a blank launch when every starter is already offline', async () => {
    const starters = ['https://offline-a.example.test', 'https://offline-b.example.test'];
    const unknown = jest.fn(() => ({ data: [], nextSeq: 0, headSeq: 0, storeId: 'online-unknown' }));
    // The fixture is reachable in the transport but never supplied to discovery.
    routes.set('https://unknown.example.test/api/storage/sync?', unknown);
    for (const starter of starters) routes.set(`${starter}/api/storage/sync?`, () => errJson(503));
    process.env.NEXT_PUBLIC_DEMOS_STARTER_PEERS = starters.join(',');
    process.env.DEMOS_OPEN_PEER_SYNC = '1';
    const candidateFile = path.join(process.env.DEMOS_DATA_DIR!, 'peers.json');
    expect(fs.existsSync(candidateFile)).toBe(false);

    await hybridStorage._pullTick();

    expect(calls.map(({ url }) => new URL(url).origin).sort()).toEqual(starters);
    expect(unknown).not.toHaveBeenCalled();
    expect((await hybridStorage.getStatus()).sync).toMatchObject({ connectivity: 'unreachable-or-rejected', peer: null });
    expect(JSON.parse(fs.readFileSync(candidateFile, 'utf8'))).toEqual([]);
  });

  it('pulls the configured peer and persists a per-origin cursor', async () => {
    const peer = 'http://pull-peer-a.test';
    process.env.DEMOS_PEER_URL = peer;
    const rec = await signedRecord({ type: 'pullNote', id: 'n1', authorId: await didOf(), text: 'hello' });
    // Make the pull genuinely remote: without the local copy, ingest
    // must verify + store it (not just hit the 'duplicate' path).
    await hybridStorage.delete(rec.cid);

    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({ data: [rec], nextSeq: 5, headSeq: 5, storeId: 'store-a', nodeTime: Date.now(), count: 1 })));
    routes.set(`${peer}/api/storage/peers`, () => []);

    await hybridStorage._pullTick();

    expect(calls.some(c => c.url.startsWith(`${peer}/api/storage/sync?`))).toBe(true);
    // The object was ingested (same signed bytes → 'stored' or 'duplicate').
    expect(await hybridStorage.get(rec.cid)).toBeTruthy();
    // Cursor persisted to disk for this origin — the peer's receive seq
    // plus its store identity.
    const cursors = JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'));
    expect(cursors[peer]).toEqual({ storeId: 'store-a', seq: 5 });
    expect((await hybridStorage.getStatus()).sync).toMatchObject({ connectivity: 'connected', peer, peerDid: fixtureDid });

    // Next tick resumes from the seq cursor, not from 0.
    calls.length = 0;
    await hybridStorage._pullTick();
    const syncCall = calls.find(c => c.url.startsWith(`${peer}/api/storage/sync?`))!;
    expect(syncCall.url).toContain('afterSeq=5');
  });

  it.each(['unsigned', 'wrong signer', 'absent signature'])('rejects a configured peer returning HTTP 200 with %s', async (kind) => {
    const peer = `http://configured-${kind.replace(' ', '-')}.test`;
    process.env.DEMOS_PEER_URL = peer;
    const rec = await signedRecord({ type: 'pullNote', id: peer, authorId: await didOf() });
    await hybridStorage.delete(rec.cid);
    const prior = (await hybridStorage.getStatus()).sync.lastSync;
    const exchange = jest.fn(() => []);
    routes.set(`${peer}/api/storage/peers`, exchange);
    routes.set(`${peer}/api/storage/sync?`, async (url, init) => {
      const body = JSON.stringify({ data: [rec], nextSeq: 1, headSeq: 1, storeId: 'impostor' });
      const challenge = new Headers(init?.headers).get(RESPONSE_CHALLENGE_HEADER);
      expect(challenge).toMatch(/^[0-9a-f]{32}$/);
      const headers = new Headers();
      if (kind !== 'unsigned') headers.set(RESPONSE_DID_HEADER, fixtureDid);
      if (kind === 'wrong signer') {
        const { proof } = await signResponse(generatePrivateKey(), url, challenge!, body);
        headers.set(RESPONSE_PROOF_HEADER, proof);
      }
      return new Response(body, { headers });
    });

    await hybridStorage._pullTick();

    expect((await hybridStorage.getStatus()).sync).toMatchObject({
      connectivity: 'unreachable-or-rejected', peer, peerDid: null, lastSync: prior,
      error: 'Peer did not prove its identity',
    });
    expect(await hybridStorage.get(rec.cid)).toBeUndefined();
    expect(exchange).not.toHaveBeenCalled();
    const cursors = fs.existsSync(CURSOR_FILE()) ? JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8')) : {};
    expect(cursors[peer]).toBeUndefined();
  });

  it('stores a record served with an old timestamp but a fresh receive seq', async () => {
    const peer = 'http://pull-peer-late.test';
    process.env.DEMOS_PEER_URL = peer;
    routes.set(`${peer}/api/storage/peers`, () => []);
    // Phase 1: peer serves seq 10 — our cursor advances past any
    // timestamp this late record could carry.
    const rec1 = await signedRecord({ type: 'pullNote', id: 'early1', authorId: await didOf(), text: 'a' });
    await hybridStorage.delete(rec1.cid);
    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({
      data: [{ ...rec1, recvSeq: 10 }], nextSeq: 10, headSeq: 10, count: 1,
    })));
    await hybridStorage._pullTick();
    // Phase 2: a record whose timestamp predates the cursor but whose
    // receive seq is newer must still be delivered. Sign it manually:
    // editing `timestamp` on a stored record would break its signature.
    const signer = (globalThis as any).__demosStorage?.testSigner;
    const toSign = {
      data: { type: 'pullNote', id: 'late1', authorId: await didOf(), text: 'late' },
      publicKey: signer?.publicKey, timestamp: 1, vectorClock: {}, previousCid: undefined,
    };
    const cid = await CryptoUtilsViem.generateCID(toSign);
    const signature = await CryptoUtilsViem.signData({ ...toSign, cid }, signer?.privateKey);
    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({
      data: [{ ...toSign, cid, signature, recvSeq: 11 }], nextSeq: 11, headSeq: 11, count: 1,
    })));
    await hybridStorage._pullTick();
    expect(await hybridStorage.get(cid)).toBeTruthy();
  });

  it('records that keep failing do not starve fresh records behind them (lab 5d13)', async () => {
    const peer = 'http://pull-peer-starve.test';
    process.env.DEMOS_PEER_URL = peer;
    routes.set(`${peer}/api/storage/peers`, () => []);
    const me = await didOf();
    // 12 records with broken signatures: refused every pass, retried up to 40 times.
    const stuck: any[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await signedRecord({ type: 'pullNote', id: `stuck-${i}`, authorId: me, text: 's' });
      await hybridStorage.delete(r.cid);
      stuck.push({ ...r, signature: `0x${'1'.repeat(130)}`, recvSeq: i + 1 });
    }
    const good = await signedRecord({ type: 'pullNote', id: 'reachable', authorId: me, text: 'ok' });
    await hybridStorage.delete(good.cid);
    const page = [...stuck, { ...good, recvSeq: 13 }];
    routes.set(`${peer}/api/storage/sync?`, signedSync((url: string) => {
      const after = Number(url.match(/afterSeq=(\d+)/)?.[1] ?? '0');
      return { data: page.filter((r) => r.recvSeq > after), nextSeq: 13, headSeq: 13, storeId: 'starve', count: 13 };
    }));
    for (let i = 0; i < 4 && !(await hybridStorage.get(good.cid)); i++) await hybridStorage._pullTick();
    expect(await hybridStorage.get(good.cid)).toBeTruthy();       // reached in a few passes, not 40+
    expect(await hybridStorage.get(stuck[0].cid)).toBeUndefined(); // refused records stay refused
    const cursors = JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'));
    expect(cursors[peer].seq).toBe(0);                             // retries still hold the cursor back
  });

  it('out of budget, the cursor floors below every unprocessed record, not just the next in order', async () => {
    // Ingest order is by dependency rank, not receive seq: the record that
    // breaks the budget can be served later than records still queued
    // behind it. Flooring at that one record alone skipped the earlier
    // ones for good once the stage was gone (restart, unlock).
    const peer = 'http://pull-peer-floor.test';
    process.env.DEMOS_PEER_URL = peer;
    routes.set(`${peer}/api/storage/peers`, () => []);
    const { CryptoUtilsViem } = await import('../../lib/hybrid/crypto');
    const { mkTestAccount } = await import('../test-utils/accounts');
    const other = await mkTestAccount('floor-other');
    // Signed by hand with a broken signature: refused and retried every pass.
    const broken = async (data: Record<string, unknown>, recvSeq: number) => {
      const toSign = { data: { chainSeq: 0, ...data, authorId: other.accountId }, publicKey: other.device.address,
        timestamp: Date.now(), vectorClock: {}, previousCid: undefined };
      const cid = await CryptoUtilsViem.generateCID(toSign);
      return { ...toSign, cid, signature: `0x${'1'.repeat(130)}`, recvSeq };
    };
    // Served first, ingested last (middle rank).
    const page: any[] = [await broken({ type: 'pullNote', id: 'floor-late', text: 'l' }, 1)];
    // Ten low-rank records served after it fill the pass budget.
    for (let i = 0; i < 10; i++) page.push(await broken({ type: 'profile', id: `floor-${i}`, name: 'p' }, i + 2));
    routes.set(`${peer}/api/storage/sync?`, signedSync((url: string) => {
      const after = Number(url.match(/afterSeq=(\d+)/)?.[1] ?? '0');
      return { data: page.filter((r) => r.recvSeq > after), nextSeq: 11, headSeq: 11, storeId: 'floor', count: 11 };
    }));
    await hybridStorage._pullTick();
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer].seq).toBe(0);
  });

  it('iterates discovered candidates under open sync', async () => {
    const peer = 'http://pull-peer-b.test';
    process.env.DEMOS_PEER_URL = peer;
    process.env.DEMOS_OPEN_PEER_SYNC = '1';
    const cand = 'http://pull-cand-b.test';
    addCandidate({ origin: cand, did: `did:ethr:0x${'9'.repeat(40)}`, source: 'exchange' });

    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({ data: [], nodeTime: Date.now(), count: 0 })));
    routes.set(`${peer}/api/storage/peers`, () => []);
    routes.set(`${cand}/api/storage/sync?`, signedSync(() => ({ data: [], nodeTime: Date.now(), count: 0 })));
    routes.set(`${cand}/api/storage/peers`, () => []);

    await hybridStorage._pullTick();
    expect(calls.some(c => c.url.startsWith(`${peer}/api/storage/sync?`))).toBe(true);
    expect(calls.some(c => c.url.startsWith(`${cand}/api/storage/sync?`))).toBe(true);
  });

  it('keeps the proven DID of the connected peer when a later candidate fails in the same tick', async () => {
    process.env.DEMOS_OPEN_PEER_SYNC = '1';
    const key = generatePrivateKey();
    const did = `did:ethr:${privateKeyToAccount(key).address.toLowerCase()}`;
    const proven = 'http://pull-proven.test';
    const failing = 'http://pull-failing.test';
    addCandidate({ origin: proven, did, source: 'dht' });
    addCandidate({ origin: failing, did: `did:ethr:0x${'8'.repeat(40)}`, source: 'dht' });
    routes.set(`${proven}/api/storage/sync?`, async (url, init) => {
      const body = JSON.stringify({ data: [], nextSeq: 0, headSeq: 0, storeId: 'proven' });
      const signed = await signResponse(key, url, init.headers[RESPONSE_CHALLENGE_HEADER], body);
      const headers = new Headers({ [RESPONSE_DID_HEADER]: signed.did, [RESPONSE_PROOF_HEADER]: signed.proof });
      return { ok: true, status: 200, headers, text: async () => body, json: async () => JSON.parse(body) };
    });
    routes.set(`${failing}/api/storage/sync?`, () => errJson(503));

    await hybridStorage._pullTick();
    const order = calls.filter(c => c.url.includes('/api/storage/sync?')).map(c => new URL(c.url).origin);
    expect(order).toEqual([proven, failing]);
    expect((await hybridStorage.getStatus()).sync).toMatchObject({ connectivity: 'connected', peer: proven, peerDid: did });
  });

  it('skips non-allowlisted candidates in closed mode but pulls allowlisted ones', async () => {
    const closed = 'http://pull-closed.test';
    const trustedDid = `did:ethr:0x${'8'.repeat(40)}`;
    const trusted = 'http://pull-trusted.test';
    process.env.DEMOS_TRUSTED_PEERS = trustedDid;
    addCandidate({ origin: closed, did: `did:ethr:0x${'7'.repeat(40)}`, source: 'exchange' });
    addCandidate({ origin: trusted, did: trustedDid, source: 'exchange' });

    routes.set(`${closed}/api/storage/sync?`, () => ({ data: [], nodeTime: 0, count: 0 }));
    routes.set(`${trusted}/api/storage/sync?`, signedSync(() => ({ data: [], nodeTime: 0, count: 0 })));
    routes.set(`${trusted}/api/storage/peers`, () => []);

    await hybridStorage._pullTick();
    expect(calls.some(c => c.url.startsWith(closed))).toBe(false);
    expect(calls.some(c => c.url.startsWith(trusted))).toBe(true);
  });

  it('rejects unverifiable pushed objects — node trust never substitutes for signatures', async () => {
    const peer = 'http://pull-peer-c.test';
    process.env.DEMOS_PEER_URL = peer;
    const forged = {
      cid: 'forged-pull-1',
      data: { type: 'pullNote', id: 'evil', authorId: await didOf() },
      timestamp: Date.now() + 60_000,
      signature: '0xdeadbeef',
      publicKey: '0x' + '0'.repeat(40),
      vectorClock: {},
      recvSeq: 7,
    };
    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({ data: [forged], nextSeq: 7, headSeq: 7, nodeTime: Date.now(), count: 1 })));
    routes.set(`${peer}/api/storage/peers`, () => []);

    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await hybridStorage._pullTick();
    warn.mockRestore();

    expect(await hybridStorage.get('forged-pull-1')).toBeUndefined();
    // Cursor holds below the forged record's seq for a bounded retry —
    // its failure may be a sigchain that hasn't landed. After
    // PULL_RETRY_MAX attempts the record is dropped and the cursor
    // moves on, so a forged page still cannot wedge sync.
    const cursors = JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'));
    expect(cursors[peer].seq).toBe(6);
    for (let i = 0; i < 45; i++) await hybridStorage._pullPeer(peer);
    const after = JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'));
    expect(after[peer].seq).toBe(7);
  });

  it('restarts the origin cursor at 0 when the peer store resets', async () => {
    const peer = 'http://pull-peer-reset.test';
    process.env.DEMOS_PEER_URL = peer;
    const rec = await signedRecord({ type: 'pullNote', id: 'r1', authorId: await didOf(), text: 'x' });
    await hybridStorage.delete(rec.cid);
    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({
      data: [], nextSeq: 9, headSeq: 9, storeId: 'store-1', count: 0,
    })));
    routes.set(`${peer}/api/storage/peers`, () => []);
    await hybridStorage._pullTick();
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer])
      .toEqual({ storeId: 'store-1', seq: 9 });
    // Peer store was wiped: new storeId, head back at 1 — the client
    // must restart this origin from 0 and re-ingest.
    routes.set(`${peer}/api/storage/sync?`, signedSync((url) => ({
      data: [{ ...rec, recvSeq: 1 }],
      nextSeq: 1, headSeq: 1, storeId: 'store-2', count: 1,
    })));
    calls.length = 0;
    await hybridStorage._pullTick();
    const syncCall = calls.find(c => c.url.startsWith(`${peer}/api/storage/sync?`))!;
    expect(syncCall.url).toContain('afterSeq=9');
    expect(calls.some(c => c.url.includes('afterSeq=0'))).toBe(true);
    expect(await hybridStorage.get(rec.cid)).toBeTruthy();
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer])
      .toEqual({ storeId: 'store-2', seq: 1 });
  });

  it('re-pulls a record skipped while a non-member once this account joins (F2)', async () => {
    const peer = 'http://pull-peer-f2.test';
    process.env.DEMOS_PEER_URL = peer;
    const { ensureTestAccount } = await import('./records/enforced');
    const { getUnlocked } = await import('./device/keystore');
    const { inShare, shareIndex } = await import('../../lib/core/records/sealed');
    const { CryptoUtilsViem } = await import('../../lib/hybrid/crypto');
    const { mkTestAccount } = await import('../test-utils/accounts');
    const { writeRecord } = await import('./records/write');
    const myAccountId = await ensureTestAccount();
    const me = getUnlocked()!;
    const owner = await mkTestAccount('f2-owner');
    const F2 = await offGroup('f2-comm');
    const signAs = async (data: Record<string, unknown>) => {
      const toSign = {
        data: { chainSeq: 0, createdAt: new Date().toISOString(), ...data, authorId: owner.accountId },
        publicKey: owner.device.address, timestamp: Date.now(), vectorClock: {}, previousCid: undefined,
      };
      const cid = await CryptoUtilsViem.generateCID(toSign);
      const signature = await CryptoUtilsViem.signData({ ...toSign, cid }, owner.device.privateKey);
      return { ...toSign, cid, signature };
    };
    const community = await signAs({ type: 'community', id: F2, name: 'f2', visibility: 'public', ownerId: owner.accountId });
    const membership = await signAs({ type: 'membership', id: `${F2}|${owner.accountId}`, communityId: F2, accountId: owner.accountId, status: 'joined' });
    // Re-sign until the proposal lands outside our deterministic share —
    // while a non-member it must be skipped for certain, not by luck.
    let proposal: any;
    for (let i = 0; i < 256; i++) {
      proposal = await signAs({
        type: 'proposal', id: 'f2-prop', title: `Late join history ${i}`,
        communityId: F2, ownerId: owner.accountId, status: 'published',
      });
      if (!inShare(proposal.cid, shareIndex((await import('./network/network-key')).networkSigner().did))) break;
    }
    expect(inShare(proposal.cid, shareIndex((await import('./network/network-key')).networkSigner().did))).toBe(false);

    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({
      data: [community, membership, proposal],
      nextSeq: 7, headSeq: 7, storeId: 'f2-store', nodeTime: Date.now(), count: 3,
    })));
    routes.set(`${peer}/api/storage/peers`, () => []);

    await hybridStorage._pullTick();
    // Skipped by the share split while a non-member; cursor moved past it.
    expect(await hybridStorage.get(proposal.cid)).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer].seq).toBe(7);

    // This account joins the community — written locally on this node.
    await writeRecord({
      type: 'membership', id: `${F2}|${myAccountId}`, communityId: F2,
      accountId: myAccountId, status: 'joined',
    });

    calls.length = 0;
    await hybridStorage._pullTick();
    // The pull restarted at the beginning so the peer re-serves history ...
    expect(calls.some(c => c.url.includes('afterSeq=0'))).toBe(true);
    // ... and the record skipped while a non-member is held now.
    expect(await hybridStorage.get(proposal.cid)).toBeTruthy();
  });

  it('a join during an in-flight pull still restarts the cursor (F2 race)', async () => {
    const peer = 'http://pull-peer-f2race.test';
    process.env.DEMOS_PEER_URL = peer;
    const { ensureTestAccount } = await import('./records/enforced');
    const { writeRecord } = await import('./records/write');
    const myAccountId = await ensureTestAccount();
    const rec = await signedRecord({ type: 'pullNote', id: 'race1', authorId: await didOf(), text: 'x' });
    await hybridStorage.delete(rec.cid);
    // Hold the sync response open until the join lands mid-pass.
    let release: (v: unknown) => void;
    const gate = new Promise((r) => { release = r; });
    routes.set(`${peer}/api/storage/sync?`, signedSync(async () => {
      await gate;
      return { data: [rec], nextSeq: 7, headSeq: 7, storeId: 'race-store', nodeTime: Date.now(), count: 1 };
    }));
    routes.set(`${peer}/api/storage/peers`, () => []);
    const pull = hybridStorage._pullPeer(peer);
    await writeRecord({ type: 'community', id: 'race-comm', name: 'race', visibility: 'public' });
    await writeRecord({
      type: 'membership', id: `race-comm|${myAccountId}`, communityId: 'race-comm',
      accountId: myAccountId, status: 'joined',
    });
    release!(undefined);
    await pull;
    // The pass must not write its advanced cursor back over seq 0 — the
    // next pull re-serves everything skipped before the membership.
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer])
      .toEqual({ storeId: 'race-store', seq: 0 });
  });

  it('retries a member-scoped record whose parent has not arrived instead of skipping it (5d lab)', async () => {
    // The 5d lab failure: a late joiner's community-key wrap was served
    // after the ballots it unlocks — the ballots looked unscoped to
    // communityIdOf, failed the share split and were skipped permanently.
    const peer = 'http://pull-peer-pending.test';
    process.env.DEMOS_PEER_URL = peer;
    const { ensureTestAccount } = await import('./records/enforced');
    const { getUnlocked } = await import('./device/keystore');
    const { inShare, shareIndex } = await import('../../lib/core/records/sealed');
    const { CryptoUtilsViem } = await import('../../lib/hybrid/crypto');
    const { mkTestAccount } = await import('../test-utils/accounts');
    const { writeRecord } = await import('./records/write');
    const myAccountId = await ensureTestAccount();
    const me = getUnlocked()!;
    const owner = await mkTestAccount('pending-owner');
    const signAs = async (data: Record<string, unknown>) => {
      const toSign = {
        data: { chainSeq: 0, createdAt: new Date().toISOString(), ...data, authorId: owner.accountId },
        publicKey: owner.device.address, timestamp: Date.now(), vectorClock: {}, previousCid: undefined,
      };
      const cid = await CryptoUtilsViem.generateCID(toSign);
      const signature = await CryptoUtilsViem.signData({ ...toSign, cid }, owner.device.privateKey);
      return { ...toSign, cid, signature };
    };
    // Already a member — the verdict is not "non-member", it is "can't
    // resolve the scope yet".
    await writeRecord({ type: 'community', id: 'pending-comm', name: 'p', visibility: 'public', ownerId: owner.accountId });
    await writeRecord({ type: 'membership', id: `pending-comm|${myAccountId}`, communityId: 'pending-comm', accountId: myAccountId, status: 'joined' });
    // A record scoped by a parent this node has not been served yet —
    // out of share for certain so the old code skipped it for good.
    // pullNote is not engine-enforced: the test exercises the pull loop,
    // not the ballot validator.
    let ballot: any;
    for (let i = 0; i < 256; i++) {
      ballot = await signAs({ type: 'pullNote', id: `pb-${i}`, targetType: 'pullNote', targetId: 'pending-parent' });
      if (!inShare(ballot.cid, shareIndex((await import('./network/network-key')).networkSigner().did))) break;
    }
    expect(inShare(ballot.cid, shareIndex((await import('./network/network-key')).networkSigner().did))).toBe(false);
    const poll = await signAs({ type: 'pullNote', id: 'pending-parent', communityId: 'pending-comm' });

    // Pass 1: only the ballot is served — no parent yet.
    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({
      data: [{ ...ballot, recvSeq: 5 }], nextSeq: 5, headSeq: 5, storeId: 'p-store', nodeTime: Date.now(), count: 1,
    })));
    routes.set(`${peer}/api/storage/peers`, () => []);
    await hybridStorage._pullTick();
    expect(await hybridStorage.get(ballot.cid)).toBeUndefined();
    // Retryable, not skipped: the cursor holds below the record so the
    // peer re-serves it.
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer].seq).toBe(4);

    // Pass 2: the parent poll arrives; the re-served ballot resolves its
    // member community and is held.
    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({
      data: [{ ...ballot, recvSeq: 5 }, { ...poll, recvSeq: 6 }],
      nextSeq: 6, headSeq: 6, storeId: 'p-store', nodeTime: Date.now(), count: 2,
    })));
    await hybridStorage._pullTick();
    // Fresh records run before retries, so the parent poll lands first
    // and the re-served ballot resolves in the same pass.
    expect(await hybridStorage.get(poll.cid)).toBeTruthy();
    expect(await hybridStorage.get(ballot.cid)).toBeTruthy();
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer].seq).toBe(6);
  });

  it('a child served before its parent still lands in the same pass (lab 5d13 ordering)', async () => {
    // Lab 5d13: a phone refused one poll 26 times (missing-proposal) because
    // records of one rank were tried in served order, children first.
    const peer = 'http://pull-peer-order.test';
    process.env.DEMOS_PEER_URL = peer;
    const { ensureTestAccount } = await import('./records/enforced');
    const { CryptoUtilsViem } = await import('../../lib/hybrid/crypto');
    const { mkTestAccount } = await import('../test-utils/accounts');
    const { writeRecord } = await import('./records/write');
    const myAccountId = await ensureTestAccount();
    const owner = await mkTestAccount('order-owner');
    const other = await mkTestAccount('order-other');
    const signAs = async (data: Record<string, unknown>) => {
      const toSign = {
        data: { chainSeq: 0, createdAt: new Date().toISOString(), ...data, authorId: owner.accountId },
        publicKey: owner.device.address, timestamp: Date.now(), vectorClock: {}, previousCid: undefined,
      };
      const cid = await CryptoUtilsViem.generateCID(toSign);
      const signature = await CryptoUtilsViem.signData({ ...toSign, cid }, owner.device.privateKey);
      return { ...toSign, cid, signature };
    };
    await writeRecord({ type: 'community', id: 'order-comm', name: 'o', visibility: 'public', ownerId: owner.accountId });
    await writeRecord({ type: 'membership', id: `order-comm|${myAccountId}`, communityId: 'order-comm', accountId: myAccountId, status: 'joined' });
    const membership = await signAs({ type: 'membership', id: `order-comm|${owner.accountId}`, communityId: 'order-comm', accountId: owner.accountId, status: 'joined' });
    const proposal = await signAs({ type: 'proposal', id: 'order-prop', title: 'Order', communityId: 'order-comm', ownerId: owner.accountId, status: 'published' });
    const invite = await signAs({ type: 'collaboration', id: `order-prop|${other.accountId}`, proposalId: 'order-prop', collaboratorId: other.accountId, status: 'invited' });
    // Served child first: invite, then proposal, then the owner's membership.
    const data = [{ ...invite, recvSeq: 1 }, { ...proposal, recvSeq: 2 }, { ...membership, recvSeq: 3 }];
    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({
      data, nextSeq: 3, headSeq: 3, storeId: 'o-store', nodeTime: Date.now(), count: 3,
    })));
    routes.set(`${peer}/api/storage/peers`, () => []);
    await hybridStorage._pullTick();
    for (const r of data) { const t = (r.data as { type?: string }).type; expect([t, !!(await hybridStorage.get(r.cid))]).toEqual([t, true]); }
    // Nothing was refused, so nothing holds the cursor back.
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer].seq).toBe(3);
  });
  it('unlock replay rewinds to the earliest dropped record, not 0, and skips held records', async () => {
    const peer = 'http://pull-peer-replay.test';
    process.env.DEMOS_PEER_URL = peer;
    const { resetPullState } = await import('./hybrid-storage');
    const { getUnlocked } = await import('./device/keystore');
    const { inShare, shareIndex } = await import('../../lib/core/records/sealed');
    const { CryptoUtilsViem } = await import('../../lib/hybrid/crypto');
    const { mkTestAccount } = await import('../test-utils/accounts');
    const { writeRecord } = await import('./records/write');
    const me = getUnlocked()!;
    const owner = await mkTestAccount('replay-owner');
    const signAs = async (data: Record<string, unknown>) => {
      const toSign = {
        data: { chainSeq: 0, createdAt: new Date().toISOString(), ...data, authorId: owner.accountId },
        publicKey: owner.device.address, timestamp: Date.now(), vectorClock: {}, previousCid: undefined,
      };
      const cid = await CryptoUtilsViem.generateCID(toSign);
      const signature = await CryptoUtilsViem.signData({ ...toSign, cid }, owner.device.privateKey);
      return { ...toSign, cid, signature };
    };
    const { ensureTestAccount } = await import('./records/enforced');
    const myAccountId = await ensureTestAccount();
    await writeRecord({ type: 'community', id: 'replay-comm', name: 'r', visibility: 'public', ownerId: owner.accountId });
    await writeRecord({ type: 'membership', id: `replay-comm|${myAccountId}`, communityId: 'replay-comm', accountId: myAccountId, status: 'joined' });
    // A record that stays pending (scope never resolves) at seq 5.
    let pending: any;
    for (let i = 0; i < 256; i++) {
      pending = await signAs({ type: 'pullNote', id: `rp-${i}`, targetType: 'pullNote', targetId: 'never-served' });
      if (!inShare(pending.cid, shareIndex((await import('./network/network-key')).networkSigner().did))) break;
    }
    // Plus held records that advance the cursor well past it.
    const held = await signAs({ type: 'pullNote', id: 'rp-held', communityId: 'replay-comm' });
    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({
      data: [{ ...pending, recvSeq: 5 }, { ...held, recvSeq: 9 }],
      nextSeq: 9, headSeq: 9, storeId: 'r-store', nodeTime: Date.now(), count: 2,
    })));
    routes.set(`${peer}/api/storage/peers`, () => []);
    await hybridStorage._pullTick();
    // Held stored; pending floored the cursor at 4 and seeded pendingSeq.
    expect(await hybridStorage.get(held.cid)).toBeTruthy();
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer].seq).toBe(4);
    // Drive the cursor forward by exhausting the pending retries.
    for (let i = 0; i < 45; i++) await hybridStorage._pullTick();
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer].seq).toBe(9);
    // Unlock: rewinds to the pending record's seq (4), not 0.
    resetPullState();
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer].seq).toBe(4);
    // The re-served page contains the held record with a CORRUPTED
    // signature and the pending record's missing parent: the held
    // fast-path skips the corrupted record before signature verify (no
    // verify, no retry floor) and the pending record finally resolves.
    const parent = await signAs({ type: 'pullNote', id: 'never-served', communityId: 'replay-comm' });
    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({
      data: [{ ...pending, recvSeq: 5 }, { ...held, recvSeq: 9, signature: '0x00' }, { ...parent, recvSeq: 10 }],
      nextSeq: 10, headSeq: 10, storeId: 'r-store', nodeTime: Date.now(), count: 3,
    })));
    for (let i = 0; i < 3; i++) await hybridStorage._pullTick();
    expect((await hybridStorage.get(held.cid))!.signature).not.toBe('0x00');
    expect(await hybridStorage.get(pending.cid)).toBeTruthy();
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer].seq).toBe(10);
  });

  it('locked node parks scope-pending records instead of re-validating them every pass', async () => {
    // The 5d lab wedge: a locked node retries every member-community
    // record each pull (the scope can never resolve while locked), so it
    // sat at full CPU forever. Locked pulls must park them behind the
    // cursor — unlock's resetPullState re-serves the pending floor.
    const peer = 'http://pull-peer-locked.test';
    process.env.DEMOS_PEER_URL = peer;
    const { ensureTestAccount } = await import('./records/enforced');
    const { getUnlocked, lock, unlock } = await import('./device/keystore');
    const { inShare, shareIndex } = await import('../../lib/core/records/sealed');
    const { CryptoUtilsViem } = await import('../../lib/hybrid/crypto');
    const { mkTestAccount } = await import('../test-utils/accounts');
    const { writeRecord } = await import('./records/write');
    const myAccountId = await ensureTestAccount();
    const me = getUnlocked()!;
    const owner = await mkTestAccount('locked-owner');
    const LOCKED = await offGroup('locked-comm');
    const signAs = async (data: Record<string, unknown>) => {
      const toSign = {
        data: { chainSeq: 0, createdAt: new Date().toISOString(), ...data, authorId: owner.accountId },
        publicKey: owner.device.address, timestamp: Date.now(), vectorClock: {}, previousCid: undefined,
      };
      const cid = await CryptoUtilsViem.generateCID(toSign);
      const signature = await CryptoUtilsViem.signData({ ...toSign, cid }, owner.device.privateKey);
      return { ...toSign, cid, signature };
    };
    await writeRecord({ type: 'community', id: LOCKED, name: 'l', visibility: 'public', ownerId: owner.accountId });
    await writeRecord({ type: 'membership', id: `${LOCKED}|${myAccountId}`, communityId: LOCKED, accountId: myAccountId, status: 'joined' });
    // Locked, the pull holds by the duty key's DID (ADR 076) or, with none,
    // the node's own identity; unlocked by the device DID. The record must
    // be out of share for every one, or about one run in four it is
    // legitimately held and the test flakes.
    lock();
    const { getDutyKeySync } = await import('./device/duty-key');
    const lockedDids = [me.device.did, await didOf(), getDutyKeySync()?.did, (await import('./network/network-key')).networkSigner().did].filter((d): d is string => !!d);
    let pending: any;
    for (let i = 0; i < 256; i++) {
      pending = await signAs({ type: 'pullNote', id: `lk-${i}`, communityId: LOCKED, targetType: 'pullNote', targetId: 'locked-parent' });
      if (lockedDids.every((d) => !inShare(pending.cid, shareIndex(d)))) break;
    }
    const parent = await signAs({ type: 'pullNote', id: 'locked-parent', communityId: LOCKED });
    routes.set(`${peer}/api/storage/sync?`, signedSync(() => ({
      data: [{ ...pending, recvSeq: 5 }, { ...parent, recvSeq: 6 }],
      nextSeq: 6, headSeq: 6, storeId: 'l-store', nodeTime: Date.now(), count: 2,
    })));
    routes.set(`${peer}/api/storage/peers`, () => []);

    await hybridStorage._pullTick();
    // Parked: not stored, but no retry floor — the cursor advanced past
    // the record with pendingSeq keeping it owed for the unlock replay.
    expect(await hybridStorage.get(pending.cid)).toBeUndefined();
    const parked = JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer];
    expect(parked.seq).toBe(6);
    expect(parked.pendingSeq).toBe(4);
    // A repeat pass does not rewind either — no per-pass re-validation.
    await hybridStorage._pullTick();
    expect(JSON.parse(fs.readFileSync(CURSOR_FILE(), 'utf8'))[peer].seq).toBe(6);

    // Unlock replays from the floor; the re-served pair stores in order.
    await unlock((globalThis as { __demosTestAccountPin?: string }).__demosTestAccountPin!);
    await hybridStorage._pullTick();
    expect(await hybridStorage.get(parent.cid)).toBeTruthy();
    await hybridStorage._pullTick();
    expect(await hybridStorage.get(pending.cid)).toBeTruthy();
  });
});
