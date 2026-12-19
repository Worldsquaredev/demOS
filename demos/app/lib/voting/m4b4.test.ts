// @jest-environment node
/**
 * M4b-4 — the voter's anonymous records never touch the local store:
 * they are signed, kept in the encrypted-secrets outbox, and travel
 * two relay hops; the node holds its own ballot only when it arrives
 * back through normal sync.
 */
import { getServerSession } from 'next-auth/next';
import { mkTestAccount, asAccount, seedCommunity, type TestAccount } from '../../test-utils/accounts';
import { runVotingDuty } from './duty';
import { getVoteSecrets, updateVoteSecrets } from './secrets';
import { writeRecord } from '../records/write';
import { serverView } from '../records/server-view';
import hybridStorage from '../hybrid-storage';
import { anonTally, votePanel } from '../../../lib/core/voting/anon';
import { addCandidate } from '../network/discovery';
import { clearRelayKeyCache, postOnion } from '../relay/client';
import { flushRelayPool } from '../relay/pool';
import { POST as acceptOnion } from '../../api/relay/onion/route';
import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import { buildOnion, relayPubKey } from '../../../lib/core/relay/onion';
import type { SignedObject } from '../../../lib/hybrid/storage/types';
import { pubKeyToAddress } from '../../../lib/core/records/sealed';
import { pollStorage } from '../hybrid-storage-poll-vote';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

const DAY = 24 * 3600_000;
const accts: TestAccount[] = [];
let communityId = '';
const asUser = (id: string) =>
  jest.mocked(getServerSession).mockResolvedValue({ user: { id } } as any);

beforeAll(async () => {
  process.env.DEMOS_ANON_DELAY_MS = '0';
  process.env.DEMOS_ANON_LOG_DELAY_MS = '0';
  process.env.DEMOS_TOKEN_TIMEOUT_MS = '0';
  for (const l of 'abcdef') accts.push(await mkTestAccount(`m4b4-${l}`));
  communityId = 'm4b4-com';
  await seedCommunity(accts[0], communityId, { visibility: 'private', members: accts.slice(1) });
}, 180000);

const realFetch = global.fetch;
afterEach(() => { jest.restoreAllMocks(); clearRelayKeyCache(); global.fetch = realFetch; });

/** Projection pacing (35aa856) can defer a read by up to 5 s on a slow
 *  machine (CI), so tests wait for state instead of counting duty passes.
 *  `duty` runs a duty pass for every account between reads. */
async function until<T>(
  read: () => Promise<T | null | undefined | false>,
  what: string,
  opts: { duty?: boolean; ms?: number } = {},
): Promise<T> {
  const deadline = Date.now() + (opts.ms ?? 60_000);
  for (;;) {
    const v = await read();
    if (v) return v as T;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 250));
    if (opts.duty) await dutyAll();
  }
}

async function seedAnonPoll(pollId: string, sealed = false) {
  asAccount(accts[0]);
  await writeRecord({
    type: 'poll', id: pollId, title: 'anon q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'PUBLISHED', communityId, anonymous: true,
    ...(sealed ? { finality: 'sealed' } : {}),
    eligibleVoterIds: accts.map((a) => a.accountId),
    startDate: new Date(Date.now() - DAY).toISOString(),
    endDate: new Date(Date.now() + DAY).toISOString(),
  });
  await until(() => pollStorage.get(pollId), 'the poll to be visible');
  return votePanel(serverView, 'poll', pollId);
}

async function dutyAll() {
  for (const a of accts) { asAccount(a); await runVotingDuty(); }
}

const postVote = async (pollId: string, optionId: string) => {
  const { POST } = await import('../../api/polls/[id]/vote/route');
  return POST(new Request('https://x/api/polls/p/vote', {
    method: 'POST', body: JSON.stringify({ optionIds: [optionId] }),
  }) as any, { params: Promise.resolve({ id: pollId }) });
};

/** Two relay hops as discovery candidates + fetch that serves keys and
 *  accepts onion POSTs. Returns the posted hop-1 origins. */
