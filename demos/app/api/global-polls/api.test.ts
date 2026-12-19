/**
 * ADR 046 (H2): the global-polls API over a real two-account view —
 * answer POST (engine-validated, ring reuse, 409s), read endpoints
 * (results only after answering, pending counted), and the leak rules:
 * no response may contain the poll secret, the tag, or the outbox.
 */
import { mkTestAccount, asAccount, type TestAccount } from '../../test-utils/accounts';
import { runVotingDuty } from '../../lib/voting/duty';
import { runGpollDuty, gpollSigner } from '../../lib/gpolls/duty';
import { addCandidate } from '../../lib/network/discovery';
import { clearRelayKeyCache } from '../../lib/relay/client';
import { relayPubKey } from '../../../lib/core/relay/onion';
import { pubKeyToAddress } from '../../../lib/core/records/sealed';
import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import {
  getGpollSecrets, updateGpollSecrets, noteSuccessfulPull,
  resetGpollSessionForTests,
} from '../../lib/gpolls/secrets';
import { writeRecord } from '../../lib/records/write';
import { serverView } from '../../lib/records/server-view';
import hybridStorage from '../../lib/hybrid-storage';
import { validateRecord } from '../../../lib/core/records/engine';
import { gpollResults } from '../../../lib/core/gpolls';
import { pollTag, pollPublicKey, ringSign } from '../../../lib/core/voting/ring';
import { newBallotKey } from '../../../lib/core/voting/anon';
import type { SignedObject } from '../../../lib/hybrid/storage/types';

jest.mock('../device/_util', () => ({
  requireUnlockedSession: jest.fn(async () => null),
}));

import { GET } from './route';
import { GET as GET_ONE } from './[id]/route';
import { POST } from './[id]/answer/route';

const g = () => (globalThis as any).__demosStorage;

/** Make `acct`'s genesis device poll-ready: authored record (pubkey
 *  recoverable) + one custody pass → poll-key published. */
async function pollReady(acct: TestAccount): Promise<string> {
  asAccount(acct);
  await writeRecord({
    type: 'community', id: `gpapi-${acct.accountId.slice(-6)}`,
    name: 'gpapi', visibility: 'public',
  });
  await runVotingDuty();
  const doc = await getGpollSecrets();
  expect(doc.secret).toBeTruthy();
  return doc.secret!;
}

const post = (id: string, choice: unknown) =>
  POST(new Request(`http://x/api/global-polls/${id}/answer`, {
    method: 'POST', body: JSON.stringify({ choice }),
  }), { params: Promise.resolve({ id }) });

const getOne = (id: string) =>
  GET_ONE(new Request(`http://x/api/global-polls/${id}`),
    { params: Promise.resolve({ id }) });

const outboxEntry = async (pollId: string) =>
  (await getGpollSecrets()).outbox
    ?.map((e) => e.record as SignedObject<any>)
    .find((r) => r?.data?.pollId === pollId);

beforeEach(() => {
  resetGpollSessionForTests();
  g().gpollPullCount = 0;
});

