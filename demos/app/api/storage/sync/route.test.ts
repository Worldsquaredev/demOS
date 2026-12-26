// Sync endpoint authorization + projection. Uses the real route handlers
// and real HybridStorage (InMemoryAdapter under jest); viem recovery is
// mocked so a "signature" embeds its signer address.
jest.mock('viem', () => ({
  recoverMessageAddress: async ({ message, signature }: { message: string; signature: string }) => {
    const m = /^0xpeer:([0-9a-f]{64}):(0x[0-9a-fA-F]{40})$/.exec(signature);
    if (!m) throw new Error('invalid signature');
    const expect = require('crypto').createHash('sha256').update(message).digest('hex');
    if (m[1] !== expect) throw new Error('signature does not match message');
    return m[2];
  },
}), { virtual: true });

import { GET, POST } from './route';
import hybridStorage from '@/lib/hybrid-storage';
import { PEER_AUTH_MESSAGE } from '@/lib/peer-auth';
import { CryptoUtilsViem } from '../../../../lib/hybrid/crypto';
import { GPOLL_RESET_AT } from '../../../../lib/core/gpolls';

const ADDR = '0x' + 'ab'.repeat(20);
const DID = `did:ethr:${ADDR}`;

const sign = (did: string, ts: number, targetUrl: string) =>
  `0xpeer:${require('crypto').createHash('sha256').update(PEER_AUTH_MESSAGE(did, ts, targetUrl)).digest('hex')}:${ADDR}`;

let lastTimestamp = 0;
const headers = (overrides: Record<string, string> = {}, targetUrl = 'https://n.test/api/storage/sync') => {
  const ts = lastTimestamp = Math.max(Date.now(), lastTimestamp + 1);
  return {
    'x-demos-node-did': DID,
    'x-demos-node-timestamp': String(ts),
    'x-demos-node-signature': sign(DID, ts, targetUrl),
    ...overrides,
  };
};