function twoHops(onionStatus = 200) {
  const hops = [0, 1].map((i) => {
    const priv = bytesToHex(randomBytes(32));
    const pub = relayPubKey(priv);
    return { priv, pub, did: `did:ethr:${pubKeyToAddress(pub)}`, origin: `http://hop${i}:9${i}` };
  });
  for (const h of hops) addCandidate({ origin: h.origin, did: h.did, source: 'bootstrap' });
  const posted: string[] = [];
  global.fetch = (async (url: any) => {
    const u = String(url);
    for (const h of hops) {
      if (u === `${h.origin}/api/relay/key`) {
        return { ok: true, json: async () => ({ did: h.did, publicKey: h.pub }) } as any;
      }
      if (u === `${h.origin}/api/relay/onion`) {
        posted.push(u);
        return { ok: onionStatus < 300, status: onionStatus } as any;
      }
    }
    return { ok: false } as any;
  }) as any;
  return { hops, posted };
}

const getState = async (pollId: string) => {
  const { GET } = await import('../../api/polls/[id]/vote/route');
  const r = await GET(new Request('https://x') as any, { params: Promise.resolve({ id: pollId }) });
  return (await r.json()).state as string;
};

/** Drive a voter to the point where a signed ballot sits in the outbox.
 *  No hops configured → the state must be waiting-for-relays. */
async function toOutbox(pollId: string, sealed = false) {
  // Stale outbox entries from earlier tests in this file retry during
  // these ticks; fail their sends instantly instead of letting each hit
  // a real DNS lookup (several seconds per entry per tick).
  global.fetch = (async () => ({ ok: false })) as any;
  await seedAnonPoll(pollId, sealed);
  await dutyAll(); // panel keys
  const voter = accts[1];
  asAccount(voter); asUser(voter.accountId);
  await until(() => pollStorage.get(pollId), "the poll to reach the voter's view");
  const res = await postVote(pollId, 'o1');
  if (res.status !== 202) throw new Error(`postVote ${res.status}`);
  // requests → issues → adopt → sign, however many passes that takes
  return until(async () => {
    asAccount(voter);
    const v = (await getVoteSecrets('poll', pollId))!.voter!;
    return v?.ballotCids?.length ? v : null;
  }, 'the ballot to be signed', { duty: true, ms: 300_000 });
}

describe('sealed finality ballot stamping', () => {
  it('a sealed ballot signed in the poll first hour lands in the window', async () => {
    // floor(now) drops below a startDate inside the current hour — a
    // sealed ballot must clamp UP to the open, never silently invalid.
    const pollId = 'poll-m4b4-sealed-hour';
    asAccount(accts[0]);
    await writeRecord({
      type: 'poll', id: pollId, title: 'sealed q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId, anonymous: true, finality: 'sealed',
      eligibleVoterIds: accts.map((a) => a.accountId),
      startDate: new Date(Date.now() - 30 * 60_000).toISOString(),
      endDate: new Date(Date.now() + DAY).toISOString(),
    });
    await until(() => pollStorage.get(pollId), 'the poll to be visible');
    await dutyAll(); // panel keys
    const voter = accts[1];
    asAccount(voter); asUser(voter.accountId);
    await until(() => pollStorage.get(pollId), "the poll to reach the voter's view");
    const res = await postVote(pollId, 'o1');
    if (res.status !== 202) throw new Error(`postVote ${res.status}`);
    const v = await until(async () => {
      asAccount(voter);
      const cur = (await getVoteSecrets('poll', pollId))!.voter!;
      return cur?.ballotCids?.length ? cur : null;
    }, 'the ballot to be signed', { duty: true });
    expect(v.ballotCids.length).toBeGreaterThan(0);
    const entry = (v.outbox ?? []).find((o) => o.cid === v.ballotCids[0]);
    expect(entry).toBeTruthy();
    expect((entry!.record as any).timestamp)
      .toBeGreaterThanOrEqual(Date.now() - 60 * 60_000);
  });
});

