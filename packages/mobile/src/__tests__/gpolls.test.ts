/**
 * ADR 046 (H3) mobile proof: poll-secret custody lifecycle, backup
 * round trip, the answer/read API, and the relay outbox — all on the
 * real node (AsyncStorage store, engine-validated writes, injected
 * per-test signers). Mirrors demos/app/lib/gpolls/gpoll.test.ts +
 * demos/app/api/global-polls/api.test.ts.
 *
 * Each impersonated signer IS a different device: the gpoll secrets
 * doc is namespaced per signer under Jest (same trick as
 * node/secrets.ts), so switching signers switches devices.
 *
 * ORDERING: the shared store accumulates poll-key heads across tests.
 * The "fewer than 2 keys" waiting-state assertions must run BEFORE any
 * custody tick publishes a key — they sit at the top of this file.
 */
import { GPOLL_RESET_AT } from '../vendor/core/gpolls';
import type { SignedObject } from '../vendor/hybrid/storage/types';
import {
  createAccount, addDevice, revokeDevice, generateDeviceKey,
  openBackup, type DeviceKey,
} from '../vendor/core/identity';
import { unwrapContentKey, wrapContentKey, pubKeyToAddress }
  from '../vendor/core/records/sealed';
import { newPollSecret, pollPublicKey, pollTag, ringSign }
  from '../vendor/core/voting/ring';
import * as ringModule from '../vendor/core/voting/ring';
import { newBallotKey } from '../vendor/core/voting/anon';
import { CryptoUtilsViem } from '../vendor/hybrid/crypto';
import { relayPubKey } from '../vendor/core/relay/onion';
import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import { clearRelayKeyCache } from '../node/relay';
import {
  _setUnlockedForTests, loadSigchain, invalidateSigchainCache,
  exportBackup, restoreFromBackup,
} from '../node/account';
import { _storage, ingest, resetPullState, _addCandidateForTests, setPeerUrl, synchronize, getStatus,
  _gpollDeferredForTests, _resetGpollDeferredForTests,
  _pullRetryCountForTests, _drainGpollDeferredForTests,
  _drainPassCountForTests } from '../node/node';
import { AppState } from 'react-native';
import { writeRecord } from '../node/write';
import { nodeView } from '../node/node-view';
import { memberPubKeys } from '../node/envelopes';
import { runGpollDuty, gpollSigner } from '../node/gpoll-duty';
import {
  getGpollSecrets, updateGpollSecrets, noteSuccessfulPull,
  resetGpollSessionForTests,
} from '../node/gpoll-secrets';
import {
  listGlobalPolls, getGlobalPoll, answerGlobalPoll, gpollState,
  ApiError,
} from '../node/api';

/* ------------------------------ mocks ------------------------------ */
jest.mock('@react-native-async-storage/async-storage', () => {
  const m = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => m.get(k) ?? null,
      setItem: async (k: string, v: string) => { m.set(k, v); },
      removeItem: async (k: string) => { m.delete(k); },
      getAllKeys: async () => [...m.keys()],
      multiRemove: async (ks: string[]) => { for (const k of ks) m.delete(k); },
      __map: m,
    },
  };
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => false,
  isEnrolledAsync: async () => false,
}));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const AS: { __map: Map<string, string>; getItem(k: string): Promise<string | null>;
  setItem(k: string, v: string): Promise<void>; removeItem(k: string): Promise<void> } =
  (require('@react-native-async-storage/async-storage') as any).default;

interface Acct { accountId: string; device: DeviceKey }
async function mkAcct(label: string): Promise<Acct> {
  const { accountId, device, genesis } =
    await createAccount({ label, platform: 'android' });
  await _storage.put(genesis as unknown as SignedObject<any>);
  return { accountId, device };
}
/** Point the node signer at a specific DEVICE of acct — the custody
 *  tick and the secrets doc then act as that device. */
const asDevice = (a: Acct, device: DeviceKey) =>
  _setUnlockedForTests({ device, accountId: a.accountId, displayName: a.accountId });

/** An authored record makes the signer's device pubkey recoverable —
 *  that's what memberPubKeys (and therefore the wraps) work from. */
let authoredN = 0;
async function authoredRecord(): Promise<void> {
  await writeRecord({
    type: 'community', id: `gpoll-m-${authoredN++}`,
    name: `gpoll-m-${authoredN}`, visibility: 'public',
  });
}

const keyId = (accountId: string) => `poll-key|${accountId}`;
const head = (accountId: string) =>
  nodeView().head('poll-key', keyId(accountId)).catch(() => undefined);

async function linkDevice(acct: Acct, device: DeviceKey, label: string) {
  const state = await loadSigchain(acct.accountId);
  const link = await addDevice(state, acct.device, {
    address: device.address, label, platform: 'android',
  });
  await _storage.put(link as unknown as SignedObject<any>);
  invalidateSigchainCache(acct.accountId);
}
async function unlinkDevice(acct: Acct, address: string) {
  const state = await loadSigchain(acct.accountId);
  const link = await revokeDevice(state, acct.device, address);
  await _storage.put(link as unknown as SignedObject<any>);
  invalidateSigchainCache(acct.accountId);
}

const canUnwrap = (priv: string, accountId: string, wraps: any[]) =>
  wraps.some((w) => {
    try { return !!unwrapContentKey(priv, accountId, w); }
    catch { return false; }
  });

/** The custody+outbox pass as the current signer (what the voting duty
 *  calls each tick). */
async function duty(): Promise<void> {
  await runGpollDuty(gpollSigner()!, Date.now());
}

const realFetch = global.fetch;
beforeEach(() => { resetGpollSessionForTests(); });
afterEach(() => { jest.restoreAllMocks(); global.fetch = realFetch; });