describe('global-polls answer API', () => {
  // This test must run FIRST: the worker's store is shared across the
  // file, so any earlier pollReady() leaves foreign poll-key heads held
  // and the <2-keys path can never be reached.
  it('409 waiting-for-members with fewer than 2 poll-keys', async () => {
    const a = await mkTestAccount('gpapi-e');
    await pollReady(a); // only our own key is held
    const res = await post('gpoll-03', 0);
    expect(res.status).toBe(409);
    expect((await res.json()).state).toBe('waiting-for-members');
  });

  it('signs an answer the engine accepts and queues it for relay', async () => {
    const a = await mkTestAccount('gpapi-a');
    const b = await mkTestAccount('gpapi-b');
    await pollReady(b);
    await pollReady(a); // leaves signer = a
    const res = await post('gpoll-01', 2);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pending).toBe(true);
    const rec = (await outboxEntry('gpoll-01'))!;
    // The ring covers every poll-key held (≥2 — earlier tests' keys too).
    expect(body.ringSize).toBe(rec.data.ring.length);
    expect(body.ringSize).toBeGreaterThanOrEqual(2);
    expect(rec.data.type).toBe('gpoll-answer');
    expect(rec.data.authorId).toBeUndefined();
    expect(rec.data.seq).toBe(1);
    // never stored locally
    expect(await serverView.getByCid(rec.cid).catch(() => undefined)).toBeUndefined();
    expect((await validateRecord(rec, serverView)).ok).toBe(true);
  });

  it('a re-answer reuses the exact ring and counts as one respondent', async () => {
    const a = await mkTestAccount('gpapi-c');
    const b = await mkTestAccount('gpapi-d');
    await pollReady(b);
    await pollReady(a);
    expect((await post('gpoll-02', 0)).status).toBe(200);
    const first = (await outboxEntry('gpoll-02'))!;
    expect(first.data.seq).toBe(1);
    await hybridStorage.put(first); // it came back through sync
    expect((await post('gpoll-02', 1)).status).toBe(200);
    const second = (await outboxEntry('gpoll-02'))!;
    expect(second.cid).not.toBe(first.cid);
    expect(second.data.seq).toBe(2); // signed prev+1 over the held answer
    expect(second.data.ring).toEqual(first.data.ring);
    expect(second.data.tag).toBe(first.data.tag);
    await hybridStorage.put(second);
    const answers = await serverView.heads('gpoll-answer', (d) => d.pollId === 'gpoll-02');
    const tally = gpollResults(answers, 'gpoll-02')!;
    expect(tally.respondents).toBe(1);
    expect(tally.counts![1]).toBe(1); // only the latest answer counts
  });

  it('400 on an invalid choice and 404 on an unknown poll', async () => {
    const a = await mkTestAccount('gpapi-f');
    const b = await mkTestAccount('gpapi-g');
    await pollReady(b);
    await pollReady(a);
    expect((await post('gpoll-04', 99)).status).toBe(400);
    // ranked poll requires a permutation of all option indices
    expect((await post('gpoll-11', [0, 1])).status).toBe(400);
    expect((await post('nope', 0)).status).toBe(404);
  });

  it('seq counts held + outbox answers; a held seq-200 makes the POST 409 change-limit', async () => {
    const a = await mkTestAccount('gpapi-t');
    const b = await mkTestAccount('gpapi-u');
    await pollReady(b);
    const secretA = await pollReady(a);
    // Seed a held seq-200 answer for a's tag — constructed directly,
    // exactly what 200 prior changes would have left.
    const myPub = pollPublicKey(secretA);
    const pubB = (await serverView.head('poll-key', `poll-key|${b.accountId}`))!.data.pubKey;
    const ring = [myPub, pubB].sort();
    const { privateKey, ballotKey } = newBallotKey();
    const sig = ringSign({
      pollId: 'gpoll-20', choice: 0, ring, ballotKey, secretHex: secretA,
    });
    const held200 = await hybridStorage.signAnon({
      type: 'gpoll-answer',
      id: `gpoll-answer|gpoll-20|${sig.tag}|${ballotKey}`,
      pollId: 'gpoll-20', choice: 0, seq: 200, ring, tag: sig.tag,
      ringSig: sig.ringSig, ballotKey,
    }, privateKey, undefined, Date.now());
    await hybridStorage.put(held200);
    const res = await post('gpoll-20', 1);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('change-limit');
    // The read view carries the flag the UI disables on.
    const body = await (await getOne('gpoll-20')).json();
    expect(body.poll.changeLimited).toBe(true);
    expect(body.poll.answered).toBe(true);
    expect(body.poll.myChoice).toBe(0);
  });
});

