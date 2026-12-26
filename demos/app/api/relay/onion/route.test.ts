// M4b-4 relay endpoint: peer-auth required, body cap, per-peer rate
// limit, replay rejection, and anon-only delivery.
jest.mock('viem', () => ({
  recoverMessageAddress: async ({ message, signature }: { message: string; signature: string }) => {
    const m = /^0xpeer:([0-9a-f]{64}):(0x[0-9a-fA-F]{40})$/.exec(signature);
    if (!m) throw new Error('invalid signature');
    const expect = require('crypto').createHash('sha256').update(message).digest('hex');
    if (m[1] !== expect) throw new Error('signature does not match message');
    return m[2];
  },
}), { virtual: true });

import { POST } from './route';
import { PEER_AUTH_MESSAGE } from '@/lib/peer-auth';
import { buildOnion, relayPubKey } from '../../../../lib/core/relay/onion';
import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import { pubKeyToAddress } from '../../../../lib/core/records/sealed';

const ADDR = '0x' + 'ab'.repeat(20);
const DID = `did:ethr:${ADDR}`;
const sign = (did: string, ts: number) =>
  `0xpeer:${require('crypto').createHash('sha256').update(PEER_AUTH_MESSAGE(did, ts, 'http://x/api/relay/onion')).digest('hex')}:${ADDR}`;
let lastTimestamp = 0;
const auth = () => {
  const ts = lastTimestamp = Math.max(Date.now(), lastTimestamp + 1);
  return {
    'x-demos-node-did': DID,
    'x-demos-node-timestamp': String(ts),
    'x-demos-node-signature': sign(DID, ts),
  };
};
const post = (body: string, hdrs: Record<string, string> = auth()) =>
  POST(new Request('http://x/api/relay/onion', {
    method: 'POST', headers: { 'content-type': 'application/json', ...hdrs }, body,
  }));

import hybridStorage from '@/lib/hybrid-storage';

beforeAll(async () => {
  process.env.DEMOS_OPEN_PEER_SYNC = '1';
  // Materializes the Jest fallback signer the relay key/peel uses.
  await hybridStorage.peerAuthHeaders('http://x/api/relay/onion');
});
afterAll(() => { delete process.env.DEMOS_OPEN_PEER_SYNC; });

const signer = () => (globalThis as any).__demosStorage.testSigner as
  { privateKey: string; did: string };
const hopFor = (priv: string, origin = 'http://nowhere') => ({
  did: `did:ethr:${pubKeyToAddress(relayPubKey(priv))}`,
  publicKey: relayPubKey(priv), origin,
});
const rec = () => ({
  cid: `c${Math.random().toString(36).slice(2)}`,
  data: { type: 'anon-ballot', id: 'p|v', voteKind: 'poll', voteId: 'p', ballotKey: '0x' + 'aa'.repeat(20), choiceHash: '0x' + 'bb'.repeat(32) },
  publicKey: '0x' + 'ab'.repeat(20), timestamp: 1, vectorClock: {}, signature: '0x' + 'cc'.repeat(64),
} as any);

describe('POST /api/relay/onion', () => {
  it('rejects a request without peer auth', async () => {
    const r = await post('{}', {});
    expect([401, 403]).toContain(r.status);
  });

  it('returns 413 over the body cap', async () => {
    const r = await post('x'.repeat(70 * 1024));
    expect(r.status).toBe(413);
  });

  it('queues a well-formed onion addressed to this node', async () => {
    const s = signer();
    const msg = buildOnion(rec(), [hopFor(s.privateKey)], Date.now());
    const r = await post(JSON.stringify(msg));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.queued).toBe(true);
  });

  it('rejects a replayed ciphertext', async () => {
    const s = signer();
    const msg = buildOnion(rec(), [hopFor(s.privateKey)], Date.now());
    const wire = JSON.stringify(msg);
    expect((await post(wire)).status).toBe(200);
    expect((await post(wire)).status).toBe(409);
  });

  it('rejects an expired layer', async () => {
    const s = signer();
    const msg = buildOnion(rec(), [hopFor(s.privateKey)], Date.now() - 7 * 3600_000);
    const r = await post(JSON.stringify(msg));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe('expired');
  });

  it('enforces the per-peer rate limit', async () => {
    // All requests from the same peer DID count — even malformed bodies.
    let last = 0;
    for (let i = 0; i < 121; i++) {
      last = (await post('{"v":1,"eph":"00","nonce":"00","ct":"00"}')).status;
      // Earlier tests in this file already consumed a few slots for this
      // peer DID, so the 429 can land anywhere in the last window.
      if (last === 429) { expect(i).toBeGreaterThanOrEqual(100); return; }
    }
    throw new Error(`never rate-limited (last=${last})`);
  }, 60_000);
});