const req = (url: string, hdrs: Record<string, string> = headers({}, url), method = 'GET', body?: any) =>
  new Request(url, {
    method,
    headers: { 'content-type': 'application/json', ...hdrs },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

/** An object that passes verifyData under the mocked recoverer: the
 *  signature must be `0xpeer:<sha256 of the signed preimage>:<signer>`,
 *  and the cid must be the real multiformats CID of the envelope. */
const mkSigned = async (data: Record<string, unknown>, vectorClock: Record<string, number> = {}, timestamp = 5) => {
  const toSign = { data, publicKey: ADDR, timestamp, vectorClock, previousCid: undefined };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const preimage = { ...toSign, cid };
  const signature = '0xpeer:' + require('crypto').createHash('sha256')
    .update(JSON.stringify(preimage)).digest('hex') + ':' + ADDR;
  return { ...preimage, signature };
};

const put = async (data: Record<string, unknown>, timestamp = Date.now()) => {
  await hybridStorage.put({
    cid: `cid-${Math.random().toString(36).slice(2)}`,
    data,
    timestamp,
    signature: '',
    publicKey: 'test',
    vectorClock: {},
  } as any);
};

beforeEach(async () => {
  process.env.DEMOS_TRUSTED_PEERS = DID;
  await hybridStorage.clear();
});

afterEach(() => {
  delete process.env.DEMOS_TRUSTED_PEERS;
  delete process.env.DEMOS_PEER_ALLOWLIST;
  delete process.env.DEMOS_OPEN_PEER_SYNC;
});

describe('GET /api/storage/sync authorization', () => {
  it('403s a self-signed unknown peer when no allowlist is configured', async () => {
    delete process.env.DEMOS_TRUSTED_PEERS;
    const res = await GET(req('https://n.test/api/storage/sync'));
    expect(res.status).toBe(403);
  });

  it('403s a valid handshake from a DID that is not allowlisted', async () => {
    process.env.DEMOS_TRUSTED_PEERS = 'did:ethr:0x' + 'ff'.repeat(20);
    const res = await GET(req('https://n.test/api/storage/sync'));
    expect(res.status).toBe(403);
  });

  it('401s an allowlisted peer presenting a stale timestamp', async () => {
    const stale = Date.now() - 10 * 60_000;
    const res = await GET(req('https://n.test/api/storage/sync', {
      'x-demos-node-timestamp': String(stale),
      'x-demos-node-signature': sign(DID, stale, 'https://n.test/api/storage/sync'),
    }));
    expect(res.status).toBe(401);
  });

  it('serves an allowlisted peer with a fresh valid signature', async () => {
    await put({ type: 'poll', id: 'p1', title: 'T' });
    const res = await GET(req('https://n.test/api/storage/sync'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.count).toBe(1);
  });
});

describe('GET /api/storage/sync projection', () => {
  it('never returns profile objects or credential-bearing fields', async () => {
    await put({ type: 'profile', id: 'u1', name: 'A', metadata: { passwordHash: '$2a$HASH', email: 'a@x' } });
    await put({ type: 'passwordResetToken', id: 't1', token: 'tok', email: 'a@x' });
    await put({ type: 'custom', id: 'c1', nested: { deep: { privateKey: '0xdead' } } });
    await put({ type: 'poll', id: 'p1', title: 'Public' });

    for (const url of [
      'https://n.test/api/storage/sync',
      'https://n.test/api/storage/sync?type=profile',
    ]) {
      const body = await (await GET(req(url))).json();
      const raw = JSON.stringify(body.data);
      expect(raw).not.toContain('passwordHash');
      expect(raw).not.toContain('privateKey');
      expect(raw).not.toContain('passwordResetToken');
      expect(body.data.every((o: any) => o.data.type !== 'profile')).toBe(true);
    }
  });

  it('enforces the limit across the merged adapter result', async () => {
    await put({ type: 'auditSync', id: 'a' }, 1);
    await put({ type: 'auditSync', id: 'b' }, 2);
    await put({ type: 'auditSync', id: 'c' }, 3);
    const body = await (await GET(req('https://n.test/api/storage/sync?type=auditSync&limit=2'))).json();
    expect(body.count).toBe(2);
  });
});

describe('GET /api/storage/sync — ADR 035 open mode', () => {
  beforeEach(() => {
    process.env.DEMOS_OPEN_PEER_SYNC = '1';
    // Requesting peer is NOT in the allowlist.
    process.env.DEMOS_TRUSTED_PEERS = 'did:ethr:0x' + 'ff'.repeat(20);
  });

  it('serves public records to a validly-signed non-allowlisted peer', async () => {
    await put({ type: 'poll', id: 'openpub1', title: 'Public' });
    const res = await GET(req('https://n.test/api/storage/sync'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.some((o: any) => o.data.id === 'openpub1')).toBe(true);
  });

  it('never serves private-community content records — while the M3c metadata spine stays open (D39)', async () => {
    await put({ type: 'community', id: 'priv-open1', name: 'Secret', visibility: 'private' });
    await put({ type: 'community', id: 'pub-open1', name: 'Open', visibility: 'public' });
    await put({ type: 'proposal', id: 'prop-priv1', communityId: 'priv-open1', title: 'P' });
    await put({ type: 'poll', id: 'poll-priv1', communityId: 'priv-open1', title: 'Q' });
    await put({ type: 'ballot', id: 'bal-priv1', pollId: 'poll-priv1', choice: 0 });
    await put({ type: 'comment', id: 'cmt-priv1', targetType: 'proposal', targetId: 'prop-priv1', body: 'hi' });
    await put({ type: 'community-log-entry', id: 'priv-open1|7', communityId: 'priv-open1', seq: 7 });
    await put({ type: 'community-key', id: 'priv-open1|0', communityId: 'priv-open1', seq: 0, epoch: 1, wraps: [] });
    await put({ type: 'private-envelope', id: 'priv-open1|0', communityId: 'priv-open1', seq: 0, epoch: 1, nonce: 'n', ciphertext: 'ct' });
    await put({ type: 'proposal', id: 'prop-pub1', communityId: 'pub-open1', title: 'Pub' });
    await put({ type: 'note', id: 'plain1', text: 'no community' });

    const body = await (await GET(req('https://n.test/api/storage/sync'))).json();
    const raw = JSON.stringify(body.data);
    expect(raw).not.toContain('prop-priv1');
    expect(raw).not.toContain('poll-priv1');
    expect(raw).not.toContain('bal-priv1');
    expect(raw).not.toContain('cmt-priv1');
    const ids = body.data.map((o: any) => o.data.id);
    // D39 disclosed metadata: group existence (community), membership,
    // wrapped keys, envelopes (ciphertext) and the log chain stay open.
    expect(ids).toEqual(expect.arrayContaining([
      'pub-open1', 'prop-pub1', 'plain1', 'priv-open1', 'priv-open1|7', 'priv-open1|0',
    ]));
    expect(body.data.some((o: any) => o.data.type === 'private-envelope')).toBe(true);
    expect(body.data.some((o: any) => o.data.type === 'community-key')).toBe(true);
  });

  it('still serves private-community records to an allowlisted peer', async () => {
    process.env.DEMOS_TRUSTED_PEERS = DID;
    await put({ type: 'community', id: 'priv-ok1', visibility: 'private' });
    await put({ type: 'proposal', id: 'prop-ok1', communityId: 'priv-ok1', title: 'P' });
    const body = await (await GET(req('https://n.test/api/storage/sync'))).json();
    const ids = body.data.map((o: any) => o.data.id);
    expect(ids).toEqual(expect.arrayContaining(['priv-ok1', 'prop-ok1']));
  });

  it('open mode POST still lets the engine reject a forged/invalid record', async () => {
    const res = await POST(req('https://n.test/api/storage/sync', headers(), 'POST', {
      objects: [
        // Unsigned → verifyData fails → rejected before ingest.
        { cid: 'forge1', data: { type: 'proposal', id: 'f', communityId: 'pub', title: 'x' }, timestamp: 1, signature: '0xbad', publicKey: '0x' + 'ee'.repeat(20) },
      ],
    }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.rejected).toEqual(['forge1']);
    expect(body.stored).toBe(0);
  });
});

describe('POST /api/storage/sync authorization', () => {
  it('403s a self-signed unknown peer even with well-formed objects', async () => {
    delete process.env.DEMOS_TRUSTED_PEERS;
    const res = await POST(req('https://n.test/api/storage/sync', headers(), 'POST', { objects: [{ cid: 'x', data: { type: 'poll' } }] }));
    expect(res.status).toBe(403);
  });

  it('returns per-cid rejectedReasons for stale, bad-signature and malformed objects', async () => {
    // A newer version of the same record already held — the posted
    // sibling's vector clock is dominated, so ingest returns 'stale'.
    await hybridStorage.put({
      cid: 'note-v2', timestamp: 10, signature: '', publicKey: 'k', vectorClock: { k: 2 },
      data: { type: 'lab-note', id: 'note-1', authorId: `did:ethr:${ADDR.toLowerCase()}` },
    } as any);
    const stale = await mkSigned(
      { type: 'lab-note', id: 'note-1', authorId: `did:ethr:${ADDR.toLowerCase()}`, text: 'older' },
      { k: 1 });
    const res = await POST(req('https://n.test/api/storage/sync', headers(), 'POST', {
      objects: [
        stale,
        { cid: 'forge2', data: { type: 'lab-note', id: 'n2' }, timestamp: 1, signature: '0xbad', publicKey: '0x' + 'ee'.repeat(20) },
        { data: { type: 'lab-note', id: 'n3' } },
        { cid: 'nosync', data: { type: 'passwordResetToken', id: 'x' } },
      ],
    }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.rejected).toEqual([stale.cid, 'forge2', 'malformed', 'nosync']);
    expect(body.rejectedReasons).toEqual({
      [stale.cid]: 'stale',
      forge2: 'bad-signature',
      nosync: 'malformed',
    });
  });

  it('rejects credential-bearing objects from allowlisted peers', async () => {
    const res = await POST(req('https://n.test/api/storage/sync', headers(), 'POST', {
      objects: [
        { cid: 'c1', data: { type: 'profile', id: 'u', metadata: { passwordHash: 'x' } }, timestamp: 1, signature: '', publicKey: 'k' },
        { cid: 'c2', data: { type: 'note', id: 'n', privateKey: '0x1' }, timestamp: 1, signature: '', publicKey: 'k' },
      ],
    }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.rejected).toEqual(['c1', 'c2']);
  });
});

describe('GET /api/storage/sync paging', () => {
  it('pages by receive sequence so records beyond the first page still sync', async () => {
    for (let i = 0; i < 5; i++) await put({ type: 'pagingProbe', id: `p${i}`, authorId: 'x' });
    const first = await (await GET(req('http://localhost/api/storage/sync?type=pagingProbe&limit=2'))).json();
    expect(first.data.map((o: any) => o.data.id)).toEqual(['p0', 'p1']);
    expect(first.nextSeq).toBeGreaterThan(0);
    const next = await (await GET(req(`http://localhost/api/storage/sync?type=pagingProbe&limit=2&afterSeq=${first.nextSeq}`))).json();
    expect(next.data.map((o: any) => o.data.id)).toEqual(['p2', 'p3']);
    const last = await (await GET(req(`http://localhost/api/storage/sync?type=pagingProbe&limit=2&afterSeq=${next.nextSeq}`))).json();
    expect(last.data.map((o: any) => o.data.id)).toEqual(['p4']);
    // A stored record is never served twice to the same cursor.
    const again = await (await GET(req(`http://localhost/api/storage/sync?type=pagingProbe&limit=2&afterSeq=${last.nextSeq}`))).json();
    expect(again.data).toEqual([]);
    expect(again.nextSeq).toBe(last.nextSeq);
  });

  it('delivers a record stored late even when its timestamp predates the cursor', async () => {
    for (let i = 0; i < 2; i++) await put({ type: 'lateProbe', id: `early${i}` });
    const first = await (await GET(req('http://localhost/api/storage/sync?limit=10'))).json();
    // The peer's cursor has passed; now store a record whose timestamp
    // is OLDER than anything already served (relayed/coarse-timestamped).
    await put({ type: 'lateProbe', id: 'late-arrival' }, 1);
    const second = await (await GET(req(`http://localhost/api/storage/sync?limit=10&afterSeq=${first.nextSeq}`))).json();
    expect(second.data.map((o: any) => o.data.id)).toEqual(['late-arrival']);
  });

  it('a filtered record still advances the cursor', async () => {
    await put({ type: 'poll', id: 'pub1' });
    await put({ type: 'passwordResetToken', id: 'never-served', token: 't', email: 'a@x' });
    await put({ type: 'poll', id: 'pub2' });
    const body = await (await GET(req('http://localhost/api/storage/sync?limit=10'))).json();
    expect(body.data.map((o: any) => o.data.id)).toEqual(['pub1', 'pub2']);
    // headSeq counts the filtered record — nothing is re-served.
    const next = await (await GET(req(`http://localhost/api/storage/sync?limit=10&afterSeq=${body.headSeq}`))).json();
    expect(next.data).toEqual([]);
  });
});

describe('POST /api/storage/sync — gpoll-answer verify budget (ADR 046)', () => {
  // Answers are stamped after the 0.1.6 global poll restart (ADR 077).
  const T0 = GPOLL_RESET_AT;
  // A second authenticated peer DID: the mock recoverer returns the
  // address embedded after the second colon, so sign2 forges DID2's
  // handshake the same way `sign` forges DID's.
  const ADDR2 = '0x' + 'cd'.repeat(20);
  const DID2 = `did:ethr:${ADDR2}`;
  const sign2 = (did: string, ts: number, targetUrl: string) =>
    `0xpeer:${require('crypto').createHash('sha256').update(PEER_AUTH_MESSAGE(did, ts, targetUrl)).digest('hex')}:${ADDR2}`;
  const headers2 = (targetUrl = 'https://n.test/api/storage/sync') => {
    const ts = Date.now();
    return {
      'x-demos-node-did': DID2,
      'x-demos-node-timestamp': String(ts),
      'x-demos-node-signature': sign2(DID2, ts, targetUrl),
    };
  };

  it('21 bad-ring-sig answers exhaust the budget; the same peer\'s valid answer is refused, another peer\'s is stored', async () => {
    const { newPollSecret, pollPublicKey, ringSign } =
      await import('../../../../lib/core/voting/ring');
    process.env.DEMOS_TRUSTED_PEERS = `${DID},${DID2}`;
    // Two held poll-key heads — every ring member must resolve.
    const secA = newPollSecret(); const secB = newPollSecret();
    const pubA = pollPublicKey(secA); const pubB = pollPublicKey(secB);
    await put({ type: 'poll-key', id: 'poll-key|a', pubKey: pubA });
    await put({ type: 'poll-key', id: 'poll-key|b', pubKey: pubB });
    const ring = [pubA, pubB].sort();
    // publicKey === data.ballotKey (anonShape): both are ADDR — the mock
    // recoverer returns ADDR for every envelope signature.
    const sig = ringSign({
      pollId: 'gpoll-01', choice: 0, ring, ballotKey: ADDR, secretHex: secA,
    });
    const base = {
      type: 'gpoll-answer',
      id: `gpoll-answer|gpoll-01|${sig.tag}|${ADDR}`,
      pollId: 'gpoll-01', choice: 0, seq: 1, ring, tag: sig.tag, ringSig: sig.ringSig,
      ballotKey: ADDR,
    };
    // 21 records that reach the expensive check and fail it: tampered
    // s[0], valid envelope (fresh cid+signature per timestamp).
    const bad: any[] = [];
    for (let i = 0; i < 21; i++) {
      const data = JSON.parse(JSON.stringify(base));
      const s0 = data.ringSig.s[0] as string;
      data.ringSig.s[0] = (s0.startsWith('0') ? '1' : '0') + s0.slice(1);
      bad.push(await mkSigned(data, {}, T0 + 10_000 + i));
    }
    const res = await POST(req('https://n.test/api/storage/sync', headers(), 'POST',
      { objects: bad }));
    const body = await res.json();
    expect(body.stored).toBe(0);
    for (let i = 0; i < 20; i++) {
      expect(body.rejectedReasons[bad[i].cid]).toBe('unauthorized');
    }
    // The 21st is refused BEFORE validation — over the 20-failure budget.
    expect(body.rejectedReasons[bad[20].cid]).toBe('peer-budget');
    // A VALID answer from the same peer is refused the same way.
    const valid = await mkSigned(base, {}, T0 + 20_000);
    const res2 = await POST(req('https://n.test/api/storage/sync', headers(), 'POST',
      { objects: [valid] }));
    expect((await res2.json()).rejectedReasons[valid.cid]).toBe('peer-budget');
    expect(await hybridStorage.get(valid.cid).catch(() => undefined)).toBeUndefined();
    // The same record from a different peer ingests normally.
    const res3 = await POST(req('https://n.test/api/storage/sync', headers2(), 'POST',
      { objects: [valid] }));
    const body3 = await res3.json();
    expect(body3.stored).toBe(1);
  });

  // Must run BEFORE the rotation test below: that one exhausts the
  // shared 'inbound:*' budget for the rest of this worker.
  it('a pushed lower-seq replay is reported superseded — terminal and unbudgeted', async () => {
    const { newPollSecret, pollPublicKey, ringSign } =
      await import('../../../../lib/core/voting/ring');
    // Push as DID2: the first test already spent DID's per-peer budget.
    process.env.DEMOS_TRUSTED_PEERS = `${DID},${DID2}`;
    const secA = newPollSecret(); const secB = newPollSecret();
    const pubA = pollPublicKey(secA); const pubB = pollPublicKey(secB);
    await put({ type: 'poll-key', id: 'poll-key|a', pubKey: pubA });
    await put({ type: 'poll-key', id: 'poll-key|b', pubKey: pubB });
    const ring = [pubA, pubB].sort();
    // Valid answers: fresh ballot keys (→ distinct ids/cids) sharing
    // secA's tag; the mock recoverer echoes the ballot address back.
    const mkAns = async (ballot: string, seq: number, ts: number) => {
      const sig = ringSign({
        pollId: 'gpoll-01', choice: 0, ring, ballotKey: ballot, secretHex: secA,
      });
      const data = {
        type: 'gpoll-answer',
        id: `gpoll-answer|gpoll-01|${sig.tag}|${ballot}`,
        pollId: 'gpoll-01', choice: 0, seq, ring, tag: sig.tag,
        ringSig: sig.ringSig, ballotKey: ballot,
      };
      const toSign = { data, publicKey: ballot, timestamp: T0 + ts, vectorClock: {}, previousCid: undefined };
      const cid = await CryptoUtilsViem.generateCID(toSign);
      const preimage = { ...toSign, cid };
      const signature = '0xpeer:' + require('crypto').createHash('sha256')
        .update(JSON.stringify(preimage)).digest('hex') + ':' + ballot;
      return { ...preimage, signature };
    };
    const s5 = await mkAns('0x' + 'aa'.repeat(20), 5, 50_000);
    const s3 = await mkAns('0x' + 'bb'.repeat(20), 3, 51_000);
    const s5dup = await mkAns('0x' + 'cc'.repeat(20), 5, 52_000);
    const res1 = await POST(req('https://n.test/api/storage/sync', headers2(), 'POST',
      { objects: [s5] }));
    expect((await res1.json()).stored).toBe(1);
    // Older seq → 'superseded' in the reply, and the record is not held.
    const res2 = await POST(req('https://n.test/api/storage/sync', headers2(), 'POST',
      { objects: [s3] }));
    const body2 = await res2.json();
    expect(body2.stored).toBe(0);
    expect(body2.rejectedReasons[s3.cid]).toBe('superseded');
    expect(await hybridStorage.get(s3.cid).catch(() => undefined)).toBeUndefined();
    // An equal-seq replay (different ballot key, same tag) is the same.
    const res3 = await POST(req('https://n.test/api/storage/sync', headers2(), 'POST',
      { objects: [s5dup] }));
    expect((await res3.json()).rejectedReasons[s5dup.cid]).toBe('superseded');
    // Superseded verdicts don't consume the verify budget — the same
    // peer can still push a genuinely new answer.
    const s6 = await mkAns('0x' + 'dd'.repeat(20), 6, 53_000);
    const res4 = await POST(req('https://n.test/api/storage/sync', headers2(), 'POST',
      { objects: [s6] }));
    expect((await res4.json()).stored).toBe(1);
    // Storing seq 6 pruned the held seq-5 record (same poll + tag).
    expect(await hybridStorage.get(s5.cid).catch(() => undefined)).toBeUndefined();
  });

  it('DID rotation trips the shared inbound cap; a pull from a configured origin still stores', async () => {
    const { newPollSecret, pollPublicKey, ringSign } =
      await import('../../../../lib/core/voting/ring');
    // Open mode: any validly-signed DID pushes — rotation is free, so the
    // per-peer budget alone could never catch a flooder.
    process.env.DEMOS_OPEN_PEER_SYNC = '1';
    const secA = newPollSecret(); const secB = newPollSecret();
    const pubA = pollPublicKey(secA); const pubB = pollPublicKey(secB);
    await put({ type: 'poll-key', id: 'poll-key|a', pubKey: pubA });
    await put({ type: 'poll-key', id: 'poll-key|b', pubKey: pubB });
    const ring = [pubA, pubB].sort();
    const URL = 'https://n.test/api/storage/sync';

    // One tampered template, fresh ballot keys → distinct ids/cids.
    // publicKey === data.ballotKey (anonShape) and the mock recoverer
    // returns the address the signature embeds — same trick as mkSigned.
    const mkAns = async (ballot: string, tamper: boolean, ts: number) => {
      const sig = ringSign({
        pollId: 'gpoll-01', choice: 0, ring, ballotKey: ballot, secretHex: secA,
      });
      const s0 = sig.ringSig.s[0];
      const ringSig = tamper
        ? { ...sig.ringSig, s: [
            (s0.startsWith('0') ? '1' : '0') + s0.slice(1),
            ...sig.ringSig.s.slice(1)] }
        : sig.ringSig;
      const data = {
        type: 'gpoll-answer',
        id: `gpoll-answer|gpoll-01|${sig.tag}|${ballot}`,
        pollId: 'gpoll-01', choice: 0, seq: 1, ring, tag: sig.tag, ringSig, ballotKey: ballot,
      };
      const toSign = { data, publicKey: ballot, timestamp: T0 + ts, vectorClock: {}, previousCid: undefined };
      const cid = await CryptoUtilsViem.generateCID(toSign);
      const preimage = { ...toSign, cid };
      const signature = '0xpeer:' + require('crypto').createHash('sha256')
        .update(JSON.stringify(preimage)).digest('hex') + ':' + ballot;
      return { ...preimage, signature };
    };
    // Peer-auth headers for an arbitrary fresh DID — the signature embeds
    // the DID's own address, which the mock recoverer echoes back.
    const peerHeaders = (addr: string) => {
      const did = `did:ethr:${addr}`;
      const ts = Date.now();
      return {
        'x-demos-node-did': did,
        'x-demos-node-timestamp': String(ts),
        'x-demos-node-signature': '0xpeer:' + require('crypto').createHash('sha256')
          .update(PEER_AUTH_MESSAGE(did, ts, URL)).digest('hex') + ':' + addr,
      };
    };

    // 501 bad-ring-sig answers from 501 DISTINCT peer DIDs — every
    // per-peer budget stays clean, only the shared inbound cap can bite.
    const counts: Record<string, number> = {};
    for (let i = 0; i < 501; i++) {
      const addr = '0x' + (0x100000 + i).toString(16).padStart(40, '0');
      const bad = await mkAns('0x' + (0x900000 + i).toString(16).padStart(40, '0'), true, 30_000 + i);
      const res = await POST(req(URL, peerHeaders(addr), 'POST', { objects: [bad] }));
      const reason = (await res.json()).rejectedReasons[bad.cid];
      counts[reason] = (counts[reason] ?? 0) + 1;
    }
    // The boundary sits wherever the prior test left the inbound count —
    // every refusal is either a real rejection or the cap itself.
    expect((counts['unauthorized'] ?? 0) + (counts['peer-budget'] ?? 0)).toBe(501);
    expect(counts['peer-budget']).toBeGreaterThan(0);

    // A valid answer from a FRESH DID is refused by the inbound cap.
    const fresh = '0x' + '77'.repeat(20);
    const valid = await mkAns('0x' + '88'.repeat(20), false, 40_000);
    const res = await POST(req(URL, peerHeaders(fresh), 'POST', { objects: [valid] }));
    expect((await res.json()).rejectedReasons[valid.cid]).toBe('peer-budget');

    // The same record arriving on a PULL (we chose the origin) ignores
    // the inbound cap entirely — the per-source budget is what it sees.
    expect(await hybridStorage.ingest(valid as any,
      { source: 'http://pull-origin:9000' })).toBe('stored');
    expect(await hybridStorage.get(valid.cid).catch(() => undefined)).toBeTruthy();
  });
});

describe('storage sync input limits', () => {
  const url = 'https://n.test/api/storage/sync';
  const push = (body: unknown) => POST(req(url, headers({}, url), 'POST', body));

  it('rejects a push with more than 200 objects', async () => {
    expect((await push({ objects: Array(201).fill({}) })).status).toBe(413);
  });

  it('rejects an oversized push body', async () => {
    expect((await push({ objects: [{ pad: 'x'.repeat(16 * 1024 * 1024) }] })).status).toBe(413);
  });

  it('rejects bodies that carry no object list', async () => {
    for (const body of [null, 7, { objects: 'abc' }]) {
      expect((await push(body)).status).toBe(400);
    }
    const bad = new Request(url, { method: 'POST', headers: headers({}, url), body: '{' });
    expect((await POST(bad)).status).toBe(400);
  });

  it('falls back to a sane page size for a malformed limit', async () => {
    await put({ type: 'poll', id: 'limit-a', title: 'a' });
    await put({ type: 'poll', id: 'limit-b', title: 'b' });
    const count = async (limit: string) => {
      const page = `${url}?limit=${limit}`;
      return (await (await GET(req(page, headers({}, page)))).json()).data.length;
    };
    const all = await count('1000');
    expect(all).toBeGreaterThan(1);
    expect(await count('nonsense')).toBe(all);
    expect(await count('-5')).toBe(1);
  });
});