describe('global-polls read API', () => {
  it('results are absent before answering, counted once pending', async () => {
    const a = await mkTestAccount('gpapi-h');
    const b = await mkTestAccount('gpapi-i');
    await pollReady(b);
    await pollReady(a);
    let res = await getOne('gpoll-04');
    let body = await res.json();
    expect(body.state).toBe('ready');
    expect(body.poll.answered).toBe(false);
    expect(body.poll.results).toBeUndefined();
    // B answers too — held (simulating it came back / arrived via sync)
    asAccount(b);
    expect((await post('gpoll-04', 1)).status).toBe(200);
    const bRec = (await outboxEntry('gpoll-04'))!;
    await hybridStorage.put(bRec);
    // A answers — pending counts in A's view at once.
    asAccount(a);
    expect((await post('gpoll-04', 3)).status).toBe(200);
    res = await getOne('gpoll-04');
    body = await res.json();
    expect(body.poll.answered).toBe(true);
    expect(body.poll.pending).toBe(true);
    expect(body.poll.myChoice).toBe(3);
    expect(body.poll.results.respondents).toBe(2); // B held + A pending
    expect(body.poll.results.counts[3]).toBe(1);
    expect(body.poll.results.counts[1]).toBe(1);
  });

  it('the list endpoint carries the catalogue in order plus my state', async () => {
    const a = await mkTestAccount('gpapi-j');
    const b = await mkTestAccount('gpapi-k');
    await pollReady(b);
    await pollReady(a);
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.state).toBe('ready');
    expect(body.polls).toHaveLength(19);
    expect(body.polls[0].id).toBe('gpoll-01');
    expect(body.polls.map((p: any) => p.section).join('')).toBe('BBBBCCCCCAAAAADDDDD');
    expect(body.polls.every((p: any) => p.answered === false)).toBe(true);
  });

  it('the retired eye color poll is gone: not listed, not readable, not answerable', async () => {
    const a = await mkTestAccount('gpapi-retired-a');
    const b = await mkTestAccount('gpapi-retired-b');
    await pollReady(b);
    await pollReady(a);
    const body = await (await GET()).json();
    expect(body.polls.map((p: any) => p.id)).not.toContain('gpoll-05');
    expect(JSON.stringify(body)).not.toMatch(/eye color/i);
    expect((await getOne('gpoll-05')).status).toBe(404);
    expect((await post('gpoll-05', 1)).status).toBe(404);
    expect(await outboxEntry('gpoll-05')).toBeUndefined();
  });

  it('no API response leaks the secret, the tag, or the outbox', async () => {
    const a = await mkTestAccount('gpapi-l');
    const b = await mkTestAccount('gpapi-m');
    await pollReady(b);
    const secretA = await pollReady(a);
    const tag = pollTag(secretA, 'gpoll-06');
    expect((await post('gpoll-06', 0)).status).toBe(200);
    const bodies = [
      await (await GET()).text(),
      await (await getOne('gpoll-06')).text(),
    ];
    for (const text of bodies) {
      expect(text).not.toContain(secretA);
      expect(text).not.toContain(tag);
      expect(text).not.toContain('outbox');
      expect(text).not.toContain('ringSig'); // not part of the read shape
    }
  });
});