/* ------------------------------------------------------------------ */
/* Waiting states first — no poll-key may exist yet (see file header). */
describe('gpoll waiting states (before any key lands)', () => {
  it('no secret yet → no-key-yet; secret but <2 keys → waiting-for-members', async () => {
    const a = await mkAcct('gp-m-wait0');
    asDevice(a, a.device);
    expect(await gpollState()).toBe('no-key-yet');
    await expect(answerGlobalPoll('gpoll-01', 0)).rejects.toMatchObject(
      { code: 'rejected', reason: 'no-key-yet' });
    // A secret but no other member's poll-key → waiting.
    await updateGpollSecrets((cur) => ({ ...cur, secret: newPollSecret() }));
    expect(await gpollState()).toBe('waiting-for-members');
    await expect(answerGlobalPoll('gpoll-01', 0)).rejects.toMatchObject(
      { code: 'not-eligible', reason: 'waiting-for-members' });
  });
});

/* ------------------------------------------------------------------ */
describe('gpoll custody lifecycle', () => {
  it('single-device genesis generates the secret and publishes the root poll-key', async () => {
    const a = await mkAcct('gp-m-gen');
    asDevice(a, a.device);
    await authoredRecord();
    await duty();
    const h = await head(a.accountId);
    expect(h).toBeTruthy();
    const doc = await getGpollSecrets();
    expect(doc.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(h!.data.pubKey).toBe(pollPublicKey(doc.secret!));
    expect(h!.data.wraps).toHaveLength(1);
    expect(unwrapContentKey(a.device.privateKey, a.accountId, h!.data.wraps[0]))
      .toBe(doc.secret);
    expect(doc.publishedCid).toBe(h!.cid);
  });

  it('a genesis device with a linked sibling waits for a first pull', async () => {
    const a = await mkAcct('gp-m-gwait');
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2'); // account now has 2 live devices
    asDevice(a, a.device); // we ARE the genesis device
    await authoredRecord();
    await duty();
    expect(await head(a.accountId)).toBeUndefined();
    expect((await getGpollSecrets()).secret).toBeUndefined();
    noteSuccessfulPull();
    await duty();
    const h = await head(a.accountId);
    expect(h).toBeTruthy();
    expect(h!.data.pubKey).toBe(
      pollPublicKey((await getGpollSecrets()).secret!));
  });

  it('a second device gets a wrap and unwraps the secret', async () => {
    const a = await mkAcct('gp-m-two');
    asDevice(a, a.device);
    await authoredRecord();
    await duty(); // root with one wrap
    const secret1 = (await getGpollSecrets()).secret!;
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2');
    asDevice(a, dev2);
    await authoredRecord(); // dev2 pubkey recoverable
    asDevice(a, a.device);
    await duty(); // re-wrap covering both
    const h2 = await head(a.accountId);
    expect(h2!.data.wraps).toHaveLength(2);
    // Dev2 holds no secret → adopts it by unwrapping.
    asDevice(a, dev2);
    expect((await getGpollSecrets()).secret).toBeUndefined();
    await duty();
    const doc2 = await getGpollSecrets();
    expect(doc2.secret).toBe(secret1);
    expect(pollPublicKey(doc2.secret!)).toBe(h2!.data.pubKey);
    expect(canUnwrap(dev2.privateKey, a.accountId, h2!.data.wraps)).toBe(true);
  });

  it('a revoked device loses its wrap on the next publish', async () => {
    const a = await mkAcct('gp-m-rev');
    asDevice(a, a.device);
    await authoredRecord();
    await duty();
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2');
    asDevice(a, dev2);
    await authoredRecord();
    asDevice(a, a.device);
    await duty();
    expect((await head(a.accountId))!.data.wraps).toHaveLength(2);
    await unlinkDevice(a, dev2.address);
    await duty();
    const h3 = await head(a.accountId);
    expect(h3!.data.wraps).toHaveLength(1);
    expect(canUnwrap(dev2.privateKey, a.accountId, h3!.data.wraps)).toBe(false);
    expect(canUnwrap(a.device.privateKey, a.accountId, h3!.data.wraps)).toBe(true);
  });

  it('a non-genesis device waits for a first pull before creating', async () => {
    const a = await mkAcct('gp-m-wait');
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2');
    asDevice(a, dev2);
    await authoredRecord();
    await duty();
    expect(await head(a.accountId)).toBeUndefined();
    expect((await getGpollSecrets()).secret).toBeUndefined();
    noteSuccessfulPull();
    await duty();
    const h = await head(a.accountId);
    expect(h).toBeTruthy();
    const doc = await getGpollSecrets();
    expect(h!.data.pubKey).toBe(pollPublicKey(doc.secret!));
  });

  it('a restored secret republishes the root after the first pull', async () => {
    const a = await mkAcct('gp-m-rest');
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2');
    asDevice(a, dev2);
    await authoredRecord();
    // Secret arrived via backup — no head held yet.
    const secret = newPollSecret();
    await updateGpollSecrets((cur) => ({ ...cur, secret }));
    await duty();
    expect(await head(a.accountId)).toBeUndefined();
    noteSuccessfulPull();
    await duty();
    const h = await head(a.accountId);
    expect(h).toBeTruthy();
    expect(h!.data.pubKey).toBe(pollPublicKey(secret));
  });

  it('race lost: adopts the head secret via our wrap', async () => {
    const a = await mkAcct('gp-m-race');
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2');
    asDevice(a, a.device);
    await authoredRecord();
    await updateGpollSecrets((cur) => ({ ...cur, secret: newPollSecret() }));
    asDevice(a, dev2);
    await authoredRecord();
    await updateGpollSecrets((cur) => ({ ...cur, secret: newPollSecret() }));
    // Dev2 is non-genesis → needs a completed pull inside its session.
    await duty();
    expect(await head(a.accountId)).toBeUndefined();
    noteSuccessfulPull();
    await duty();
    const h = await head(a.accountId);
    const winning = (await getGpollSecrets()).secret!;
    expect(h!.data.pubKey).toBe(pollPublicKey(winning));
    // Dev1 holds the losing secret → unwraps dev2's wrap → adopts.
    asDevice(a, a.device);
    await duty();
    const doc1 = await getGpollSecrets();
    expect(doc1.secret).toBe(winning);
    expect(doc1.conflict).toBeFalsy();
  });

  it('race lost without a usable wrap → key-conflict state', async () => {
    const a = await mkAcct('gp-m-conf');
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2');
    asDevice(a, a.device);
    await authoredRecord();
    const loser = newPollSecret();
    await updateGpollSecrets((cur) => ({ ...cur, secret: loser }));
    asDevice(a, dev2);
    await authoredRecord();
    const winner = newPollSecret();
    // Dev2 publishes a head covering ONLY itself — no wrap for dev1.
    const pubs = await memberPubKeys(nodeView(), a.accountId);
    const dev2pub = pubs.find(
      (p) => pubKeyToAddress(p) === dev2.address.toLowerCase());
    expect(dev2pub).toBeTruthy();
    await writeRecord({
      type: 'poll-key', id: keyId(a.accountId), pubKey: pollPublicKey(winner),
      wraps: [wrapContentKey(a.accountId, dev2pub!, winner)],
    });
    asDevice(a, a.device);
    await duty();
    const doc1 = await getGpollSecrets();
    expect(doc1.conflict).toBe(true);
    expect(doc1.secret).toBe(loser); // keeps its secret — just can't answer
    expect(await gpollState()).toBe('key-conflict');
  });
});

/* ------------------------------------------------------------------ */
describe('gpoll answer API', () => {
  const accs: Acct[] = [];
  beforeAll(async () => {
    // Two accounts, each publishing a poll-key through the real custody
    // path — the answer's ring needs ≥2 member keys.
    for (const l of ['gp-m-ansa', 'gp-m-ansb']) {
      const a = await mkAcct(l);
      accs.push(a);
      asDevice(a, a.device);
      await authoredRecord();
      await duty();
    }
    asDevice(accs[0], accs[0].device);
  }, 120000);

  it('the retired eye color poll is not listed, readable or answerable', async () => {
    const { polls } = await listGlobalPolls();
    expect(polls).toHaveLength(19);
    expect(polls.map((p) => p.id)).not.toContain('gpoll-05');
    expect(JSON.stringify(polls)).not.toMatch(/eye color/i);
    await expect(getGlobalPoll('gpoll-05')).rejects.toMatchObject({ code: 'not-found' });
    await expect(answerGlobalPoll('gpoll-05', 1)).rejects.toMatchObject({ code: 'not-found' });
    expect((await getGpollSecrets()).outbox ?? []).toHaveLength(0);
  });

  it('no results before answering; answering signs + queues without storing', async () => {
    const before = await getGlobalPoll('gpoll-01');
    expect(before.poll.answered).toBe(false);
    expect(before.poll.results).toBeUndefined();
    expect(before.poll.ringSize).toBeGreaterThanOrEqual(2);
    expect(before.state).toBe('ready');

    const r = await answerGlobalPoll('gpoll-01', 0);
    expect(r.pending).toBe(true);
    const doc = await getGpollSecrets();
    expect(doc.outbox).toHaveLength(1);
    const rec = doc.outbox![0].record as SignedObject<any>;
    expect(rec.data.ring).toHaveLength(r.ringSize);
    expect(rec.data.seq).toBe(1);
    // Engine-validated by signAnon, NEVER stored locally.
    expect(await _storage.get(rec.cid)).toBeUndefined();

    // Pending answer counts at once: my choice + 1 respondent.
    const after = await getGlobalPoll('gpoll-01');
    expect(after.poll.answered).toBe(true);
    expect(after.poll.pending).toBe(true);
    expect(after.poll.myChoice).toBe(0);
    expect(after.poll.results!.respondents).toBe(1);
    expect(after.poll.results!.counts![0]).toBe(1);
    expect(after.poll.ringSize).toBe(r.ringSize);
  });

  it('a re-answer reuses the exact ring and still shows 1 respondent', async () => {
    const doc0 = await getGpollSecrets();
    const ring0 = (doc0.outbox![0].record as SignedObject<any>).data.ring;
    await answerGlobalPoll('gpoll-01', 1);
    const doc = await getGpollSecrets();
    expect(doc.outbox).toHaveLength(1); // newer replaced the unsent older one
    const rec = doc.outbox![0].record as SignedObject<any>;
    expect(rec.data.ring).toEqual(ring0);
    expect(rec.data.choice).toBe(1);
    expect(rec.data.seq).toBe(2); // signed prev+1 over the queued answer
    const v = await getGlobalPoll('gpoll-01');
    expect(v.poll.results!.respondents).toBe(1);
    expect(v.poll.myChoice).toBe(1);
    expect(v.poll.results!.counts![1]).toBe(1);
  });

  it('strict-wait: no relay route → nothing is sent', async () => {
    const posted: string[] = [];
    global.fetch = (async (url: any) => {
      if (String(url).includes('/api/relay/onion')) posted.push(String(url));
      return { ok: false } as any;
    }) as any;
    const cid = (await getGpollSecrets()).outbox![0].cid;
    await duty();
    expect(posted).toHaveLength(0);
    expect((await getGpollSecrets()).outbox![0].cid).toBe(cid);
    expect(await _storage.get(cid)).toBeUndefined();
  });

  it('the engine accepts the answer on ingest and the outbox clears once held', async () => {
    const rec = (await getGpollSecrets()).outbox![0].record as SignedObject<any>;
    await ingest(rec); // throws on rejection
    expect(await _storage.get(rec.cid)).toBeTruthy();
    await duty();
    expect(await getGpollSecrets()).toMatchObject({ outbox: [] });
    const v = await getGlobalPoll('gpoll-01');
    expect(v.poll.answered).toBe(true);
    expect(v.poll.pending).toBe(false); // back through sync — no longer pending
    expect(v.poll.results!.respondents).toBe(1);
  });

  it('a ranked answer tallies points and first choices', async () => {
    // gpoll-11: 5 options; ranking [4,3,2,1,0] puts option 4 first.
    await answerGlobalPoll('gpoll-11', [4, 3, 2, 1, 0]);
    const v = await getGlobalPoll('gpoll-11');
    expect(v.poll.myChoice).toEqual([4, 3, 2, 1, 0]);
    const res = v.poll.results!;
    expect(res.respondents).toBe(1);
    expect(res.points).toEqual([1, 2, 3, 4, 5]);
    expect(res.firstChoice).toEqual([0, 0, 0, 0, 1]);
  });

  it('no API output contains the secret or the tag', async () => {
    const doc = await getGpollSecrets();
    const secret = doc.secret!;
    const tag = pollTag(secret, 'gpoll-01');
    const json = JSON.stringify(await listGlobalPolls())
      + JSON.stringify(await getGlobalPoll('gpoll-01'));
    expect(json.includes(secret)).toBe(false);
    expect(json.includes(tag)).toBe(false);
    // …and the raw outbox record never reaches the API either.
    for (const p of (await listGlobalPolls()).polls) {
      expect((p as any).outbox).toBeUndefined();
    }
  });
});

/* ------------------------------------------------------------------ */
describe('gpoll backup round trip', () => {
  it('exportBackup carries pollSecret and restoreFromBackup stores it', async () => {
    const a = await mkAcct('gp-m-bak');
    asDevice(a, a.device);
    const secret = newPollSecret();
    await updateGpollSecrets((cur) => ({ ...cur, secret }));
    const text = await exportBackup('gpoll-m-bak-pass-1');
    const payload = await openBackup(text, 'gpoll-m-bak-pass-1');
    expect(payload.pollSecret).toBe(secret);
    // Restore as a NEW device → the new signer holds the secret.
    await AS.__map.delete('demos.account.v2');
    await restoreFromBackup({
      fileText: text, passphrase: 'gpoll-m-bak-pass-1',
      deviceLabel: 'Phone2', pin: '123456',
    });
    expect((await getGpollSecrets()).secret).toBe(secret);
  }, 120000);
});

/* ------------------------------------------------------------------ */
describe('gpoll seq ordering, prune and change-limit (ADR 046)', () => {
  const accs: Acct[] = [];
  beforeAll(async () => {
    for (const l of ['gp-m-seqa', 'gp-m-seqb']) {
      const a = await mkAcct(l);
      accs.push(a);
      asDevice(a, a.device);
      await authoredRecord();
      await duty();
    }
    asDevice(accs[1], accs[1].device);
    // b's secret signs the "other tag" answers.
    (accs[1] as any).secretB = (await getGpollSecrets()).secret!;
    asDevice(accs[0], accs[0].device);
  }, 120000);

  const mkAns = async (
    secret: string, seq: number, ring: string[],
    pollId = 'gpoll-06', ts = 60_000 + seq,
  ): Promise<SignedObject<any>> => {
    const { privateKey, ballotKey } = newBallotKey();
    const sig = ringSign({ pollId, choice: 0, ring, ballotKey, secretHex: secret });
    const data = {
      type: 'gpoll-answer',
      id: `gpoll-answer|${pollId}|${sig.tag}|${ballotKey}`,
      pollId, choice: 0, seq, ring, tag: sig.tag, ringSig: sig.ringSig, ballotKey,
    };
    // `ts` is an offset after the 0.1.6 global poll restart (ADR 077).
    const toSign = { data, publicKey: ballotKey, timestamp: GPOLL_RESET_AT + ts,
      vectorClock: {}, previousCid: undefined };
    const cid = await CryptoUtilsViem.generateCID(toSign);
    const withCid = { ...toSign, cid };
    const signature = await CryptoUtilsViem.signData(withCid as never, privateKey);
    return { ...withCid, signature } as SignedObject<any>;
  };

  const ringFor = async () => {
    const secret = (await getGpollSecrets()).secret!;
    const pubB = (await head(accs[1].accountId))!.data.pubKey as string;
    return { secret, ring: [pollPublicKey(secret), pubB].sort() };
  };

  it('a stored higher seq prunes the replaced answers of the same (poll, tag)', async () => {
    const { secret, ring } = await ringFor();
    const secretB = (accs[1] as any).secretB as string;
    const s1 = await mkAns(secret, 1, ring);
    const s2 = await mkAns(secret, 2, ring);
    const otherTag = await mkAns(secretB, 1, ring);
    const otherPoll = await mkAns(secret, 1, ring, 'gpoll-07');
    for (const o of [s1, s2, otherTag, otherPoll]) {
      expect(await ingest(o)).toBe('stored');
    }
    const s3 = await mkAns(secret, 3, ring);
    expect(await ingest(s3)).toBe('stored');
    expect(await _storage.get(s1.cid)).toBeUndefined();
    expect(await _storage.get(s2.cid)).toBeUndefined();
    expect(await _storage.get(s3.cid)).toBeTruthy();
    expect(await _storage.get(otherTag.cid)).toBeTruthy();
    expect(await _storage.get(otherPoll.cid)).toBeTruthy();
    // An older-seq replay is rejected (terminal 'rejected' → seen →
    // never retried on pull).
    const s0 = await mkAns(secret, 2, ring);
    expect(await ingest(s0)).toBe('rejected');
    expect(await _storage.get(s0.cid)).toBeUndefined();
  });

  it('a held seq-200 makes answerGlobalPoll throw change-limit and the view expose it', async () => {
    const { secret, ring } = await ringFor();
    const s200 = await mkAns(secret, 200, ring, 'gpoll-08');
    expect(await ingest(s200)).toBe('stored');
    await expect(answerGlobalPoll('gpoll-08', 1)).rejects.toMatchObject(
      { code: 'rejected', reason: 'change-limit' });
    const v = await getGlobalPoll('gpoll-08');
    expect(v.poll.changeLimited).toBe(true);
    expect(v.poll.answered).toBe(true);
    expect(v.poll.myChoice).toBe(0);
  });

  it('8 concurrent same-tag same-seq answers: one stored, seven rejected, one ring verify', async () => {
    const { secret, ring } = await ringFor();
    const answers: SignedObject<any>[] = [];
    for (let i = 0; i < 8; i++) {
      answers.push(await mkAns(secret, 5, ring, 'gpoll-09', 9_000 + i));
    }
    const tag = answers[0].data.tag as string;
    const spy = jest.spyOn(ringModule, 'ringVerify');
    let results: string[];
    try {
      results = await Promise.all(answers.map((o) => ingest(o)));
      expect(spy.mock.calls.filter((c) => c[0].tag === tag)).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
    expect(results.filter((r) => r === 'stored')).toHaveLength(1);
    expect(results.filter((r) => r === 'rejected')).toHaveLength(7);
    const held = (await _storage.query({ type: 'gpoll-answer' } as never))
      .filter((o: SignedObject<any>) =>
        o.data.pollId === 'gpoll-09' && o.data.tag === tag);
    expect(held).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */
describe('gpoll ingest verify budget (ADR 046)', () => {
  it('a pull source over its budget is refused peer-budget; others still pass', async () => {
    const a = await mkAcct('gp-bud');
    asDevice(a, a.device);
    await authoredRecord();
    await duty(); // my poll-key (sole live device → publishes at once)
    // A second member's poll-key so the ring resolves.
    const b = await mkAcct('gp-bud-b');
    asDevice(b, b.device);
    await authoredRecord();
    await duty();
    asDevice(a, a.device);

    const secret = (await getGpollSecrets()).secret!;
    const pubB = (await head(b.accountId))!.data.pubKey as string;
    const ring = [pollPublicKey(secret), pubB].sort();

    // A fully-formed answer whose ENVELOPE verifies but whose ring
    // signature fails the expensive LSAG check — the verdict the budget
    // counts (an envelope-level 'bad-signature' never reaches it).
    const mk = async (tamper: boolean, ts: number): Promise<SignedObject<any>> => {
      const { privateKey, ballotKey } = newBallotKey();
      const sig = ringSign({
        pollId: 'gpoll-05', choice: 0, ring, ballotKey, secretHex: secret,
      });
      const s0 = sig.ringSig.s[0];
      const ringSig = tamper
        ? { ...sig.ringSig, s: [
            (s0.startsWith('0') ? '1' : '0') + s0.slice(1),
            ...sig.ringSig.s.slice(1)] }
        : sig.ringSig;
      const data = {
        type: 'gpoll-answer',
        id: `gpoll-answer|gpoll-05|${sig.tag}|${ballotKey}`,
        pollId: 'gpoll-05', choice: 0, seq: 1, ring, tag: sig.tag, ringSig, ballotKey,
      };
      const toSign = { data, publicKey: ballotKey, timestamp: GPOLL_RESET_AT + ts,
        vectorClock: {}, previousCid: undefined };
      const cid = await CryptoUtilsViem.generateCID(toSign);
      const withCid = { ...toSign, cid };
      const signature = await CryptoUtilsViem.signData(withCid as never, privateKey);
      return { ...withCid, signature } as SignedObject<any>;
    };

    for (let i = 0; i < 21; i++) {
      const r = await ingest(await mk(true, 10_000 + i), { source: 'http://peer-x:9000' });
      expect(r).toBe(i < 20 ? 'rejected' : 'peer-budget');
    }
    // A VALID answer from the same source is refused before validation.
    expect(await ingest(await mk(false, 20_000), { source: 'http://peer-x:9000' }))
      .toBe('peer-budget');
    // The same kind of record from a different source ingests normally.
    const good = await mk(false, 20_001);
    expect(await ingest(good, { source: 'http://peer-y:9000' })).toBe('stored');
    expect(await _storage.get(good.cid)).toBeTruthy();
  });
});

/* ------------------------------------------------------------------ */
describe('gpoll outbox backoff (ADR 046)', () => {
  it('retries on the 5/10-minute backoff, then the 20-minute ceiling', async () => {
    const a = await mkAcct('gp-backoff');
    asDevice(a, a.device);
    await authoredRecord();
    await duty();
    await answerGlobalPoll('gpoll-15', 0); // ≥2 keys are held by now
    const entry = async () => (await getGpollSecrets()).outbox!
      .find((e) => (e.record as SignedObject<any>).data.pollId === 'gpoll-15')!;
    expect(await entry()).toBeTruthy();

    // Two verified relay hops so a due entry really sends.
    clearRelayKeyCache();
    const realFetch = global.fetch;
    const hops = [0, 1].map((i) => {
      const priv = bytesToHex(randomBytes(32));
      const pub = relayPubKey(priv);
      return { pub, did: `did:ethr:${pubKeyToAddress(pub)}`, origin: `http://hop${i}:9${i}` };
    });
    for (const h of hops) _addCandidateForTests(
      { origin: h.origin, did: h.did, source: 'bootstrap', lastSeen: Date.now() });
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
      const seed = (attempts: number, lastSentAt: number) =>
        updateGpollSecrets((cur) => {
          const e = cur.outbox!.find(
            (x) => (x.record as SignedObject<any>).data.pollId === 'gpoll-15')!;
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

/* ------------------------------------------------------------------ */
describe('gpoll answers deferred while backgrounded (owner 2026-12-02)', () => {
  const accs: Acct[] = [];
  const CURSORS = 'demos.node.v2.pullCursors';
  const DEFER_KEY = 'demos.node.v2.gpollDeferred';
  const ORIGIN = 'http://192.0.2.80:3150';

  beforeAll(async () => {
    for (const l of ['gp-def-a', 'gp-def-b']) {
      const a = await mkAcct(l);
      accs.push(a);
      asDevice(a, a.device);
      await authoredRecord();
      await duty();
    }
    asDevice(accs[1], accs[1].device);
    (accs[1] as any).secretB = (await getGpollSecrets()).secret!;
    asDevice(accs[0], accs[0].device);
  }, 120000);

  const mkAns = async (
    secret: string, seq: number, ring: string[], pollId = 'gpoll-18',
  ): Promise<SignedObject<any>> => {
    const { privateKey, ballotKey } = newBallotKey();
    const sig = ringSign({ pollId, choice: 0, ring, ballotKey, secretHex: secret });
    const data = {
      type: 'gpoll-answer',
      id: `gpoll-answer|${pollId}|${sig.tag}|${ballotKey}`,
      pollId, choice: 0, seq, ring, tag: sig.tag, ringSig: sig.ringSig, ballotKey,
    };
    const toSign = { data, publicKey: ballotKey, timestamp: GPOLL_RESET_AT + 60_000 + seq,
      vectorClock: {}, previousCid: undefined };
    const cid = await CryptoUtilsViem.generateCID(toSign as never);
    const withCid = { ...toSign, cid };
    const signature = await CryptoUtilsViem.signData(withCid as never, privateKey);
    return { ...withCid, signature } as SignedObject<any>;
  };

  const ringFor = async () => {
    const secret = (await getGpollSecrets()).secret!;
    const pubB = (await head(accs[1].accountId))!.data.pubKey as string;
    return { secret, ring: [pollPublicKey(secret), pubB].sort() };
  };

  const cursorOf = async (origin: string) => (JSON.parse(
    (await AS.getItem(CURSORS)) ?? '{}'))[origin]?.seq;

  // setPeerUrl fires an unawaited pull — synchronize() can land on a
  // stale in-flight pull, so wait for the observable instead of one call.
  const pullUntilQueued = async (cid: string) => {
    for (let i = 0; i < 30; i++) {
      if ((await _gpollDeferredForTests()).some((e) => e.obj.cid === cid)) return;
      await synchronize();
    }
  };

  /** Fetch mock: the peer serves `objs` while afterSeq < seq, else empty. */
  const serve = (origin: string, objs: any[], seq: number) => {
    global.fetch = jest.fn(async (input: any) => {
      const u = String(input);
      if (u.startsWith(`${origin}/api/storage/sync`)) {
        const afterSeq = Number(u.match(/afterSeq=(\d+)/)?.[1] ?? '0');
        return { ok: true, status: 200, json: async () => afterSeq < seq
          ? { data: objs, nextSeq: seq, headSeq: seq, storeId: 'fx' }
          : { data: [], nextSeq: seq, headSeq: seq, storeId: 'fx' } } as never;
      }
      if (u.startsWith(`${origin}/api/storage/peers`))
        return { ok: true, status: 200, json: async () => [] } as never;
      return { ok: true, status: 200, json: async () => ({}) } as never;
    }) as never;
  };

  beforeEach(async () => {
    jest.useFakeTimers();
    (AppState as any).currentState = 'active';
    await AS.removeItem(DEFER_KEY);
    await AS.removeItem(CURSORS);
    _resetGpollDeferredForTests();
  });
  afterEach(async () => {
    // Clear BEFORE reactivating: setPeerUrl fires a pullOnce whose drain
    // would re-persist whatever is still queued.
    await AS.removeItem(DEFER_KEY);
    await AS.removeItem(CURSORS);
    _resetGpollDeferredForTests();
    (AppState as any).currentState = 'active';
    await setPeerUrl(null);
    jest.useRealTimers();
  });

  it('a backgrounded pull defers the answer without a ring verify; the cursor still advances', async () => {
    (AppState as any).currentState = 'background';
    const { secret, ring } = await ringFor();
    const ans = await mkAns(secret, 7, ring, 'gpoll-18');
    serve(ORIGIN, [{ ...ans, recvSeq: 9 }], 9);
    const ringSpy = jest.spyOn(ringModule, 'ringVerify');
    await setPeerUrl(ORIGIN);
    await pullUntilQueued(ans.cid);
    expect(ringSpy).not.toHaveBeenCalled();              // no ring verify
    expect(await _storage.get(ans.cid)).toBeUndefined(); // not ingested
    const q = await _gpollDeferredForTests();
    expect(q.map((e) => e.obj.cid)).toContain(ans.cid);
    expect(q[0].source).toBe(ORIGIN);
    expect(await cursorOf(ORIGIN)).toBe(9);              // cursor advanced — no re-download
    expect((await getStatus()).gpollCatchingUp).toBe(1);
  }, 30_000);

  it('the queue persists across a reload and the foreground drain stores it', async () => {
    (AppState as any).currentState = 'background';
    const { secret, ring } = await ringFor();
    const ans = await mkAns(secret, 8, ring, 'gpoll-19');
    serve(ORIGIN, [{ ...ans, recvSeq: 3 }], 3);
    await setPeerUrl(ORIGIN);
    await pullUntilQueued(ans.cid);
    // The persisted doc survives a module-level "reload" of the queue.
    expect(JSON.parse((await AS.getItem(DEFER_KEY))!)
      .map((e: any) => e.obj.cid)).toContain(ans.cid);
    _resetGpollDeferredForTests();
    expect((await _gpollDeferredForTests()).map((e) => e.obj.cid))
      .toContain(ans.cid);
    // Foreground → the next pull drains it through the real ingest.
    (AppState as any).currentState = 'active';
    const ringSpy = jest.spyOn(ringModule, 'ringVerify');
    await synchronize();
    expect(ringSpy).toHaveBeenCalled();
    expect(await _storage.get(ans.cid)).toBeTruthy();
    expect(await _gpollDeferredForTests()).toHaveLength(0);
    expect((await getStatus()).gpollCatchingUp).toBe(0);
    const view = await getGlobalPoll('gpoll-19');
    expect(view.poll.results?.respondents).toBe(1);
  }, 30_000);

  it('a deferred entry superseded in the seat is removed with no verify', async () => {
    const { secret, ring } = await ringFor();
    const s1 = await mkAns(secret, 1, ring, 'gpoll-20');
    const s2 = await mkAns(secret, 2, ring, 'gpoll-20');
    expect(await ingest(s2)).toBe('stored');             // seat holds seq 2
    // Queue the older seq-1 copy as if it had been pulled while locked.
    await AS.setItem(DEFER_KEY, JSON.stringify([{ obj: s1, source: 'x' }]));
    _resetGpollDeferredForTests();
    // Candidate pulls in the same tick must not hit the network.
    global.fetch = jest.fn(async () =>
      ({ ok: true, status: 200, json: async () => ({}) })) as never;
    const ringSpy = jest.spyOn(ringModule, 'ringVerify');
    await synchronize();
    expect(ringSpy).not.toHaveBeenCalled();              // skipped pre-verify
    expect(await _storage.get(s1.cid)).toBeUndefined();
    expect(await _gpollDeferredForTests()).toHaveLength(0);
  }, 30_000);

  it('a full queue floors the cursor — the overflowed record is re-served, not lost', async () => {
    (AppState as any).currentState = 'background';
    // Seed the queue at cap.
    const seeds = Array.from({ length: 2000 }, (_, i) => ({
      obj: { cid: `seed-${i}`, data: { type: 'gpoll-answer',
        pollId: 'gpoll-06', tag: `t${Math.floor(i / 10)}`, seq: i } },
      source: 'x',
    }));
    await AS.setItem(DEFER_KEY, JSON.stringify(seeds));
    _resetGpollDeferredForTests();
    const { secret, ring } = await ringFor();
    const ans = await mkAns(secret, 9, ring, 'gpoll-18');
    serve(ORIGIN, [{ ...ans, recvSeq: 11 }], 11);
    await setPeerUrl(ORIGIN);
    for (let i = 0; i < 30 && (await cursorOf(ORIGIN)) === undefined; i++) {
      await synchronize();
    }
    expect(await cursorOf(ORIGIN)).toBe(10);             // floored at recvSeq-1
    const q = await _gpollDeferredForTests();
    expect(q).toHaveLength(2000);                        // cap held, not pushed
    expect(q.map((e) => e.obj.cid)).not.toContain(ans.cid);
    expect(await _storage.get(ans.cid)).toBeUndefined();
    // Next pull retries it from the in-memory stage; the floor holds.
    await synchronize();
    expect(await cursorOf(ORIGIN)).toBe(10);
    // A fresh history (restart, unlock) re-requests from the floor — the
    // record is re-served.
    resetPullState();
    (global.fetch as jest.Mock).mockClear();
    await synchronize();
    expect((global.fetch as jest.Mock).mock.calls.some(([u]) =>
      Number(String(u).match(/sync\?.*afterSeq=(\d+)/)?.[1] ?? Infinity) <= 10)).toBe(true);
  }, 30_000);

  it('the AppState → active transition kicks a drain', async () => {
    (AppState as any).currentState = 'background';
    const { secret, ring } = await ringFor();
    const ans = await mkAns(secret, 10, ring, 'gpoll-18');
    serve(ORIGIN, [{ ...ans, recvSeq: 4 }], 4);
    await setPeerUrl(ORIGIN);
    await pullUntilQueued(ans.cid);                       // deferred + listener armed
    const listeners = (AppState.addEventListener as jest.Mock).mock.calls
      .filter((c) => c[0] === 'change').map((c) => c[1]);
    expect(listeners.length).toBeGreaterThan(0);
    (AppState as any).currentState = 'active';
    for (const l of listeners) l('active');
    for (let i = 0; i < 500 && (await _gpollDeferredForTests()).length; i++) {
      await Promise.resolve();
    }
    expect(await _storage.get(ans.cid)).toBeTruthy();
    expect(await _gpollDeferredForTests()).toHaveLength(0);
  }, 30_000);

  /* ---------------- parked retryable refusals (R9 fix) -------------- */
  it('a retryable refusal is parked, not dropped — the drain stores it once the key lands', async () => {
    // AppState 'active': the pull ingests → 'unauthorized'
    // (missing-ring-key, retryable). The R9 build dropped such answers
    // after 40 pulls; now they park in the deferred queue instead and
    // the cursor advances past them.
    const c = await mkAcct('gp-park-c');
    const secretC = newPollSecret();
    const pubC = pollPublicKey(secretC);         // no poll-key held for it
    const { secret } = await ringFor();
    const ring = [pollPublicKey(secret), pubC].sort();
    const ans = await mkAns(secret, 1, ring, 'gpoll-13');
    serve(ORIGIN, [{ ...ans, recvSeq: 5 }], 5);
    await setPeerUrl(ORIGIN);
    await pullUntilQueued(ans.cid);
    // 45 further pulls — well past the old 40-refusal drop.
    for (let i = 0; i < 45; i++) await synchronize();
    const e = (await _gpollDeferredForTests())
      .find((x) => x.obj.cid === ans.cid);
    expect(e).toBeTruthy();                        // parked, not dropped
    expect(e!.attempts).toBeGreaterThanOrEqual(1); // refused at least once
    expect(_pullRetryCountForTests(ans.cid)).toBe(0); // never in retryOrDrop
    expect(await cursorOf(ORIGIN)).toBe(5);        // cursor advanced past it
    expect(await _storage.get(ans.cid)).toBeUndefined();
    // C's poll-key lands → the parked entry verifies on its next due drain.
    asDevice(c, c.device);
    await authoredRecord();
    await updateGpollSecrets((cur) => ({ ...cur, secret: secretC }));
    await duty();                                  // publishes pubC's key
    expect((await head(c.accountId))!.data.pubKey).toBe(pubC);
    asDevice(accs[0], accs[0].device);
    jest.setSystemTime(Date.now() + 3_700_000);    // past any backoff nextAt
    await synchronize();
    expect(await _storage.get(ans.cid)).toBeTruthy();
    expect((await _gpollDeferredForTests())
      .some((x) => x.obj.cid === ans.cid)).toBe(false);
  }, 60_000);

  it('a parked entry backs off by nextAt and ages out after 7 days', async () => {
    const { secret, ring } = await ringFor();
    const ans = await mkAns(secret, 5, ring, 'gpoll-14');
    const t0 = Date.now();
    await AS.setItem(DEFER_KEY, JSON.stringify([
      { obj: ans, source: 'x', attempts: 3, firstAt: t0, nextAt: t0 + 240_000 },
    ]));
    _resetGpollDeferredForTests();
    global.fetch = jest.fn(async () =>
      ({ ok: true, status: 200, json: async () => ({}) })) as never;
    const ringSpy = jest.spyOn(ringModule, 'ringVerify');
    await synchronize();                            // not due yet
    expect(ringSpy).not.toHaveBeenCalled();
    expect(await _storage.get(ans.cid)).toBeUndefined();
    expect((await _gpollDeferredForTests())
      .some((e2) => e2.obj.cid === ans.cid)).toBe(true);
    jest.setSystemTime(t0 + 240_001);               // past nextAt → due
    await synchronize();
    expect(ringSpy).toHaveBeenCalled();
    expect(await _storage.get(ans.cid)).toBeTruthy();
    // Age drop: an entry untouched for more than 7 days is removed
    // without a verify.
    const aged = await mkAns(secret, 6, ring, 'gpoll-14');
    await AS.setItem(DEFER_KEY, JSON.stringify([
      { obj: aged, source: 'x', attempts: 1,
        firstAt: Date.now() - 8 * 24 * 60 * 60 * 1000 },
    ]));
    _resetGpollDeferredForTests();
    ringSpy.mockClear();
    await synchronize();
    expect(ringSpy).not.toHaveBeenCalled();
    expect(await _gpollDeferredForTests()).toHaveLength(0);
    expect(await _storage.get(aged.cid)).toBeUndefined();
  }, 30_000);

  it('gpollCatchingUp counts only never-attempted entries — parked ones excluded', async () => {
    const { secret, ring } = await ringFor();
    const parked = await mkAns(secret, 1, ring, 'gpoll-16');
    const fresh = await mkAns(secret, 1, ring, 'gpoll-17');
    const now = Date.now();
    await AS.setItem(DEFER_KEY, JSON.stringify([
      { obj: parked, source: 'x', attempts: 1, firstAt: now,
        nextAt: now + 60_000 },
      { obj: fresh, source: 'x', firstAt: now },
    ]));
    _resetGpollDeferredForTests();
    expect((await getStatus()).gpollCatchingUp).toBe(1);
  }, 30_000);

  /* ---------------- concurrent drains (R11 fix) --------------------
   * On the phone the AppState→active kick and the pullOnce drain ran
   * concurrently, shared the cached queue array, and a stale
   * indexOf→splice silently removed entries that were never ingested.
   * Eight answers: four polls x both members' identities — every seat
   * distinct, every answer verifiable. */
  const eightAnswers = async (pollIds: string[]) => {
    const { secret, ring } = await ringFor();
    const secretB = (accs[1] as any).secretB as string;
    const answers: SignedObject<any>[] = [];
    for (const pollId of pollIds) {
      answers.push(await mkAns(secret, 1, ring, pollId));
      answers.push(await mkAns(secretB, 1, ring, pollId));
    }
    return answers;
  };
  const seedQueue = async (answers: SignedObject<any>[]) => {
    (AppState as any).currentState = 'background';   // no premature drain
    await AS.setItem(DEFER_KEY, JSON.stringify(
      answers.map((obj) => ({ obj, source: ORIGIN }))));
    _resetGpollDeferredForTests();
    (AppState as any).currentState = 'active';
  };

  it('overlapping drain kicks cannot silently drop queued answers (R11)', async () => {
    const answers = await eightAnswers(
      ['gpoll-01', 'gpoll-02', 'gpoll-03', 'gpoll-04']);
    // Arm the AppState drain listener via a peer pull (background, so
    // the pull's own drain returns early and leaves the queue alone).
    (AppState as any).currentState = 'background';
    serve(ORIGIN, [], 0);
    await setPeerUrl(ORIGIN);
    await seedQueue(answers);
    const listeners = (AppState.addEventListener as jest.Mock).mock.calls
      .filter((c) => c[0] === 'change').map((c) => c[1]);
    expect(listeners.length).toBeGreaterThan(0);
    // The two production kicks overlap: the listener fires while a
    // pullOnce — whose body drains first — is in flight.
    await Promise.all([
      Promise.resolve().then(() => listeners.forEach((l) => l('active'))),
      synchronize(),
    ]);
    for (let i = 0; i < 10 && (await _gpollDeferredForTests()).length; i++) {
      await synchronize();
    }
    expect(await _gpollDeferredForTests()).toHaveLength(0);
    for (const a of answers) {
      expect(await _storage.get(a.cid)).toBeTruthy();   // every answer stored
    }
  }, 60_000);

  it('a drain triggered mid-run arms exactly one extra pass', async () => {
    const answers = await eightAnswers(
      ['gpoll-05', 'gpoll-06', 'gpoll-07', 'gpoll-08']);
    await seedQueue(answers);                          // 8 queued, all due
    const before = _drainPassCountForTests();
    // The second call lands while the first pass is in flight.
    await Promise.all([
      _drainGpollDeferredForTests(), _drainGpollDeferredForTests()]);
    expect(_drainPassCountForTests() - before).toBe(2);  // one extra, bounded
    expect(await _gpollDeferredForTests()).toHaveLength(0);
    for (const a of answers) {
      expect(await _storage.get(a.cid)).toBeTruthy();
    }
  }, 60_000);
});
