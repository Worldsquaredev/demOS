/**
 * ADR 046 (H2): poll-secret custody lifecycle + relay outbox on the
 * desktop node. Real accounts/sigchains via test-utils; each test
 * signer is a different device (the gpoll-secrets doc is namespaced
 * per signer under Jest, as in production per DEMOS_DATA_DIR).
 */
import { mkTestAccount, type TestAccount } from '../../test-utils/accounts';
import { runVotingDuty } from '../voting/duty';
import {
  getGpollSecrets, updateGpollSecrets, noteSuccessfulPull,
  resetGpollSessionForTests,
} from './secrets';
import { writeRecord } from '../records/write';
import { serverView } from '../records/server-view';
import hybridStorage from '../hybrid-storage';
import {
  addDevice, revokeDevice, generateDeviceKey, type DeviceKey,
} from '../../../lib/core/identity';
import { loadSigchain, invalidateSigchainCache } from '../device/keystore';
import { unwrapContentKey } from '../../../lib/core/records/sealed';
import { newPollSecret, pollPublicKey, ringSign } from '../../../lib/core/voting/ring';
import * as ringModule from '../../../lib/core/voting/ring';
import { newBallotKey } from '../../../lib/core/voting/anon';
import { CryptoUtilsViem } from '../../../lib/hybrid/crypto';
import { gpollResults, GPOLL_RESET_AT } from '../../../lib/core/gpolls';
import { createVerifyBudget } from '../../../lib/core/records/verify-budget';
import {
  pendingSize, pendingDrain, pendingAdd, pendingGpollDrop, pendingGpollSeats,
  _resetPendingForTests,
} from '../records/pending-queue';
import type { SignedObject } from '../../../lib/hybrid/storage/types';

const g = () => (globalThis as any).__demosStorage;

/** Point the process-wide test signer at a specific DEVICE of acct —
 *  custody + secrets then act as that device. */
function asDevice(acct: TestAccount, device: DeviceKey): void {
  g().testSigner = {
    accountId: acct.accountId,
    privateKey: device.privateKey,
    publicKey: device.address,
    did: `did:ethr:${device.address.toLowerCase()}`,
  };
}

/** An authored record makes the signer's device pubkey recoverable —
 *  that's what memberPubKeys (and therefore the wraps) work from. */
async function authoredRecord(tag: string): Promise<void> {
  await writeRecord({
    type: 'community', id: `gpoll-test-${tag}`,
    name: `gpoll-test-${tag}`, visibility: 'public',
  });
}

const keyId = (accountId: string) => `poll-key|${accountId}`;
const head = (accountId: string) => serverView.head('poll-key', keyId(accountId));

async function linkDevice(acct: TestAccount, device: DeviceKey, label: string) {
  const state = await loadSigchain(acct.accountId);
  const link = await addDevice(state, acct.device, {
    address: device.address, label, platform: 'other',
  });
  await hybridStorage.put(link);
  invalidateSigchainCache(acct.accountId);
}

async function unlinkDevice(acct: TestAccount, address: string) {
  const state = await loadSigchain(acct.accountId);
  const link = await revokeDevice(state, acct.device, address);
  await hybridStorage.put(link);
  invalidateSigchainCache(acct.accountId);
}

const canUnwrap = (priv: string, accountId: string, wraps: any[]) =>
  wraps.some((w) => {
    try { return !!unwrapContentKey(priv, accountId, w); } catch { return false; }
  });

beforeEach(() => {
  resetGpollSessionForTests();
  g().gpollPullCount = 0;
});