describe('gpoll relay outbox', () => {
  it('strict-wait with no relays, clears once the cid is held', async () => {
    const a = await mkTestAccount('gpapi-n');
    const b = await mkTestAccount('gpapi-o');
    await pollReady(b);
    await pollReady(a);
    expect((await post('gpoll-07', 0)).status).toBe(200);
    const entry = (await getGpollSecrets()).outbox!.find(
      (e) => (e.record as SignedObject<any>).data.pollId === 'gpoll-07')!;
    // No relay candidates exist in tests → strict-wait: never sent.
    await runVotingDuty();
    const doc = await getGpollSecrets();
    const still = doc.outbox!.find(
      (e) => (e.record as SignedObject<any>).data.pollId === 'gpoll-07')!;
    expect(still).toBeTruthy();
    expect(still.lastSentAt).toBeUndefined();
    // Once the cid is held (back through sync) the entry is dropped.
    await hybridStorage.put(entry.record as SignedObject<any>);
    await runVotingDuty();
    const after = await getGpollSecrets();
    expect((after.outbox ?? []).find(
      (e) => (e.record as SignedObject<any>).data.pollId === 'gpoll-07')).toBeUndefined();
  });

  it('a newer answer replaces an unsent one for the same poll', async () => {
    const a = await mkTestAccount('gpapi-p');
    const b = await mkTestAccount('gpapi-q');
    await pollReady(b);
    await pollReady(a);
    expect((await post('gpoll-08', 0)).status).toBe(200);
    expect((await post('gpoll-08', 2)).status).toBe(200);
    const doc = await getGpollSecrets();
    const entries = (doc.outbox ?? []).filter(
      (e) => (e.record as SignedObject<any>).data.pollId === 'gpoll-08');
    expect(entries).toHaveLength(1);
    expect((entries[0].record as SignedObject<any>).data.choice).toBe(2);
  });

  // ADR 046 (UX): retries at 5,10 min then the M4b relayRetryMs
  // ceiling — min(relayRetryMs(), 300s·2^(attempts-1)). The first
  // retry waits past worst-case two-hop delivery (~4 min) so a slow
  // first copy isn't resent.
  it('retries on the 5/10-minute backoff, then the 20-minute ceiling', async () => {
    const a = await mkTestAccount('gpapi-r');
    const b = await mkTestAccount('gpapi-s');
    await pollReady(b);
    await pollReady(a);
    expect((await post('gpoll-09', 1)).status).toBe(200);

    // Two relay hops + fetch serving their keys and onion POSTs — the
    // route exists, so a due entry really sends.
    clearRelayKeyCache();
    const realFetch = global.fetch;
    const hops = [0, 1].map((i) => {
      const priv = bytesToHex(randomBytes(32));
      const pub = relayPubKey(priv);
      return { pub, did: `did:ethr:${pubKeyToAddress(pub)}`, origin: `http://hop${i}:9${i}` };
    });
    for (const h of hops) addCandidate({ origin: h.origin, did: h.did, source: 'bootstrap' });
    global.fetch = (async (url: any) => {
      const u = String(url);
      for (const h of hops) {
        if (u === `${h.origin}/api/relay/key`) {
          return { ok: true, json: async () => ({ did: h.did, publicKey: h.pub }) } as any;
        }
        if (u === `${h.origin}/api/relay/onion`) return { ok: true } as any;
      }
      return { ok: false } as any;
    }) as any;
    try {
      const me = gpollSigner()!;
      const entry = async () => (await getGpollSecrets()).outbox!.find(
        (e) => (e.record as SignedObject<any>).data.pollId === 'gpoll-09')!;
      const seed = (attempts: number, lastSentAt: number) =>
        updateGpollSecrets((cur) => {
          const e = cur.outbox!.find(
            (x) => (x.record as SignedObject<any>).data.pollId === 'gpoll-09')!;
          e.firstSentAt = lastSentAt; e.lastSentAt = lastSentAt;
          e.lastTriedAt = lastSentAt; e.attempts = attempts;
          return cur;
        });

      const T0 = 1_800_000_000_000;
      await seed(1, T0);
      // attempt 1 → 5-minute retry: not due at +299 s, due at +301 s.
      await runGpollDuty(me, T0 + 299_000);
      expect(await entry()).toMatchObject({ attempts: 1, lastSentAt: T0 });
      await runGpollDuty(me, T0 + 301_000);
      expect(await entry()).toMatchObject({ attempts: 2, lastSentAt: T0 + 301_000 });
      // attempt 2 → 10-minute retry.
      await runGpollDuty(me, T0 + 301_000 + 599_000);
      expect(await entry()).toMatchObject({ attempts: 2 });
      await runGpollDuty(me, T0 + 301_000 + 601_000);
      expect(await entry()).toMatchObject({ attempts: 3 });
      // attempt 3+ → min(20 min, 300 s·2^(attempts-1)) = the 20-minute
      // ceiling.
      await seed(5, T0 + 500_000);
      await runGpollDuty(me, T0 + 500_000 + 1_199_999);
      expect(await entry()).toMatchObject({ attempts: 5 });
      await runGpollDuty(me, T0 + 500_000 + 1_200_001);
      expect(await entry()).toMatchObject({ attempts: 6 });
    } finally {
      global.fetch = realFetch;
    }
  });
});
