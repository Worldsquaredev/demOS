import { canPushDirectly, outboundBatch } from '../node/outbound';
import type { SignedObject } from '../vendor/hybrid/storage/types';

const object = (cid: string, data: Record<string, unknown> = {}, previousCid?: string) => ({
  cid, data: { type: 'node-note', ...data }, timestamp: '2026-01-01T00:00:00.000Z', previousCid,
} as unknown as SignedObject<unknown>);

describe('outbound record planning', () => {
  it('places account chains and version parents before dependent records', () => {
    const genesis = object('genesis', { type: 'sigchain-link', seq: 0, prev: null });
    const link = object('link', { type: 'sigchain-link', seq: 1, prev: 'genesis' });
    const parent = object('parent');
    const child = object('child', {}, 'parent');
    expect(outboundBatch([child, link, parent, genesis]).map(item => item.cid)).toEqual(['genesis', 'link', 'parent', 'child']);
  });

  it('never sends anonymous ballots or reveals directly', () => {
    for (const type of ['anon-ballot', 'anon-reveal']) expect(canPushDirectly(object(type, { type }))).toBe(false);
    expect(outboundBatch([object('ballot', { type: 'anon-ballot' }), object('note')]).map(item => item.cid)).toEqual(['note']);
  });

  it('excludes unknown types and nested credentials', () => {
    expect(canPushDirectly(object('unknown', { type: 'unreviewed' }))).toBe(false);
    expect(canPushDirectly(object('secret', { details: { privateKey: 'synthetic' } }))).toBe(false);
    expect(canPushDirectly(object('email', { details: [{ email: 'synthetic@example.invalid' }] }))).toBe(false);
    expect(canPushDirectly(object('public', { text: 'Public fixture text' }))).toBe(true);
  });

  it('bounds the UTF-8 request without orphaning a version parent', () => {
    const parent = object('parent', { text: 'é'.repeat(500) });
    const child = object('child', {}, 'parent');
    expect(outboundBatch([child, parent], 512)).toEqual([]);
    expect(outboundBatch([child, parent, object('independent')], 512).map(item => item.cid)).toEqual(['independent']);
    const batch = outboundBatch([parent, child], 1400);
    expect(new TextEncoder().encode(JSON.stringify({ objects: batch })).length).toBeLessThanOrEqual(1400);
    expect(batch[0]?.cid).toBe('parent');
  });

  it('keeps scanning past an oversized record and rotates the window', () => {
    const big = object('big', { text: 'x'.repeat(900) });
    const small = object('small');
    const batch = outboundBatch([small, big], 700);
    expect(batch.map(item => item.cid)).toEqual(['small']);
    // With the queue larger than the cap, consecutive rotations must
    // eventually place every record inside the window.
    const queue = Array.from({ length: 40 }, (_, i) => object(`r${i}`, { text: 'x'.repeat(300) }));
    const sent = new Set<string>();
    for (let round = 0; round < 40; round++) {
      for (const item of outboundBatch(queue, 1200, round)) sent.add(item.cid);
    }
    expect(sent.size).toBe(40);
    const parent = object('parent');
    const child = object('child', {}, 'parent');
    const rotated = outboundBatch([child, parent], 4096, 5);
    // A rotated batch still packs a child after its parent in one flush.
    expect(rotated.map(item => item.cid)).toEqual(['parent', 'child']);
    // And never ships a child whose parent didn't make the batch.
    const tight = outboundBatch([child, parent], 900, 3);
    if (!tight.some(item => item.cid === 'parent')) {
      expect(tight.some(item => item.cid === 'child')).toBe(false);
    }
  });

  it("sends this account's own records before re-shared ones (lab: a draw answer waited behind 840 re-shares)", () => {
    const others = Array.from({ length: 200 }, (_, i) => ({ ...object(`other-${i}`), data: { type: 'node-note', id: `o${i}`, authorId: 'did:demos:someone' } }) as any);
    const mine = { ...object('mine'), data: { type: 'node-note', id: 'm', authorId: 'did:demos:me' } } as any;
    const batch = outboundBatch([...others, mine], 4096, 7, 'did:demos:me');
    expect(batch.map((item) => item.cid)).toContain('mine');
    expect(batch[0].cid).toBe('mine');
  });

  it('packs a large queue without re-serializing the batch per candidate', () => {
    const queue = Array.from({ length: 900 }, (_, i) => object(`q${i}`));
    const real = JSON.stringify;
    let chars = 0;
    const spy = jest.spyOn(JSON, 'stringify').mockImplementation(((...a: any[]) => {
      const out = (real as any)(...a); chars += out?.length ?? 0; return out;
    }) as any);
    try {
      const batch = outboundBatch(queue, 48 * 1024, 3);
      expect(batch.length).toBeGreaterThan(10);
      // Each record serialized about once, not the whole batch per record
      // (the old loop serialized ~40 MB here).
      expect(chars).toBeLessThan(2_000_000);
      expect(new TextEncoder().encode(JSON.stringify({ objects: batch })).byteLength).toBeLessThanOrEqual(48 * 1024);
    } finally {
      spy.mockRestore();
    }
  });
});
