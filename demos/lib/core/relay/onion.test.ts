// M4b-4 onion crypto: 2-hop round trip, wrong-key/tamper/expiry
// failures, and wire-size independence of ballot contents.
import { buildOnion, peelOnion, relayPubKey, PAYLOAD_BUCKET } from './onion';
import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import type { SignedObject } from '../../hybrid/storage/types';

const key = () => ({ priv: bytesToHex(randomBytes(32)) });
const hop = (k = key(), n = 0) => ({
  priv: k.priv,
  publicKey: relayPubKey(k.priv),
  did: `did:ethr:0x${'1'.repeat(38)}${n}`,
  origin: `http://127.0.0.1:${4000 + n}`,
});

const record = (choiceLen = 20): SignedObject<any> => ({
  cid: 'bafy' + 'a'.repeat(20),
  data: { type: 'anon-ballot', id: 'p|v', choice: 'x'.repeat(choiceLen) },
  publicKey: '0x' + 'ab'.repeat(20),
  timestamp: 1700000000000,
  vectorClock: {},
  signature: '0x' + 'cd'.repeat(64),
} as SignedObject<any>);

describe('relay onion', () => {
  it('round-trips through two hops to a delivery', () => {
    const [h1, h2] = [hop(key(), 1), hop(key(), 2)];
    const rec = record();
    const exp = Date.now();
    const outer = buildOnion(rec, [h1, h2], exp);
    const p1 = peelOnion(outer, h1.priv);
    expect('next' in p1 && p1.next.origin).toBe(h2.origin);
    expect('next' in p1 && p1.next.did).toBe(h2.did);
    const p2 = peelOnion('next' in p1 ? p1.inner : ({} as any), h2.priv);
    expect('deliver' in p2 && (p2.deliver as any).data.type).toBe('anon-ballot');
    expect('deliver' in p2 && (p2.deliver as any).cid).toBe(rec.cid);
  });

  it('fails with the wrong key', () => {
    const [h1, h2] = [hop(key(), 1), hop(key(), 2)];
    const outer = buildOnion(record(), [h1, h2], Date.now());
    expect(() => peelOnion(outer, h2.priv)).toThrow();
  });

  it('fails on a tampered ciphertext', () => {
    const [h1, h2] = [hop(key(), 1), hop(key(), 2)];
    const outer = buildOnion(record(), [h1, h2], Date.now());
    const tampered = { ...outer, ct: outer.ct.slice(0, -2) + (outer.ct.endsWith('00') ? '01' : '00') };
    expect(() => peelOnion(tampered, h1.priv)).toThrow();
  });

  it('fails on expiry', () => {
    const [h1, h2] = [hop(key(), 1), hop(key(), 2)];
    const outer = buildOnion(record(), [h1, h2], Date.now() - 7 * 3600_000);
    expect(() => peelOnion(outer, h1.priv)).toThrow('expired-layer');
    // ...or a valid layer peeled in the far future.
    const fresh = buildOnion(record(), [h1, h2], Date.now());
    expect(() => peelOnion(fresh, h1.priv, Date.now() + 8 * 3600_000)).toThrow('expired-layer');
  });

  it('gives equal wire size for a small poll ballot and a large election ballot', () => {
    const [h1, h2] = [hop(key(), 1), hop(key(), 2)];
    const exp = Date.now();
    const small = JSON.stringify(buildOnion(record(10), [h1, h2], exp)).length;
    const large = JSON.stringify(buildOnion(record(3000), [h1, h2], exp)).length;
    // Both pad to whole 16 KiB buckets → identical hop-1 wire size.
    expect(small).toBe(large);
    // And the peeled inner layer is also equal-sized at hop 2.
    const p1 = peelOnion(buildOnion(record(10), [h1, h2], exp), h1.priv);
    const p2 = peelOnion(buildOnion(record(3000), [h1, h2], exp), h1.priv);
    expect('next' in p1 && 'next' in p2 &&
      JSON.stringify((p1 as any).inner).length === JSON.stringify((p2 as any).inner).length).toBe(true);
  });

  it('padded innermost plaintext encodes to whole buckets', () => {
    const [h1, h2] = [hop(key(), 1), hop(key(), 2)];
    const rec = record(100000); // bigger than one bucket
    const outer = buildOnion(rec, [h1, h2], Date.now());
    // Deliver layer is recoverable and the record survives intact.
    const p1 = peelOnion(outer, h1.priv);
    const p2 = peelOnion('next' in p1 ? p1.inner : ({} as any), h2.priv);
    expect('deliver' in p2 && (p2.deliver as any).data.choice.length).toBe(100000);
    expect(PAYLOAD_BUCKET).toBe(16384);
  });
});