describe('gpoll custody lifecycle', () => {
  it('genesis device generates the secret and publishes the root poll-key', async () => {
    const a = await mkTestAccount('gp-gen');
    asDevice(a, a.device);
    await authoredRecord('gen');
    await runVotingDuty();
    const h = await head(a.accountId);
    expect(h).toBeTruthy();
    const doc = await getGpollSecrets();
    expect(doc.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(h!.data.pubKey).toBe(pollPublicKey(doc.secret!));
    // wraps cover exactly the live recoverable devices (just ours here)
    expect(h!.data.wraps).toHaveLength(1);
    expect(unwrapContentKey(a.device.privateKey, a.accountId, h!.data.wraps[0]))
      .toBe(doc.secret);
    expect(doc.publishedCid).toBe(h!.cid);
  });

  it('a genesis device with a linked sibling waits for a first pull', async () => {
    const a = await mkTestAccount('gp-gwait');
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2'); // account now has 2 live devices
    asDevice(a, a.device); // we ARE the genesis device
    await authoredRecord('gwait');
    await runVotingDuty();
    // A sibling may already have published after its own pull → we wait.
    expect(await head(a.accountId)).toBeUndefined();
    expect((await getGpollSecrets()).secret).toBeUndefined();
    noteSuccessfulPull();
    await runVotingDuty();
    const h = await head(a.accountId);
    expect(h).toBeTruthy();
    expect(h!.data.pubKey).toBe(
      pollPublicKey((await getGpollSecrets()).secret!));
  });

  it('a second device gets a wrap and unwraps the secret', async () => {
    const a = await mkTestAccount('gp-two');
    asDevice(a, a.device);
    await authoredRecord('two1');
    await runVotingDuty(); // root with one wrap
    const secret1 = (await getGpollSecrets()).secret!;
    // Link a second device + make its pubkey recoverable.
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2');
    asDevice(a, dev2);
    await authoredRecord('two2');
    // Dev1 re-wraps to cover both.
    asDevice(a, a.device);
    await runVotingDuty();
    const h2 = await head(a.accountId);
    expect(h2!.data.wraps).toHaveLength(2);
    // Dev2 has no local secret yet → adopts it by unwrapping.
    asDevice(a, dev2);
    expect((await getGpollSecrets()).secret).toBeUndefined();
    await runVotingDuty();
    const doc2 = await getGpollSecrets();
    expect(doc2.secret).toBe(secret1);
    expect(pollPublicKey(doc2.secret!)).toBe(h2!.data.pubKey);
    expect(canUnwrap(dev2.privateKey, a.accountId, h2!.data.wraps)).toBe(true);
  });

  it('a revoked device loses its wrap on the next publish', async () => {
    const a = await mkTestAccount('gp-rev');
    asDevice(a, a.device);
    await authoredRecord('rev1');
    await runVotingDuty();
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2');
    asDevice(a, dev2);
    await authoredRecord('rev2');
    asDevice(a, a.device);
    await runVotingDuty();
    expect((await head(a.accountId))!.data.wraps).toHaveLength(2);
    // Revoke dev2 → next version drops its wrap.
    await unlinkDevice(a, dev2.address);
    await runVotingDuty();
    const h3 = await head(a.accountId);
    expect(h3!.data.wraps).toHaveLength(1);
    expect(canUnwrap(dev2.privateKey, a.accountId, h3!.data.wraps)).toBe(false);
    expect(canUnwrap(a.device.privateKey, a.accountId, h3!.data.wraps)).toBe(true);
  });

  it('a non-genesis device waits for a first pull before creating', async () => {
    const a = await mkTestAccount('gp-wait');
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2');
    asDevice(a, dev2);
    await authoredRecord('wait');
    await runVotingDuty();
    expect(await head(a.accountId)).toBeUndefined();
    expect((await getGpollSecrets()).secret).toBeUndefined();
    // One successful pull since unlock → creation allowed.
    noteSuccessfulPull();
    await runVotingDuty();
    const h = await head(a.accountId);
    expect(h).toBeTruthy();
    const doc = await getGpollSecrets();
    expect(doc.secret).toBeTruthy();
    expect(h!.data.pubKey).toBe(pollPublicKey(doc.secret!));
  });

  it('a restored secret republishes the root after the first pull', async () => {
    const a = await mkTestAccount('gp-rest');
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2');
    asDevice(a, dev2);
    await authoredRecord('rest');
    // Secret arrived via backup — no head held yet.
    const secret = newPollSecret();
    await updateGpollSecrets((cur) => ({ ...cur, secret }));
    await runVotingDuty();
    expect(await head(a.accountId)).toBeUndefined();
    noteSuccessfulPull();
    await runVotingDuty();
    const h = await head(a.accountId);
    expect(h).toBeTruthy();
    expect(h!.data.pubKey).toBe(pollPublicKey(secret));
  });

  it('race lost: adopts the head secret via our wrap', async () => {
    const a = await mkTestAccount('gp-race');
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2');
    // Both devices hold DIFFERENT locally-generated secrets.
    asDevice(a, a.device);
    await authoredRecord('race1');
    await updateGpollSecrets((cur) => ({ ...cur, secret: newPollSecret() }));
    asDevice(a, dev2);
    await authoredRecord('race2');
    // Dev2's key won the head (wraps for both devices). Dev2 is
    // non-genesis → needs a completed pull inside its session before it
    // may publish (first tick baselines, second tick publishes).
    await updateGpollSecrets((cur) => ({ ...cur, secret: newPollSecret() }));
    await runVotingDuty();
    expect(await head(a.accountId)).toBeUndefined(); // still waiting
    noteSuccessfulPull();
    await runVotingDuty();
    const h = await head(a.accountId);
    const winning = (await getGpollSecrets()).secret!;
    expect(h!.data.pubKey).toBe(pollPublicKey(winning));
    // Dev1 holds the losing secret → unwraps dev2's wrap → adopts.
    asDevice(a, a.device);
    await runVotingDuty();
    const doc1 = await getGpollSecrets();
    expect(doc1.secret).toBe(winning);
    expect(doc1.conflict).toBeFalsy();
  });

  it('race lost without a usable wrap → key-conflict state', async () => {
    const a = await mkTestAccount('gp-conf');
    const dev2 = generateDeviceKey();
    await linkDevice(a, dev2, 'dev2');
    asDevice(a, a.device);
    await authoredRecord('conf1');
    const loser = newPollSecret();
    await updateGpollSecrets((cur) => ({ ...cur, secret: loser }));
    asDevice(a, dev2);
    await authoredRecord('conf2');
    const winner = newPollSecret();
    // Dev2 publishes a head covering ONLY itself — no wrap for dev1.
    const { memberPubKeys } = await import('../records/envelopes');
    const { pubKeyToAddress, wrapContentKey } = await import('../../../lib/core/records/sealed');
    const pubs = await memberPubKeys(serverView, a.accountId);
    const dev2pub = pubs.find((p) => pubKeyToAddress(p) === dev2.address.toLowerCase());
    expect(dev2pub).toBeTruthy();
    await writeRecord({
      type: 'poll-key', id: keyId(a.accountId), pubKey: pollPublicKey(winner),
      wraps: [wrapContentKey(a.accountId, dev2pub!, winner)],
    });
    asDevice(a, a.device);
    await runVotingDuty();
    const doc1 = await getGpollSecrets();
    expect(doc1.conflict).toBe(true);
    expect(doc1.secret).toBe(loser); // keeps its secret — just can't answer
  });
});

describe('gpoll-answer ingest pruning', () => {
  it('storing a higher seq deletes lower-seq answers of the same (poll, tag) only', async () => {
    const a = await mkTestAccount('gp-pra');
    const b = await mkTestAccount('gp-prb');
    asDevice(a, a.device);
    await authoredRecord('pra');
    await runVotingDuty();
    const secretA = (await getGpollSecrets()).secret!;
    asDevice(b, b.device);
    await authoredRecord('prb');
    await runVotingDuty();
    const secretB = (await getGpollSecrets()).secret!;
    asDevice(a, a.device);
    const ring = [
      (await head(a.accountId))!.data.pubKey,
      (await head(b.accountId))!.data.pubKey,
    ].sort();

    // Answers constructed directly — ringSign + the ballotKey envelope,
    // bypassing the app helpers (which is the point: any peer can send
    // these, and the store must order/prune them by seq).
    const mkAns = async (
      secret: string, pollId: string, seq: number, ts: number,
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

    const s1 = await mkAns(secretA, 'gpoll-06', 1, 1_000);
    const s2 = await mkAns(secretA, 'gpoll-06', 2, 1_001);
    const otherTag = await mkAns(secretB, 'gpoll-06', 1, 1_002);
    const otherPoll = await mkAns(secretA, 'gpoll-07', 1, 1_003);
    for (const o of [s1, s2, otherTag, otherPoll]) {
      expect(await hybridStorage.ingest(o)).toBe('stored');
    }
    const s3 = await mkAns(secretA, 'gpoll-06', 3, 1_004);
    expect(await hybridStorage.ingest(s3)).toBe('stored');
    // The stored seq-3 pruned seq 1–2 of its (poll, tag) — and nothing else.
    expect(await hybridStorage.get(s1.cid).catch(() => undefined)).toBeUndefined();
    expect(await hybridStorage.get(s2.cid).catch(() => undefined)).toBeUndefined();
    expect(await hybridStorage.get(s3.cid).catch(() => undefined)).toBeTruthy();
    expect(await hybridStorage.get(otherTag.cid).catch(() => undefined)).toBeTruthy();
    expect(await hybridStorage.get(otherPoll.cid).catch(() => undefined)).toBeTruthy();
    // An older-seq replay is 'superseded': not stored, not parked, terminal.
    const s0 = await mkAns(secretA, 'gpoll-06', 2, 1_005);
    expect(await hybridStorage.ingest(s0)).toBe('superseded');
    expect(await hybridStorage.get(s0.cid).catch(() => undefined)).toBeUndefined();
  });
});

describe('gpoll-answer ingest serialization (check-then-store)', () => {
  let ring: string[];
  let secretA: string;
  let n = 0; // authored-record ids must be unique — the store persists per file

  const mkAns = async (
    secret: string, pollId: string, seq: number, ts: number,
    extraRing?: string[], corrupt = false,
  ): Promise<SignedObject<any>> => {
    const r = extraRing ?? ring;
    const { privateKey, ballotKey } = newBallotKey();
    const sig = ringSign({ pollId, choice: 0, ring: r, ballotKey, secretHex: secret });
    const data = {
      type: 'gpoll-answer',
      id: `gpoll-answer|${pollId}|${sig.tag}|${ballotKey}`,
      pollId, choice: 0, seq, ring: r, tag: sig.tag,
      // corrupt: a well-formed envelope over a broken ringSig — parks on
      // missing-ring-key, then fails bad-ring-sig once the keys exist.
      ringSig: corrupt ? { c0: `${'0'.repeat(63)}1`, s: sig.ringSig.s } : sig.ringSig,
      ballotKey,
    };
    // `ts` is an offset after the 0.1.6 global poll restart (ADR 077).
    const toSign = { data, publicKey: ballotKey, timestamp: GPOLL_RESET_AT + ts,
      vectorClock: {}, previousCid: undefined };
    const cid = await CryptoUtilsViem.generateCID(toSign);
    const withCid = { ...toSign, cid };
    const signature = await CryptoUtilsViem.signData(withCid as never, privateKey);
    return { ...withCid, signature } as SignedObject<any>;
  };

  const heldAnswers = (pollId: string, tag: string) =>
    serverView.heads('gpoll-answer',
      (d: any) => d.pollId === pollId && d.tag === tag);

  beforeEach(async () => {
    _resetPendingForTests();
    const a = await mkTestAccount(`gp-con-a${n}`);
    const b = await mkTestAccount(`gp-con-b${n}`);
    asDevice(a, a.device);
    await authoredRecord(`con-a${n}`);
    await runVotingDuty();
    secretA = (await getGpollSecrets()).secret!;
    asDevice(b, b.device);
    await authoredRecord(`con-b${n}`);
    await runVotingDuty();
    asDevice(a, a.device);
    n++;
    ring = [
      (await head(a.accountId))!.data.pubKey,
      (await head(b.accountId))!.data.pubKey,
    ].sort();
  });

  it('8 concurrent same-tag same-seq answers: one stored, seven superseded, one ring verify', async () => {
    const answers: SignedObject<any>[] = [];
    for (let i = 0; i < 8; i++) answers.push(await mkAns(secretA, 'gpoll-08', 5, 5_000 + i));
    const tag = answers[0].data.tag as string;
    const spy = jest.spyOn(ringModule, 'ringVerify');
    let results: string[];
    try {
      results = await Promise.all(answers.map((o) => hybridStorage.ingest(o)));
      // The losers are refused before the expensive check — the winner's
      // verify is the only one the flood should ever cost.
      expect(spy.mock.calls.filter((c) => c[0].tag === tag)).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
    expect(results.filter((r) => r === 'stored')).toHaveLength(1);
    expect(results.filter((r) => r === 'superseded')).toHaveLength(7);
    const held = await heldAnswers('gpoll-08', tag);
    expect(held).toHaveLength(1);
    const tally = gpollResults(held as SignedObject<any>[], 'gpoll-08')!;
    expect(tally.respondents).toBe(1);
    expect(tally.counts?.[0]).toBe(1);
  });

  it('concurrent seq 3 and seq 5 converge on seq 5 alone — whichever lands the lock first', async () => {
    for (const [pollId, order] of [['gpoll-09', [3, 5]], ['gpoll-10', [5, 3]]] as const) {
      const answers = await Promise.all(
        order.map((seq) => mkAns(secretA, pollId, seq, 6_000 + seq)));
      await Promise.all(answers.map((o) => hybridStorage.ingest(o)));
      const held = await heldAnswers(pollId, answers[0].data.tag as string);
      expect(held.map((h) => h.data.seq)).toEqual([5]);
      const tally = gpollResults(held as SignedObject<any>[], pollId)!;
      expect(tally.respondents).toBe(1);
    }
  });

  it('two same-tag same-seq parked answers drain to exactly one stored', async () => {
    // A ring with one unregistered member → both answers park on
    // missing-ring-key; the drain batch then validates them together.
    const secretC = newPollSecret();
    const wide = [...ring, pollPublicKey(secretC)].sort();
    const p1 = await mkAns(secretA, 'gpoll-06', 4, 7_000, wide);
    const p2 = await mkAns(secretA, 'gpoll-06', 4, 7_001, wide);
    expect(await hybridStorage.ingest(p1, { source: 'peerT' })).toBe('pending');
    expect(await hybridStorage.ingest(p2, { source: 'peerT' })).toBe('pending');

    // Publish the missing poll-key — the pending drain now accepts both
    // records, but only one may actually land.
    const { memberPubKeys } = await import('../records/envelopes');
    const { pubKeyToAddress, wrapContentKey } = await import('../../../lib/core/records/sealed');
    const c = await mkTestAccount('gp-con-c');
    asDevice(c, c.device);
    const pubs = await memberPubKeys(serverView, c.accountId);
    const cDevPub = pubs.find((p) => pubKeyToAddress(p) === c.device.address.toLowerCase());
    await writeRecord({
      type: 'poll-key', id: keyId(c.accountId), pubKey: pollPublicKey(secretC),
      wraps: [wrapContentKey(c.accountId, cDevPub!, secretC)],
    });

    for (let i = 0; i < 100 && pendingSize() > 0; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const held = await heldAnswers('gpoll-06', p1.data.tag as string);
    expect(held).toHaveLength(1);
    expect(held[0].data.seq).toBe(4);
  });

  /** Publish the poll-key for a ring member nobody keyed yet — the
   *  store triggers a pending drain of whatever parked on it. */
  const publishWideKey = async (label: string, secretX: string) => {
    const { memberPubKeys } = await import('../records/envelopes');
    const { pubKeyToAddress, wrapContentKey } = await import('../../../lib/core/records/sealed');
    const c = await mkTestAccount(label);
    asDevice(c, c.device);
    const pubs = await memberPubKeys(serverView, c.accountId);
    const cDevPub = pubs.find((p) => pubKeyToAddress(p) === c.device.address.toLowerCase());
    await writeRecord({
      type: 'poll-key', id: keyId(c.accountId), pubKey: pollPublicKey(secretX),
      wraps: [wrapContentKey(c.accountId, cDevPub!, secretX)],
    });
  };

  const waitForDrain = () =>
    new Promise<void>((resolve) => {
      let i = 0;
      const tick = async () => {
        while (pendingSize() > 0 && i++ < 100) {
          await new Promise((r) => setTimeout(r, 20));
        }
        resolve();
      };
      void tick();
    });

  it('parked same-tag same-seq pair drains with exactly one ring verify', async () => {
    const secretC = newPollSecret();
    const wide = [...ring, pollPublicKey(secretC)].sort();
    const p1 = await mkAns(secretA, 'gpoll-13', 4, 8_000, wide);
    const p2 = await mkAns(secretA, 'gpoll-13', 4, 8_001, wide);
    expect(await hybridStorage.ingest(p1, { source: 'peerT' })).toBe('pending');
    expect(await hybridStorage.ingest(p2, { source: 'peerT' })).toBe('pending');
    const tag = p1.data.tag as string;
    const spy = jest.spyOn(ringModule, 'ringVerify');
    try {
      await publishWideKey('gp-pk-a', secretC);
      await waitForDrain();
      // The seat drains best-first under the lock: the winner verifies
      // and stores; the loser is superseded by construction and is
      // dropped WITHOUT paying a ring verify.
      expect(spy.mock.calls.filter((c) => c[0].tag === tag)).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
    const held = await heldAnswers('gpoll-13', tag);
    expect(held).toHaveLength(1);
    expect(held[0].data.seq).toBe(4);
  });

  it('parked seq 2 and seq 5 drain best-first: one verify, seq 5 alone stored', async () => {
    const secretC = newPollSecret();
    const wide = [...ring, pollPublicKey(secretC)].sort();
    const p2 = await mkAns(secretA, 'gpoll-14', 2, 9_000, wide);
    const p5 = await mkAns(secretA, 'gpoll-14', 5, 9_001, wide);
    // Park the lower seq first — the drain must still pick seq 5.
    expect(await hybridStorage.ingest(p2, { source: 'peerT' })).toBe('pending');
    expect(await hybridStorage.ingest(p5, { source: 'peerT' })).toBe('pending');
    const tag = p2.data.tag as string;
    const spy = jest.spyOn(ringModule, 'ringVerify');
    try {
      await publishWideKey('gp-pk-b', secretC);
      await waitForDrain();
      expect(spy.mock.calls.filter((c) => c[0].tag === tag)).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
    const held = await heldAnswers('gpoll-14', tag);
    expect(held.map((h) => h.data.seq)).toEqual([5]);
  });

  it('parked forged high-seq is charged to its source; a lower valid seq stores', async () => {
    const secretC = newPollSecret();
    const wide = [...ring, pollPublicKey(secretC)].sort();
    const forged = await mkAns(secretA, 'gpoll-15', 9, 10_000, wide, true);
    const valid = await mkAns(secretA, 'gpoll-15', 3, 10_001, wide);
    // Both park on missing-ring-key — the forged ringSig only fails
    // once the ring keys exist.
    expect(await hybridStorage.ingest(forged, { source: 'peerX' })).toBe('pending');
    expect(await hybridStorage.ingest(valid, { source: 'peerY' })).toBe('pending');
    const tag = forged.data.tag as string;
    const budget = (g().gpollVerifyBudget ??= createVerifyBudget());
    for (let i = 0; i < 19; i++) budget.noteFailure('peerX');
    const spy = jest.spyOn(ringModule, 'ringVerify');
    try {
      await publishWideKey('gp-pk-c', secretC);
      await waitForDrain();
      // The forged entry is drained first (highest seq) and pays its
      // verify; the valid one pays its own — two verifies total.
      expect(spy.mock.calls.filter((c) => c[0].tag === tag)).toHaveLength(2);
    } finally {
      spy.mockRestore();
    }
    // The drain-time bad-ring-sig is peerX's 20th — over budget now.
    expect(budget.allowed('peerX')).toBe(false);
    const held = await heldAnswers('gpoll-15', tag);
    expect(held.map((h) => h.data.seq)).toEqual([3]);
  });

  it('a parked answer from an over-budget source waits unvalidated until the window', async () => {
    const secretC = newPollSecret();
    const wide = [...ring, pollPublicKey(secretC)].sort();
    const p = await mkAns(secretA, 'gpoll-18', 3, 11_000, wide);
    expect(await hybridStorage.ingest(p, { source: 'peerZ' })).toBe('pending');
    const budget = (g().gpollVerifyBudget ??= createVerifyBudget());
    for (let i = 0; i < 20; i++) budget.noteFailure('peerZ');
    const tag = p.data.tag as string;
    const spy = jest.spyOn(ringModule, 'ringVerify');
    try {
      await publishWideKey('gp-pk-d', secretC); // triggers a drain
      await new Promise((r) => setTimeout(r, 400));
      // Over budget: the entry stays parked, and no verify ran for it.
      expect(pendingSize()).toBe(1);
      expect(spy.mock.calls.filter((c) => c[0].tag === tag)).toHaveLength(0);
      // Past the budget window the same entry validates and stores.
      const nowSpy = jest.spyOn(Date, 'now')
        .mockReturnValue(Date.now() + 3_700_000);
      try {
        await authoredRecord('gp-wake-d'); // any store re-triggers the drain
        for (let i = 0; i < 100 && pendingSize() > 0; i++) {
          await new Promise((r) => setTimeout(r, 20));
        }
      } finally {
        nowSpy.mockRestore();
      }
      expect(spy.mock.calls.filter((c) => c[0].tag === tag)).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
    const held = await heldAnswers('gpoll-18', tag);
    expect(held.map((h) => h.data.seq)).toEqual([3]);
  });

  it('a full gpoll lane refuses with peer-budget and cannot evict general records', async () => {
    // 500 parked gpoll-answers fill the lane — fake records are fine,
    // the lane cap is bookkeeping, not validation.
    for (let i = 0; i < 500; i++) {
      pendingAdd(
        { cid: `gp-fill-${i}`, data: { type: 'gpoll-answer', pollId: 'gpoll-19', tag: `fill-${i}` } } as any, { source: 'peerF' });
    }
    // A parked non-gpoll record must not be pushed out by the lane.
    pendingAdd({ cid: 'gp-fill-general', data: { type: 'membership', id: 'fill-m' } } as any);
    const secretC = newPollSecret();
    const wide = [...ring, pollPublicKey(secretC)].sort();
    const p = await mkAns(secretA, 'gpoll-19', 1, 12_000, wide);
    expect(await hybridStorage.ingest(p, { source: 'peerG' })).toBe('peer-budget');
    expect(pendingSize()).toBe(501);
    // Clean both lanes so nothing downstream processes the fakes.
    pendingGpollDrop([...Array(500)].map((_, i) => `gp-fill-${i}`));
    await pendingDrain();
  });

  it('the gpoll lane and its source metadata survive a module reload', async () => {
    const p = await mkAns(secretA, 'gpoll-20', 1, 13_000);
    pendingAdd(p, { source: 'peerQ', inbound: true });
    let entries: { obj: SignedObject<any>; source?: string; inbound?: boolean }[] = [];
    jest.isolateModules(() => {
      const fresh = require('../records/pending-queue');
      for (const seat of fresh.pendingGpollSeats() as string[]) {
        entries.push(...fresh.pendingGpollSeat(seat));
      }
    });
    expect(entries).toHaveLength(1);
    expect(entries[0].obj.cid).toBe(p.cid);
    expect(entries[0].source).toBe('peerQ');
    expect(entries[0].inbound).toBe(true);
    // Drop the copy still held by this module instance too.
    pendingGpollDrop([p.cid]);
  });

  it('refuses to park a gpoll-answer that names no sender', async () => {
    const p = await mkAns(secretA, 'gpoll-17', 1, 16_000);
    expect(pendingAdd(p)).toBe(false);
    expect(pendingAdd(p, { source: '' })).toBe(false);
    expect(pendingGpollSeats()).not.toContain(`gpoll-17|${p.data.tag}`);
  });

  it('drops legacy parked gpoll-answers that carry no sender on migration', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gpoll-legacy-'));
    const prevDir = process.env.DEMOS_DATA_DIR;
    const legacy = await mkAns(secretA, 'gpoll-19', 1, 14_000);
    const other = { cid: 'legacy-other', data: { type: 'comment', id: 'c1' } };
    fs.writeFileSync(path.join(dir, 'pending.jsonl'),
      [JSON.stringify(legacy), JSON.stringify(other)].join('\n'));
    const kept = await mkAns(secretA, 'gpoll-18', 1, 15_000);
    fs.writeFileSync(path.join(dir, 'pending-gpoll.jsonl'), [
      JSON.stringify(legacy),
      JSON.stringify({ obj: legacy }),
      JSON.stringify({ obj: legacy, source: '' }),
      JSON.stringify({ obj: kept, source: 'peerK' }),
    ].join('\n'));
    let seats: string[] = [];
    let size = -1;
    try {
      process.env.DEMOS_DATA_DIR = dir;
      jest.isolateModules(() => {
        const fresh = require('../records/pending-queue');
        seats = fresh.pendingGpollSeats();
        size = fresh.pendingSize();
      });
    } finally {
      process.env.DEMOS_DATA_DIR = prevDir;
      fs.rmSync(dir, { recursive: true, force: true });
    }
    expect(seats).toEqual([`gpoll-18|${kept.data.tag}`]);
    expect(size).toBe(2);
  });
});

describe('gpoll outbox dead-record eviction', () => {
  it('a permanently-invalid outbox record is dropped on the next tick', async () => {
    const a = await mkTestAccount('gp-dead');
    asDevice(a, a.device);
    await authoredRecord('dead');
    // A forged/unsigned entry can never validate anywhere — it must
    // leave the outbox instead of being re-relayed forever.
    await updateGpollSecrets((cur) => {
      cur.outbox ??= [];
      cur.outbox.push({
        cid: 'dead-cid',
        record: { cid: 'dead-cid', data: { type: 'gpoll-answer', id: 'x' } } as any,
        attempts: 0,
      });
      return cur;
    });
    await runVotingDuty();
    expect((await getGpollSecrets()).outbox ?? []).toHaveLength(0);
  });
});

describe('gpoll backup round trip', () => {
  it('exportBackup carries pollSecret and restoreFromBackup stores it', async () => {
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const keystore = await import('../device/keystore');
    const { openBackup } = await import('../../../lib/core/identity/backup');
    const dir1 = await fs.mkdtemp(path.join(os.tmpdir(), 'gpoll-bak1-'));
    const dir2 = await fs.mkdtemp(path.join(os.tmpdir(), 'gpoll-bak2-'));
    const prevDir = process.env.DEMOS_DATA_DIR;
    const prevKs = process.env.DEMOS_KEYSTORE;
    try {
      process.env.DEMOS_DATA_DIR = dir1;
      process.env.DEMOS_KEYSTORE = 'pin-only';
      // The real keystore path uses getUnlocked — no test signer.
      (globalThis as any).__demosStorage.testSigner = null;
      await keystore.createLocalAccount({
        displayName: 'T', deviceLabel: 'PC', pin: 'pin1234',
      });
      const secret = newPollSecret();
      await updateGpollSecrets((cur) => ({ ...cur, secret }));
      const text = await keystore.exportBackup({
        pin: 'pin1234', passphrase: 'gpoll-backup-pass-1',
      });
      const payload = await openBackup(text, 'gpoll-backup-pass-1');
      expect(payload.pollSecret).toBe(secret);
      // Restore on a fresh device dir → the new device holds the secret.
      process.env.DEMOS_DATA_DIR = dir2;
      await keystore.restoreFromBackup({
        fileText: text, passphrase: 'gpoll-backup-pass-1',
        pin: 'pin1235', deviceLabel: 'PC2',
      });
      expect((await getGpollSecrets()).secret).toBe(secret);
    } finally {
      process.env.DEMOS_DATA_DIR = prevDir;
      if (prevKs === undefined) delete process.env.DEMOS_KEYSTORE;
      else process.env.DEMOS_KEYSTORE = prevKs;
      await fs.rm(dir1, { recursive: true, force: true }).catch(() => {});
      await fs.rm(dir2, { recursive: true, force: true }).catch(() => {});
    }
  });
});