describe('m4b4 relay outbox', () => {
  it('with fewer than two hops: waiting-for-relays — signed, queued, never stored or sent', async () => {
    const pollId = 'poll-m4b4-wait';
    const v = await toOutbox(pollId);
    const cid = v.ballotCids[v.ballotCids.length - 1];
    expect(cid).toBeTruthy();
    // Signed record lives ONLY in the encrypted-secrets outbox.
    const ob = (v.outbox ?? []).find((o) => o.cid === cid);
    expect(ob).toBeTruthy();
    expect((ob!.record as any).data.type).toBe('anon-ballot');
    expect(ob!.attempts).toBe(0);
    expect(ob!.lastSentAt).toBeUndefined();
    // Not stored locally — sync cannot serve what was never stored.
    expect(await serverView.getByCid(cid).catch(() => undefined)).toBeUndefined();
    expect(await getState(pollId)).toBe('waiting-for-relays');
    // Receipt bookkeeping happened at sign time.
    expect(v.pending).toBe(false);
  });

  it('relaying → submitted once the record is held locally again', async () => {
    const pollId = 'poll-m4b4-send';
    const v = await toOutbox(pollId);
    const cid = v.ballotCids[v.ballotCids.length - 1];
    const { posted } = twoHops();
    asAccount(accts[1]);
    await runVotingDuty();
    // Outboxes from earlier tests in this suite may also send on this
    // tick — assert this ballot's entry advanced, not an exact count.
    expect(posted.length).toBeGreaterThanOrEqual(1);
    const v2 = (await getVoteSecrets('poll', pollId))!.voter!;
    const ob = v2.outbox!.find((o) => o.cid === cid)!;
    expect(ob.lastSentAt).toBeGreaterThan(0);
    expect(ob.attempts).toBe(1);
    expect(await serverView.getByCid(cid).catch(() => undefined)).toBeUndefined();
    expect(await getState(pollId)).toBe('relaying');
    // The record returns through normal sync (peer ingest path).
    await hybridStorage.ingest(ob.record as any);
    await runVotingDuty();
    const v3 = (await getVoteSecrets('poll', pollId))!.voter!;
    expect(v3.outbox ?? []).toHaveLength(0);
    expect(await serverView.getByCid(cid)).toBeTruthy();
    expect(await getState(pollId)).toBe('submitted');
  });

  it('counts an accepted ballot when the exit key endpoint briefly returns 503', async () => {
    const pollId = 'poll-m4b4-key-retry';
    global.fetch = jest.fn(async () => new Response(null, { status: 503 }));
    const v = await toOutbox(pollId);
    const ballot = v.outbox![0].record as SignedObject<any>;
    const voter = accts[1];
    const relays = accts.slice(2, 4);
    const hops = relays.map((relay, i) => ({
      did: relay.device.did,
      publicKey: relayPubKey(relay.device.privateKey),
      origin: `http://127.0.0.1:${43220 + i}`,
    }));
    const open = process.env.DEMOS_OPEN_PEER_SYNC;
    process.env.DEMOS_OPEN_PEER_SYNC = '1';
    let exitReady = false;
    let exitPosts = 0;
    global.fetch = (async (url: string, init?: RequestInit) => {
      const exit = hops[1];
      if (url === `${exit.origin}/api/relay/key`) {
        return new Response(exitReady ? JSON.stringify(exit) : null, { status: exitReady ? 200 : 503 });
      }
      const at = hops.findIndex(h => url === `${h.origin}/api/relay/onion`);
      if (at === -1) throw new Error(`unexpected fixture URL: ${url}`);
      if (at === 1) exitPosts++;
      asAccount(relays[at]);
      return acceptOnion(new Request(url, init));
    }) as typeof fetch;
    const send = async (record: SignedObject<any>) => {
      asAccount(voter);
      const headers = await hybridStorage.peerAuthHeaders(`${hops[0].origin}/api/relay/onion`);
      return postOnion(hops[0].origin, buildOnion(record, hops), headers);
    };
    const flush = async (at: number, hop: number) => {
      asAccount(relays[hop]);
      await flushRelayPool(
        url => hybridStorage.peerAuthHeaders(url),
        (record, from) => hybridStorage.ingest(record, { source: from, inbound: true }),
        at,
      );
    };
    try {
      expect(await send(ballot)).toEqual({ ok: true, status: 200 });
      expect(await serverView.getByCid(ballot.cid)).toBeUndefined();
      const afterMix = Date.now() + 120_000;
      await flush(afterMix, 0);
      expect(exitPosts).toBe(0);

      exitReady = true;
      await flush(afterMix + 20_000, 0);
      await flush(afterMix + 20_000, 1);
      expect(exitPosts).toBe(1);
      expect(await serverView.getByCid(ballot.cid)).toBeTruthy();

      asAccount(accts[0]);
      const head = (await serverView.head('poll', pollId))!;
      await writeRecord({ ...head.data, endDate: new Date(Date.now() - DAY).toISOString() },
        { previousCid: head.cid });
      const reveal = await until(async () => {
        asAccount(voter);
        await runVotingDuty();
        return (await getVoteSecrets('poll', pollId))!.voter!.outbox!
          .find(o => (o.record as SignedObject<any>).data.type === 'anon-reveal');
      }, 'the reveal to be queued');
      expect(await send(reveal.record as SignedObject<any>)).toEqual({ ok: true, status: 200 });
      await flush(afterMix + 20_000, 0);
      await flush(afterMix + 20_000, 1);
      asAccount(voter);
      expect(await anonTally(serverView, 'poll', pollId, Date.now())).toMatchObject({
        ballots: 1, unlocked: 1, choices: [{ cid: ballot.cid, selections: ['o1'] }],
      });
    } finally {
      if (open === undefined) delete process.env.DEMOS_OPEN_PEER_SYNC;
      else process.env.DEMOS_OPEN_PEER_SYNC = open;
    }
  });

  it('retry after the timeout uses a fresh send', async () => {
    const pollId = 'poll-m4b4-retry';
    await toOutbox(pollId);
    const { posted } = twoHops();
    asAccount(accts[1]);
    await runVotingDuty();
    const first = posted.length;
    expect(first).toBeGreaterThanOrEqual(1);
    // Inside the retry window: no further send for this entry.
    await runVotingDuty();
    expect(posted.length).toBe(first);
    // Push the send markers past the retry window → resends.
    await updateVoteSecrets('poll', pollId, (cur) => {
      for (const o of cur.voter!.outbox ?? []) {
        o.lastSentAt = Date.now() - 21 * 60_000;
        o.lastTriedAt = Date.now() - 21 * 60_000;
      }
      return cur;
    });
    await runVotingDuty();
    expect(posted.length).toBeGreaterThan(first);
    const v = (await getVoteSecrets('poll', pollId))!.voter!;
    expect(v.outbox![0].attempts).toBe(2);
  });

  it('an outbox entry added mid-tick survives the merge (no drop on stale snapshot)', async () => {
    const pollId = 'poll-m4b4-race';
    const v = await toOutbox(pollId);
    const cid = v.ballotCids[v.ballotCids.length - 1];
    const e2cid = 'concurrent-' + Math.random().toString(36).slice(2);
    // The tick's snapshot sees e1 already held (done). While the tick
    // runs — between its read and its merge — a concurrent writer pushes
    // e2 into the same secrets doc. e2 must survive.
    asAccount(accts[1]);
    await hybridStorage.ingest(v.outbox!.find((o) => o.cid === cid)!.record as any);
    const realGetByCid = serverView.getByCid.bind(serverView);
    let injected = false;
    jest.spyOn(serverView, 'getByCid').mockImplementation(async (c: string) => {
      const r = await realGetByCid(c);
      if (!injected && c === cid) {
        injected = true;
        await updateVoteSecrets('poll', pollId, (cur) => {
          cur.voter!.outbox ??= [];
          cur.voter!.outbox.push({ cid: e2cid, record: { cid: e2cid } as any, attempts: 0 });
          return cur;
        });
      }
      return r;
    });
    try {
      await runVotingDuty();
    } finally {
      (serverView.getByCid as any).mockRestore?.();
    }
    const after = (await getVoteSecrets('poll', pollId))!.voter!;
    const cids = (after.outbox ?? []).map((o) => o.cid);
    expect(cids).toContain(e2cid);   // concurrent entry survived
    expect(cids).not.toContain(cid); // the held entry was removed
  });

  it('a re-vote before delivery replaces the outbox entry with a new root', async () => {
    const pollId = 'poll-m4b4-revote-unsent';
    const v = await toOutbox(pollId);
    const firstCid = v.ballotCids[v.ballotCids.length - 1];
    asUser(accts[1].accountId);
    const res = await postVote(pollId, 'o2');
    expect(res.status).toBe(202);
    asAccount(accts[1]);
    await runVotingDuty();
    const v2 = (await getVoteSecrets('poll', pollId))!.voter!;
    expect(v2.pending).toBe(false);
    // The never-sent ballot is replaced: one root, no previousCid chain.
    expect(v2.ballotCids).toHaveLength(1);
    expect(v2.ballotCids[0]).not.toBe(firstCid);
    const entries = (v2.outbox ?? []).filter(
      (o) => (o.record as any).data?.type === 'anon-ballot');
    expect(entries).toHaveLength(1);
    expect((entries[0].record as any).previousCid).toBeUndefined();
  });

  it('a re-vote after send chains and signs against the outbox parent', async () => {
    const pollId = 'poll-m4b4-revote-sent';
    const v = await toOutbox(pollId);
    const firstCid = v.ballotCids[v.ballotCids.length - 1];
    twoHops();
    asAccount(accts[1]);
    await runVotingDuty(); // first ballot sent once (still unheld)
    const sent = (await getVoteSecrets('poll', pollId))!.voter!;
    expect(sent.outbox!.find((o) => o.cid === firstCid)!.firstSentAt)
      .toBeGreaterThan(0);
    asUser(accts[1].accountId);
    const res = await postVote(pollId, 'o2');
    expect(res.status).toBe(202);
    await runVotingDuty();
    const v2 = (await getVoteSecrets('poll', pollId))!.voter!;
    expect(v2.pending).toBe(false);
    const entries = (v2.outbox ?? []).filter(
      (o) => (o.record as any).data?.type === 'anon-ballot');
    const chained = entries.find((o) => o.cid !== firstCid);
    expect(chained).toBeTruthy();
    expect((chained!.record as any).previousCid).toBe(firstCid);
    expect(v2.ballotCids).toContain(firstCid);
  });

  it('a re-vote after the ballot is held locally chains to the store copy', async () => {
    const pollId = 'poll-m4b4-revote-held';
    const v = await toOutbox(pollId);
    const firstCid = v.ballotCids[v.ballotCids.length - 1];
    await hybridStorage.ingest(
      v.outbox!.find((o) => o.cid === firstCid)!.record as any);
    asUser(accts[1].accountId);
    const res = await postVote(pollId, 'o2');
    expect(res.status).toBe(202);
    asAccount(accts[1]);
    await runVotingDuty();
    const v2 = (await getVoteSecrets('poll', pollId))!.voter!;
    expect(v2.pending).toBe(false);
    const entries = (v2.outbox ?? []).filter(
      (o) => (o.record as any).data?.type === 'anon-ballot');
    const last = entries[entries.length - 1];
    expect(last.cid).not.toBe(firstCid);
    expect((last.record as any).previousCid).toBe(firstCid);
  });

  it('lost voting secrets read key-lost, refuse a fresh vote', async () => {
    const pollId = 'poll-m4b4-keylost';
    await toOutbox(pollId);
    const reqs = await serverView.heads('token-request',
      (d) => d.voteId === pollId && d.voterId === accts[1].accountId);
    expect(reqs.length).toBeGreaterThan(0);
    // Secrets wiped (lost file / fresh install): the published
    // token-requests no longer pair with anything on this device.
    await updateVoteSecrets('poll', pollId, (cur) => {
      delete cur.voter; return cur;
    });
    asAccount(accts[1]); asUser(accts[1].accountId);
    expect(await getState(pollId)).toBe('key-lost');
    const res = await postVote(pollId, 'o2');
    expect(res.status).toBe(409);
    // No fresh secrets were created — a re-requested token would break
    // the double-vote guard (id-exists on the stored requests).
    expect((await getVoteSecrets('poll', pollId))?.voter).toBeUndefined();
  });

  it('a regenerated key that cannot pair is key-lost; the duty stops republishing', async () => {
    const pollId = 'poll-m4b4-keylost2';
    await toOutbox(pollId);
    await updateVoteSecrets('poll', pollId, (cur) => {
      cur.voter = {
        ballotPrivKey: '0x' + '11'.repeat(32), ballotKey: '0x' + '22'.repeat(20),
        requests: [{ panelId: 'zzz', r: 'aa', blinded: 'different', requestedAt: 0 }],
        issued: [], pending: true, choice: { selections: ['o2'] },
        ballotCids: [], keyByCid: {},
      };
      return cur;
    });
    asAccount(accts[1]); asUser(accts[1].accountId);
    expect(await getState(pollId)).toBe('key-lost');
    const before = (await serverView.heads('token-request',
      (d) => d.voteId === pollId && d.voterId === accts[1].accountId)).length;
    await runVotingDuty();
    const after = (await serverView.heads('token-request',
      (d) => d.voteId === pollId && d.voterId === accts[1].accountId)).length;
    expect(after).toBe(before); // nothing republished
    expect((await getVoteSecrets('poll', pollId))!.voter!.keyLost).toBe(true);
  });

  it('a sealed poll keeps relaying until the counted set is final; then not-counted is honest', async () => {
    const pollId = 'poll-m4b4-final';
    const v = await toOutbox(pollId, true); // sealed poll, ballot in the outbox
    const cid = v.ballotCids[v.ballotCids.length - 1];
    // Close the poll by writing a past endDate (finality stays sealed).
    asAccount(accts[0]);
    const head = await serverView.head('poll', pollId);
    await writeRecord(
      { ...head!.data, endDate: new Date(Date.now() - 60_000).toISOString() },
      { previousCid: head!.cid });
    // While the result is still 'sealing' the duty must NOT call it —
    // a relay may already hold the ballot for a shareholder's seal.
    asAccount(accts[1]);
    await runVotingDuty();
    let sec = (await getVoteSecrets('poll', pollId))!.voter!;
    expect(sec.notCounted).toBeUndefined();
    expect((sec.outbox ?? []).some((o) => o.cid === cid)).toBe(true);
    // Every panel shareholder seals the ballots it held — not this one.
    const panel = (await votePanel(serverView, 'poll', pollId))!;
    for (const holderId of panel.shareholders) {
      const holder = accts.find((a) => a.accountId === holderId)!;
      asAccount(holder);
      await writeRecord({
        type: 'tally-seal', id: `poll:${pollId}|seal|${holderId}`,
        voteKind: 'poll', voteId: pollId, ballotCids: [],
      });
    }
    // The counted set is final and the ballot is absent → not-counted.
    sec = await until(async () => {
      asAccount(accts[1]);
      await runVotingDuty();
      const cur = (await getVoteSecrets('poll', pollId))!.voter!;
      return cur.notCounted ? cur : null;
    }, 'the ballot to read not-counted');
    expect(sec.notCounted).toBe(true);
    expect(sec.outbox ?? []).toHaveLength(0);
    expect(sec.pending).toBe(false);
    asUser(accts[1].accountId);
    expect(await getState(pollId)).toBe('not-counted');
  });

  it('a sealed poll whose ballot lands in the counted set is never marked not-counted', async () => {
    const pollId = 'poll-m4b4-final-in';
    const v = await toOutbox(pollId, true);
    const cid = v.ballotCids[v.ballotCids.length - 1];
    // The ballot's coarse stamp can be up to an hour behind now — close
    // the poll just past it so the record stays inside the window.
    const ob = (await getVoteSecrets('poll', pollId))!.voter!.outbox!
      .find((o) => o.cid === cid)!;
    const ballotTs = (ob.record as any).timestamp as number;
    asAccount(accts[0]);
    const head = await serverView.head('poll', pollId);
    await writeRecord(
      { ...head!.data, endDate: new Date(Math.min(Date.now() - 1, ballotTs + 1)).toISOString() },
      { previousCid: head!.cid });
    // The ballot DID come back through sync (held locally) and every
    // shareholder seals it: the final set contains it.
    await hybridStorage.ingest(ob.record as any);
    const panel = (await votePanel(serverView, 'poll', pollId))!;
    for (const holderId of panel.shareholders) {
      const holder = accts.find((a) => a.accountId === holderId)!;
      asAccount(holder);
      await writeRecord({
        type: 'tally-seal', id: `poll:${pollId}|seal|${holderId}`,
        voteKind: 'poll', voteId: pollId, ballotCids: [cid],
      });
    }
    asAccount(accts[1]);
    await runVotingDuty();
    const sec = (await getVoteSecrets('poll', pollId))!.voter!;
    expect(sec.notCounted).toBeUndefined();
    expect(sec.pending).toBe(false);
    asUser(accts[1].accountId);
    expect(await getState(pollId)).not.toBe('not-counted');
  }, 300000);

  // Last in a cumulative suite: every earlier poll's secrets docs are
  // re-ticked by each dutyAll here, so this test needs headroom.
  it('the reveal also travels the outbox, and only after the ballot is held', async () => {
    const pollId = 'poll-m4b4-reveal';
    const v = await toOutbox(pollId);
    const ballotCid = v.ballotCids[v.ballotCids.length - 1];
    // While the ballot is only in the outbox there is nothing to reveal:
    // revealTick finds no locally held target.
    asAccount(accts[1]);
    await runVotingDuty();
    let sec = (await getVoteSecrets('poll', pollId))!.voter!;
    expect(sec.revealedCid).toBeUndefined();
    // The ballot returns while the poll is open (the realistic order —
    // after close the engine would reject it as outside-window).
    const ob = sec.outbox!.find((o) => o.cid === ballotCid)!;
    await hybridStorage.ingest(ob.record as any);
    await runVotingDuty(); // drains the ballot outbox entry
    // Now close the poll: the reveal is signed and queued, not stored.
    asAccount(accts[0]);
    const head = await serverView.head('poll', pollId);
    await writeRecord(
      { ...head!.data, endDate: new Date(Date.now() - DAY).toISOString() },
      { previousCid: head!.cid });
    sec = await until(async () => {
      asAccount(accts[1]);
      await runVotingDuty();
      const cur = (await getVoteSecrets('poll', pollId))!.voter!;
      return cur.revealedCid ? cur : null;
    }, 'the reveal to be signed');
    expect(sec.revealedCid).toBe(ballotCid);
    const revealEntry = (sec.outbox ?? []).find(
      (o) => (o.record as any).data?.type === 'anon-reveal');
    expect(revealEntry).toBeTruthy();
    // The reveal is not in the local store either.
    expect(await serverView.getByCid(revealEntry!.cid).catch(() => undefined)).toBeUndefined();
  }, 300000);

  it('a refused send waits the retry interval — the sender cannot self-DoS the relay limit', async () => {
    const pollId = 'poll-m4b4-refused';
    await toOutbox(pollId);
    const { posted } = twoHops(429);
    asAccount(accts[1]);
    await runVotingDuty();
    const sent = posted.length;
    expect(sent).toBeGreaterThanOrEqual(1);
    // The refusal counts as an attempt: the next tick does not re-POST,
    // so the sender's own rate-limit bucket can drain.
    await runVotingDuty();
    expect(posted.length).toBe(sent);
    const v = (await getVoteSecrets('poll', pollId))!.voter!;
    const ob = v.outbox!.find(
      (o) => o.cid === v.ballotCids[v.ballotCids.length - 1])!;
    expect(ob.attempts).toBe(1);
    expect(ob.lastSentAt).toBeUndefined();
    expect(await getState(pollId)).toBe('waiting-for-relays');
    // Once the window has passed it tries again.
    await updateVoteSecrets('poll', pollId, (cur) => {
      for (const o of cur.voter!.outbox ?? []) o.lastTriedAt = Date.now() - 21 * 60_000;
      return cur;
    });
    await runVotingDuty();
    expect(posted.length).toBeGreaterThan(sent);
    // Suite is cumulative — retire the entry so later ticks stay cheap.
    await updateVoteSecrets('poll', pollId, (cur) => {
      if (cur.voter) cur.voter.outbox = [];
      return cur;
    });
  }, 300000); // last in a cumulative suite — needs headroom

  it('a ballot the engine can never accept leaves the outbox and reads not-counted', async () => {
    // The effective end moved BEFORE the ballot's coarse stamp (e.g. a
    // decision-close, or a clock-skewed stamp): 'outside-window' is
    // non-retryable on every node, so relaying it forever only burns
    // send slots.
    const pollId = 'poll-m4b4-dead';
    const v = await toOutbox(pollId); // poll open, ballot in the outbox
    const cid = v.ballotCids[v.ballotCids.length - 1];
    const stamp = (v.outbox!.find((o) => o.cid === cid)!.record as any)
      .timestamp as number;
    asAccount(accts[0]);
    const head = await serverView.head('poll', pollId);
    await writeRecord(
      { ...head!.data, endDate: new Date(stamp - 1).toISOString() },
      { previousCid: head!.cid });
    asAccount(accts[1]);
    // The voter's duty re-validates against what its view shows; on a slow
    // machine pacing can defer the moved end for a few seconds.
    const movedEnd = new Date(stamp - 1).toISOString();
    for (const until = Date.now() + 10_000; Date.now() < until;) {
      if ((await serverView.head('poll', pollId))?.data?.endDate === movedEnd) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    // Re-validation runs at most once per relay window; age the stamp so
    // this tick re-checks against the moved end.
    await updateVoteSecrets('poll', pollId, (cur) => {
      for (const o of cur.voter!.outbox ?? []) o.lastCheckedAt = Date.now() - 21 * 60_000;
      return cur;
    });
    await runVotingDuty(); // validates before send → drops the dead record
    const v2 = (await getVoteSecrets('poll', pollId))!.voter!;
    expect((v2.outbox ?? []).some((o) => v2.ballotCids.includes(o.cid)))
      .toBe(false);
    expect(v2.notCounted).toBe(true);
    asUser(accts[1].accountId);
    expect(await getState(pollId)).toBe('not-counted');
  }, 300000);

  it('a retryable rejection stays queued; a forged entry leaves without a route', async () => {
    const pollId = 'poll-m4b4-retry-stays';
    const v = await toOutbox(pollId);
    const firstCid = v.ballotCids[v.ballotCids.length - 1];
    twoHops();
    asAccount(accts[1]);
    await runVotingDuty(); // first ballot sent once (still unheld)
    asUser(accts[1].accountId);
    const res = await postVote(pollId, 'o2');
    expect(res.status).toBe(202);
    asAccount(accts[1]);
    await runVotingDuty(); // signs the chained re-vote into the outbox
    // The chained version's parent never landed → 'missing-parent' is
    // retryable: with NO eligible route it must still sit in the outbox.
    global.fetch = (async () => ({ ok: false })) as any;
    // A forged entry (bad signature, malformed data) is dead on arrival.
    const deadCid = 'forged-' + Math.random().toString(36).slice(2);
    await updateVoteSecrets('poll', pollId, (cur) => {
      cur.voter!.outbox ??= [];
      cur.voter!.outbox.push({
        cid: deadCid,
        record: { cid: deadCid, data: { type: 'anon-ballot', id: 'x' } } as any,
        attempts: 0,
      });
      return cur;
    });
    const before = (await getVoteSecrets('poll', pollId))!.voter!;
    const liveCids = before.ballotCids;
    await runVotingDuty();
    const after = (await getVoteSecrets('poll', pollId))!.voter!;
    const kept = (after.outbox ?? []).map((o) => o.cid);
    for (const c of liveCids) expect(kept).toContain(c); // retryable stays
    expect(kept).not.toContain(deadCid);                 // dead leaves
    expect(after.notCounted).toBeUndefined();
    // Retire so later ticks stay cheap.
    await updateVoteSecrets('poll', pollId, (cur) => {
      if (cur.voter) cur.voter.outbox = [];
      return cur;
    });
    void firstCid;
  }, 300000);
});
