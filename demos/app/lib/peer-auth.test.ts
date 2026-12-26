// Peer handshake verification. viem is ESM-source in this tree — mock
// recoverMessageAddress faithfully: a valid signature embeds the signer
// address (like real ECDSA recovery).
jest.mock('viem', () => ({
  recoverMessageAddress: async ({ message, signature }: { message: string; signature: string }) => {
    const m = /^0xpeer:([0-9a-f]{64}):(0x[0-9a-fA-F]{40})$/.exec(signature);
    if (!m) throw new Error('invalid signature');
    const expect = require('crypto').createHash('sha256').update(message).digest('hex');
    if (m[1] !== expect) throw new Error('signature does not match message');
    return m[2];
  },
}), { virtual: true });

import { verifyPeerAuth, peerAllowlist, PEER_AUTH_MESSAGE } from './peer-auth';

const ADDR = '0x' + 'ab'.repeat(20);
const DID = `did:ethr:${ADDR}`;

const sign = (did: string, ts: number) =>
  `0xpeer:${require('crypto').createHash('sha256').update(PEER_AUTH_MESSAGE(did, ts, 'https://node.test/api/storage/sync')).digest('hex')}:${ADDR}`;

const req = (headers: Record<string, string>) =>
  ({ url: 'https://node.test/api/storage/sync', headers: { get: (k: string) => headers[k] ?? null } }) as any;

let lastTimestamp = 0;
const freshTimestamp = () => lastTimestamp = Math.max(Date.now(), lastTimestamp + 1);

const authHeaders = (overrides: Record<string, string> = {}) => {
  const ts = freshTimestamp();
  return {
    'x-demos-node-did': DID,
    'x-demos-node-timestamp': String(ts),
    'x-demos-node-signature': sign(DID, ts),
    ...overrides,
  };
};

beforeEach(() => {
  process.env.DEMOS_TRUSTED_PEERS = DID;
});

afterEach(() => {
  delete process.env.DEMOS_TRUSTED_PEERS;
  delete process.env.DEMOS_PEER_ALLOWLIST;
  delete process.env.DEMOS_PEER_OPEN;
  delete process.env.DEMOS_OPEN_PEER_SYNC;
});

describe('verifyPeerAuth', () => {
  it('rejects the same signed envelope on the same target', async () => {
    const headers = authHeaders();
    expect(await verifyPeerAuth(req(headers))).toMatchObject({ ok: true });
    expect(await verifyPeerAuth(req(headers))).toMatchObject({
      ok: false, status: 401, error: 'Peer authentication has already been used',
    });
    expect(await verifyPeerAuth(req(authHeaders()))).toMatchObject({ ok: true });
  });

  it.each(['https://other.test/api/storage/sync', 'https://node.test/api/relay/onion'])('rejects replay to %s', async url => {
    const request = req(authHeaders());
    request.url = url;
    expect(await verifyPeerAuth(request)).toMatchObject({ ok: false, status: 401 });
  });

  it('verifies the incoming Host when Next normalizes the internal request URL', async () => {
    const request = req(authHeaders({ host: 'node.test' }));
    request.url = 'https://localhost:43179/api/storage/sync';
    expect(await verifyPeerAuth(request)).toEqual({ ok: true, did: DID, trusted: true });
  });

  describe('behind the entry node HTTPS proxy (DEMOS_PEER_CONTACT_ORIGIN)', () => {
    afterEach(() => { delete process.env.DEMOS_PEER_CONTACT_ORIGIN; });
    // The proxy terminates TLS: the request reaches the node as http with
    // the public Host, but the peer signed https://<public name>/....
    const viaProxy = (host: string, path = '/api/storage/sync') => {
      const ts = freshTimestamp();
      const sig = `0xpeer:${require('crypto').createHash('sha256').update(PEER_AUTH_MESSAGE(DID, ts, `https://node.test${path}`)).digest('hex')}:${ADDR}`;
      const r = req({ 'x-demos-node-did': DID, 'x-demos-node-timestamp': String(ts), 'x-demos-node-signature': sig, host });
      r.url = `http://127.0.0.1:43179${path}`;
      return r;
    };

    it('was refused before: the node checked http:// while the peer signed https://', async () => {
      expect(await verifyPeerAuth(viaProxy('node.test'))).toMatchObject({ ok: false, status: 401 });
    });

    it('verifies against the configured public origin when the Host names it', async () => {
      process.env.DEMOS_PEER_CONTACT_ORIGIN = 'https://node.test';
      expect(await verifyPeerAuth(viaProxy('node.test'))).toEqual({ ok: true, did: DID, trusted: true });
      expect(await verifyPeerAuth(viaProxy('node.test:443'))).toEqual({ ok: true, did: DID, trusted: true });
    });

    it('still binds the path, and other hosts keep the plain-http rule', async () => {
      process.env.DEMOS_PEER_CONTACT_ORIGIN = 'https://node.test';
      const replay = viaProxy('node.test');
      replay.url = 'http://127.0.0.1:43179/api/relay/onion';
      expect(await verifyPeerAuth(replay)).toMatchObject({ ok: false, status: 401 });
      expect(await verifyPeerAuth(viaProxy('other.test'))).toMatchObject({ ok: false, status: 401 });
      expect(await verifyPeerAuth(viaProxy('node.test:8443'))).toMatchObject({ ok: false, status: 401 });
    });
  });

  it('does not accept a forwarded host in place of the signed incoming Host', async () => {
    expect(await verifyPeerAuth(req(authHeaders({ host: 'other.test', 'x-forwarded-host': 'node.test' })))).toMatchObject({ ok: false, status: 401 });
    expect(await verifyPeerAuth(req(authHeaders({ host: 'user@node.test' })))).toMatchObject({ ok: false, status: 401 });
  });

  it('rejects legacy unbound signatures (clean alpha cutover)', async () => {
    const ts = Date.now();
    const signature = `0xpeer:${require('crypto').createHash('sha256').update(`demos-peer-auth:${DID}:${ts}`).digest('hex')}:${ADDR}`;
    expect(await verifyPeerAuth(req(authHeaders({
      'x-demos-node-timestamp': String(ts), 'x-demos-node-signature': signature,
    })))).toMatchObject({ ok: false, status: 401 });
  });
  it('accepts a valid handshake from a trusted peer and returns the DID', async () => {
    const res = await verifyPeerAuth(req(authHeaders()));
    expect(res).toEqual({ ok: true, did: DID, trusted: true });
  });

  it('is disabled with no trusted peers — even a perfectly valid handshake', async () => {
    delete process.env.DEMOS_TRUSTED_PEERS;
    expect(await verifyPeerAuth(req(authHeaders()))).toMatchObject({ ok: false, status: 403 });
    expect(await verifyPeerAuth(req({}))).toMatchObject({ ok: false, status: 403 });
  });

  it('honors the legacy DEMOS_PEER_ALLOWLIST alias', async () => {
    delete process.env.DEMOS_TRUSTED_PEERS;
    process.env.DEMOS_PEER_ALLOWLIST = DID;
    expect(await verifyPeerAuth(req(authHeaders()))).toEqual({ ok: true, did: DID, trusted: true });
  });

  it('does not let DEMOS_PEER_OPEN bypass the trusted-peer requirement', async () => {
    delete process.env.DEMOS_TRUSTED_PEERS;
    process.env.DEMOS_PEER_OPEN = '1';
    expect(await verifyPeerAuth(req({}))).toMatchObject({ ok: false, status: 403 });
  });

  it('rejects missing headers when peers are configured', async () => {
    const res = await verifyPeerAuth(req({}));
    expect(res).toMatchObject({ ok: false, status: 401 });
  });

  it('rejects a signature that does not match the claimed DID', async () => {
    const ts = Date.now();
    const forged = authHeaders({
      'x-demos-node-did': 'did:ethr:0x' + 'cd'.repeat(20),
      'x-demos-node-signature': sign(DID, ts),
    });
    forged['x-demos-node-timestamp'] = String(ts);
    const res = await verifyPeerAuth(req(forged));
    expect(res).toMatchObject({ ok: false, status: 401 });
  });

  it('rejects stale timestamps', async () => {
    const stale = Date.now() - 120_000;
    const res = await verifyPeerAuth(req(authHeaders({
      'x-demos-node-timestamp': String(stale),
      'x-demos-node-signature': sign(DID, stale),
    })));
    expect(res).toMatchObject({ ok: false, status: 401 });
  });

  it('rejects a valid handshake from a non-allowlisted DID', async () => {
    process.env.DEMOS_TRUSTED_PEERS = 'did:ethr:0x' + 'ff'.repeat(20);
    const res = await verifyPeerAuth(req(authHeaders()));
    expect(res).toMatchObject({ ok: false, status: 403 });
  });

  it('accepts an allowlisted DID from a comma-separated mixed-case list', async () => {
    process.env.DEMOS_TRUSTED_PEERS = `did:ethr:0x${'ff'.repeat(20)}, ${DID.toUpperCase()}`;
    const res = await verifyPeerAuth(req(authHeaders()));
    expect(res).toEqual({ ok: true, did: DID, trusted: true });
  });

  it('rejects garbage signatures', async () => {
    const res = await verifyPeerAuth(req(authHeaders({ 'x-demos-node-signature': 'notasig' })));
    expect(res).toMatchObject({ ok: false, status: 401 });
  });
});

describe('verifyPeerAuth — ADR 035 open mode (DEMOS_OPEN_PEER_SYNC=1)', () => {
  beforeEach(() => { process.env.DEMOS_OPEN_PEER_SYNC = '1'; });

  it('admits a validly-signed non-allowlisted DID as untrusted', async () => {
    process.env.DEMOS_TRUSTED_PEERS = 'did:ethr:0x' + 'ff'.repeat(20);
    expect(await verifyPeerAuth(req(authHeaders()))).toEqual({ ok: true, did: DID, trusted: false });
  });

  it('admits a validly-signed DID with no allowlist configured at all', async () => {
    delete process.env.DEMOS_TRUSTED_PEERS;
    expect(await verifyPeerAuth(req(authHeaders()))).toEqual({ ok: true, did: DID, trusted: false });
  });

  it('still marks allowlisted DIDs trusted under open mode', async () => {
    expect(await verifyPeerAuth(req(authHeaders()))).toEqual({ ok: true, did: DID, trusted: true });
  });

  it('still rejects unsigned, stale and forged requests — only the gate opens', async () => {
    delete process.env.DEMOS_TRUSTED_PEERS;
    expect(await verifyPeerAuth(req({}))).toMatchObject({ ok: false, status: 401 });
    const stale = Date.now() - 120_000;
    expect(await verifyPeerAuth(req(authHeaders({
      'x-demos-node-timestamp': String(stale),
      'x-demos-node-signature': sign(DID, stale),
    })))).toMatchObject({ ok: false, status: 401 });
    const ts = Date.now();
    const forged = authHeaders({
      'x-demos-node-did': 'did:ethr:0x' + 'cd'.repeat(20),
      'x-demos-node-signature': sign(DID, ts),
    });
    forged['x-demos-node-timestamp'] = String(ts);
    expect(await verifyPeerAuth(req(forged))).toMatchObject({ ok: false, status: 401 });
  });

  it('values other than "1" do not open the gate', async () => {
    process.env.DEMOS_OPEN_PEER_SYNC = 'true';
    process.env.DEMOS_TRUSTED_PEERS = 'did:ethr:0x' + 'ff'.repeat(20);
    expect(await verifyPeerAuth(req(authHeaders()))).toMatchObject({ ok: false, status: 403 });
  });
});

describe('peerAllowlist', () => {
  it('parses comma-separated DIDs case-insensitively from both env vars', () => {
    process.env.DEMOS_TRUSTED_PEERS = ' did:ethr:0xABC ';
    process.env.DEMOS_PEER_ALLOWLIST = 'did:ethr:0xdef';
    expect(peerAllowlist()).toEqual(['did:ethr:0xabc', 'did:ethr:0xdef']);
  });
});
