/** @jest-environment node */
/**
 * ADR 046 — poll-key and gpoll-answer record validators over a real
 * ReplicaView: ordered rejection reasons, retriable missing-ring-key,
 * the LSAG gate, and the signed seq that orders and caps re-answers
 * (bad-seq, superseded — terminal, pre-verify, not budgeted).
 */
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { validateRecord } from './engine';
import { resolveHead } from './heads';
import type { ReplicaView } from './types';
import * as ringModule from '../voting/ring';
import { newPollSecret, pollPublicKey, ringSign, ringVerify } from '../voting/ring';
import { GPOLL_RING_MAX, GPOLL_CHANGE_MAX, GPOLL_RESET_AT, gpollResults } from '../gpolls';
import { createVerifyBudget } from './verify-budget';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex } from '@noble/hashes/utils';

const NOW = 1_800_000_000_000;

class MemView implements ReplicaView {
  objects = new Map<string, SignedObject<any>>();
  chains = new Map<string, SignedObject<SigchainLinkData>[]>();
  add(...os: SignedObject<any>[]) {
    for (const o of os) {
      this.objects.set(o.cid, o);
      if (o.data?.type === 'sigchain-link') {
        const a = o.data.accountId;
        this.chains.set(a, [...(this.chains.get(a) ?? []), o]);
      }
    }
  }
  async getByCid(cid: string) { return this.objects.get(cid); }
  async versions(type: string, id: string) {
    return [...this.objects.values()].filter((o) => o.data?.type === type && o.data?.id === id);
  }
  async head(type: string, id: string) {
    return resolveHead(await this.versions(type, id)).head;
  }
  async heads(type: string, filter?: (d: any) => boolean) {
    const ids = new Set([...this.objects.values()].filter((o) => o.data?.type === type).map((o) => o.data.id));
    const out: SignedObject<any>[] = [];
    for (const id of ids) {
      const h = await this.head(type, id);
      if (h && (!filter || filter(h.data))) out.push(h);
    }
    return out;
  }
  async byAuthor(authorId: string) {
    return [...this.objects.values()].filter((o) => o.data?.authorId === authorId);
  }
  async sigchain(accountId: string) {
    const links = this.chains.get(accountId);
    if (!links?.length) {
      const { SigchainError } = await import('../identity');
      throw new SigchainError('no-genesis');
    }
    return resolveSigchain(links);
  }
}

interface Acct { accountId: string; device: DeviceKey; links: SignedObject<SigchainLinkData>[] }
async function mkAcct(label = 'd'): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'other' });
  return { accountId, device, links: [genesis] };
}

let view: MemView;
let A: Acct; let B: Acct; let C: Acct;

beforeEach(async () => {
  view = new MemView();
  A = await mkAcct('a'); B = await mkAcct('b'); C = await mkAcct('c');
  view.add(...A.links, ...B.links, ...C.links);
});

async function sign(acct: Acct, data: Record<string, any>, previousCid?: string, ts = NOW) {
  const toSign = {
    data: { chainSeq: 0, createdAt: new Date(ts).toISOString(), ...data, authorId: acct.accountId },
    publicKey: acct.device.address,
    timestamp: ts,
    vectorClock: {},
    previousCid,
  };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const withCid = { ...toSign, cid };
  const signature = await CryptoUtilsViem.signData(withCid, acct.device.privateKey);
  return { ...withCid, signature } as SignedObject<any>;
}

/** Sign with a one-time ballot key — mirrors hybridStorage.storeAnon. */
async function signAnon(data: Record<string, any>, privateKey: string, ts = NOW) {
  const { privateKeyToAccount } = await import('viem/accounts');
  const publicKey = privateKeyToAccount(privateKey as `0x${string}`).address.toLowerCase();
  const toSign = { data, publicKey, timestamp: ts, vectorClock: {} };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const withCid = { ...toSign, cid };
  const signature = await CryptoUtilsViem.signData(withCid, privateKey);
  return { ...withCid, signature } as SignedObject<any>;
}

const ok = async (o: SignedObject<any>) => expect(await validateRecord(o, view)).toEqual({ ok: true });
const bad = async (o: SignedObject<any>, reason: string) =>
  expect((await validateRecord(o, view)).ok ? 'OK' : (await validateRecord(o, view)).reason).toBe(reason);
const verdict = (o: SignedObject<any>) => validateRecord(o, view);
const put = (o: SignedObject<any>) => view.add(o);

/** Fake but shape-valid wrap — the secret inside is opaque to validators. */
const wrap = (accountId: string) =>
  ({ accountId, ephPub: 'aa'.repeat(33), wrapNonce: 'bb'.repeat(24), wrappedKey: 'cc'.repeat(32) });

async function mkPollKey(acct: Acct, secret: string, ts = NOW) {
  return sign(acct, {
    type: 'poll-key', id: `poll-key|${acct.accountId}`,
    pubKey: pollPublicKey(secret), wraps: [wrap(acct.accountId)],
  }, undefined, ts);
}

async function newBallot() {
  const { generatePrivateKey, privateKeyToAccount } = await import('viem/accounts');
  const privateKey = generatePrivateKey();
  return { privateKey, ballotKey: privateKeyToAccount(privateKey).address.toLowerCase() };
}

/** Build answer DATA (unsigned) — `ringSig`/`seq` may be overridden for
 *  tamper tests before the envelope signs it. */
async function answerData(
  { pollId = 'gpoll-01', choice = 0, seq = 1, ring, secret, ringSig, dataRing }:
    { pollId?: string; choice?: unknown; seq?: unknown; ring: string[]; secret: string;
      ringSig?: { c0: string; s: string[] }; dataRing?: string[] },
) {
  const { privateKey, ballotKey } = await newBallot();
  const sig = ringSign({ pollId, choice, ring, ballotKey, secretHex: secret });
  return {
    privateKey,
    ballotKey,
    data: {
      type: 'gpoll-answer',
      id: `gpoll-answer|${pollId}|${sig.tag}|${ballotKey}`,
      pollId, choice, seq, ring: dataRing ?? ring, tag: sig.tag, ringSig: ringSig ?? sig.ringSig, ballotKey,
    },
  };
}

/** A genuinely valid gpoll-answer: LSAG by `secret` over `ring`.
 *  `dataRing` overrides the ring written into the record (bad-ring tests). */
async function mkAnswer(
  o: { pollId?: string; choice?: unknown; seq?: unknown; ring: string[]; secret: string; ts?: number; dataRing?: string[] },
) {
  const { privateKey, data } = await answerData(o);
  return signAnon(data, privateKey, o.ts ?? NOW);
}

describe('poll-key validator', () => {
  it('accepts an account-authored key with a valid pubKey and wraps', async () => {
    await ok(await mkPollKey(A, newPollSecret()));
  });

  it('rejects a not-self id', async () => {
    const rec = await sign(A, {
      type: 'poll-key', id: `poll-key|${B.accountId}`,
      pubKey: pollPublicKey(newPollSecret()), wraps: [wrap(A.accountId)],
    });
    await bad(rec, 'not-self');
  });

  it('rejects non-canonical pubKeys: uppercase and uncompressed', async () => {
    await bad(await sign(A, {
      type: 'poll-key', id: `poll-key|${A.accountId}`,
      pubKey: pollPublicKey(newPollSecret()).toUpperCase(), wraps: [wrap(A.accountId)],
    }), 'bad-pubkey');
    const unc = bytesToHex(secp256k1.ProjectivePoint.fromHex(pollPublicKey(newPollSecret())).toRawBytes(false));
    await bad(await sign(A, {
      type: 'poll-key', id: `poll-key|${A.accountId}`,
      pubKey: unc, wraps: [wrap(A.accountId)],
    }), 'bad-pubkey');
  });

  it('rejects malformed pubKeys and wraps', async () => {
    await bad(await sign(A, {
      type: 'poll-key', id: `poll-key|${A.accountId}`,
      pubKey: 'zz-not-hex', wraps: [wrap(A.accountId)],
    }), 'bad-pubkey');
    await bad(await sign(A, {
      type: 'poll-key', id: `poll-key|${A.accountId}`,
      pubKey: pollPublicKey(newPollSecret()), wraps: [],
    }), 'bad-wraps');
    await bad(await sign(A, {
      type: 'poll-key', id: `poll-key|${A.accountId}`,
      pubKey: pollPublicKey(newPollSecret()),
      wraps: [{ accountId: B.accountId, ephPub: 'aa'.repeat(33), wrapNonce: 'bb'.repeat(24), wrappedKey: 'cc'.repeat(32) }],
    }), 'bad-wraps');
  });

  it('rejects a pubKey change across versions; accepts a wraps-only version', async () => {
    const secret = newPollSecret();
    const v1 = await mkPollKey(A, secret);
    put(v1);
    const changed = await sign(A, {
      type: 'poll-key', id: `poll-key|${A.accountId}`,
      pubKey: pollPublicKey(newPollSecret()), wraps: [wrap(A.accountId)],
    }, v1.cid, NOW + 1);
    await bad(changed, 'poll-key-immutable');
    const rewrap = await sign(A, {
      type: 'poll-key', id: `poll-key|${A.accountId}`,
      pubKey: pollPublicKey(secret), wraps: [wrap(A.accountId), wrap(A.accountId)],
    }, v1.cid, NOW + 1);
    await ok(rewrap);
  });

  it('rejects a pubKey already registered by another account', async () => {
    const secret = newPollSecret();
    put(await mkPollKey(A, secret));
    const clash = await mkPollKey(B, secret); // same pubKey, different account
    await bad(clash, 'poll-key-reused');
  });
});

describe('gpoll-answer validator', () => {
  let secrets: string[]; let ring: string[];
  const secretAt = (pub: string) => secrets.find((s) => pollPublicKey(s) === pub)!;

  beforeEach(async () => {
    secrets = [newPollSecret(), newPollSecret(), newPollSecret()];
    // Every ring member publishes a poll-key head.
    put(await mkPollKey(A, secrets[0]));
    put(await mkPollKey(B, secrets[1]));
    put(await mkPollKey(C, secrets[2]));
    ring = secrets.map(pollPublicKey).sort();
  });

  it('accepts a well-formed answer', async () => {
    await ok(await mkAnswer({ ring, secret: secrets[0] }));
    // A valid ranked permutation on a ranked poll.
    await ok(await mkAnswer({ pollId: 'gpoll-11', choice: [3, 1, 0, 4, 2], ring, secret: secrets[0] }));
  });

  // Devices on older versions still show gpoll-05 and send answers to
  // it; refusing them would leave those answers stuck in their outboxes.
  it('still accepts an answer to a retired poll', async () => {
    await ok(await mkAnswer({ pollId: 'gpoll-05', choice: 1, ring, secret: secrets[0] }));
    await bad(await mkAnswer({ pollId: 'gpoll-05', choice: 7, ring, secret: secrets[0] }), 'bad-choice');
  });

  it('rejects an unknown poll and bad choices', async () => {
    const secret = secrets[0];
    // unknown-poll beats bad-choice (validation order).
    await bad(await mkAnswer({ pollId: 'gpoll-99', choice: 0, ring, secret }), 'unknown-poll');
    await bad(await mkAnswer({ choice: 6, ring, secret }), 'bad-choice'); // gpoll-01 options are 0..5
    await bad(await mkAnswer({ choice: -1, ring, secret }), 'bad-choice');
    await bad(await mkAnswer({ pollId: 'gpoll-11', choice: [0, 0, 1, 2, 3], ring, secret }), 'bad-choice');
    await bad(await mkAnswer({ pollId: 'gpoll-11', choice: [0, 1, 2, 3], ring, secret }), 'bad-choice');
    await bad(await mkAnswer({ pollId: 'gpoll-11', choice: 0, ring, secret }), 'bad-choice');
  });

  it('rejects a bad ring: size 1, over max, unsorted, duplicate, non-canonical', async () => {
    const secret = secrets[0];
    // Sign over the real sorted ring but write the tampered ring into the
    // record — bad-ring fires before the signature is ever checked.
    await bad(await mkAnswer({ ring, secret, dataRing: [pollPublicKey(secret)] }), 'bad-ring');
    const big = [...new Set([
      pollPublicKey(secret),
      ...Array.from({ length: GPOLL_RING_MAX }, () => pollPublicKey(newPollSecret())),
    ])].sort();
    expect(big.length).toBeGreaterThan(GPOLL_RING_MAX);
    await bad(await mkAnswer({ ring, secret, dataRing: big }), 'bad-ring');
    const unsorted = [...ring].reverse();
    expect(unsorted.some((k, i) => k !== ring[i])).toBe(true);
    await bad(await mkAnswer({ ring, secret, dataRing: unsorted }), 'bad-ring');
    await bad(await mkAnswer({ ring, secret, dataRing: [ring[0], ring[0]] }), 'bad-ring');
    // Non-canonical ring entries: uppercase and 65-byte uncompressed.
    const up = [...ring];
    up[0] = up[0].toUpperCase();
    await bad(await mkAnswer({ ring, secret, dataRing: up }), 'bad-ring');
    const unc = [...ring];
    unc[0] = bytesToHex(secp256k1.ProjectivePoint.fromHex(unc[0]).toRawBytes(false));
    await bad(await mkAnswer({ ring, secret, dataRing: unc }), 'bad-ring');
  });

  it('retries missing-ring-key until the poll-key lands', async () => {
    const extra = newPollSecret();
    const wideRing = [...ring, pollPublicKey(extra)].sort();
    const ans = await mkAnswer({ ring: wideRing, secret: secrets[0] });
    expect(await verdict(ans)).toEqual({ ok: false, reason: 'missing-ring-key', retry: true });
    put(await mkPollKey(await mkAcct('e'), extra)); // a new account registers that pubKey
    expect(await verdict(ans)).toEqual({ ok: true });
  });

  it('ADR 077: an answer from before the 0.1.6 restart is refused, finally', async () => {
    const ans = await mkAnswer({ ring, secret: secrets[0], ts: GPOLL_RESET_AT - 1 });
    expect(await verdict(ans)).toEqual({ ok: false, reason: 'gpoll-reset', retry: false });
  });

  it('ADR 077: a ring holding a removed test account key is refused, finally', async () => {
    const extra = newPollSecret();
    const pk = await mkPollKey(await mkAcct('f'), extra);
    // The key's holder is on the removal list (planted directly: the
    // engine itself refuses that account's records on ingest).
    put({ ...pk, data: { ...pk.data, authorId: 'did:demos:8ab7822450692b1452f5eb1b5140056806afc2d041fbff1bbd1e7b68d6bcc709' } });
    const ans = await mkAnswer({ ring: [...ring, pollPublicKey(extra)].sort(), secret: secrets[0] });
    expect(await verdict(ans)).toEqual({ ok: false, reason: 'removed-ring-key', retry: false });
  });

  it('rejects a bad ring signature', async () => {
    // Tamper BEFORE the envelope signs so the failure is the ring math.
    const { privateKey, data } = await answerData({
      ring, secret: secrets[0],
      ringSig: { c0: 'ff'.repeat(32), s: [ring[0], ring[0]] },
    });
    // c0 = ff..ff ≥ n → ringVerify false → bad-ring-sig.
    await bad(await signAnon(data, privateKey), 'bad-ring-sig');
    // Also a structurally well-formed but wrong signature.
    const good = await answerData({ ring, secret: secretAt(ring[0]) });
    const mangled = {
      ...good.data,
      ringSig: {
        c0: good.data.ringSig.c0.slice(0, -2) + (good.data.ringSig.c0.endsWith('00') ? '01' : '00'),
        s: good.data.ringSig.s,
      },
    };
    await bad(await signAnon(mangled, good.privateKey), 'bad-ring-sig');
  });

  it('rejects non-canonical tag encodings (uppercase / uncompressed) in validator and ringVerify', async () => {
    const secret = secrets[0];
    const { privateKey, data } = await answerData({ ring, secret });
    const withTag = (tag: string) => ({
      ...data, tag, id: `gpoll-answer|${data.pollId}|${tag}|${data.ballotKey}`,
    });
    // Uppercase form of the same point.
    const up = data.tag.toUpperCase();
    await bad(await signAnon(withTag(up), privateKey), 'bad-ring-sig');
    expect(ringVerify({
      pollId: data.pollId, choice: data.choice, ring: data.ring,
      tag: up, ballotKey: data.ballotKey, ringSig: data.ringSig,
    })).toBe(false);
    // 65-byte uncompressed form of the same point.
    const unc = bytesToHex(secp256k1.ProjectivePoint.fromHex(data.tag).toRawBytes(false));
    await bad(await signAnon(withTag(unc), privateKey), 'bad-ring-sig');
    expect(ringVerify({
      pollId: data.pollId, choice: data.choice, ring: data.ring,
      tag: unc, ballotKey: data.ballotKey, ringSig: data.ringSig,
    })).toBe(false);
    // And the canonical one is still fine (control).
    expect(ringVerify({
      pollId: data.pollId, choice: data.choice, ring: data.ring,
      tag: data.tag, ballotKey: data.ballotKey, ringSig: data.ringSig,
    })).toBe(true);
  });

  it('rejects ballot-key mismatch and account fields', async () => {
    const secret = secretAt(ring[0]);
    const { privateKey } = await newBallot();
    const other = await newBallot();
    const sig = ringSign({ pollId: 'gpoll-01', choice: 0, ring, ballotKey: other.ballotKey, secretHex: secret });
    const data = {
      type: 'gpoll-answer', id: `gpoll-answer|gpoll-01|${sig.tag}|${other.ballotKey}`,
      pollId: 'gpoll-01', choice: 0, ring, tag: sig.tag, ringSig: sig.ringSig, ballotKey: other.ballotKey,
    };
    // Envelope signed by a DIFFERENT key than data.ballotKey.
    await bad(await signAnon(data, privateKey), 'ballot-key-mismatch');
    // Account fields present — data signed by the ballot key so the
    // envelope is valid and the shape rule is what rejects.
    const { privateKey: pk2, data: authoredData } = await answerData({ ring, secret });
    await bad(await signAnon({ ...authoredData, authorId: A.accountId }, pk2), 'anon-authored');
  });

  it('rejects missing, non-integer, and out-of-range seq before anything else after choice', async () => {
    const secret = secretAt(ring[0]);
    const { privateKey, data } = await answerData({ ring, secret });
    for (const seq of [undefined, 0, 201, 1.5, '3']) {
      const tampered = { ...data, seq };
      await bad(await signAnon(tampered, privateKey), 'bad-seq');
    }
  });

  it('accepts seq 1..200 in order even 25 h apart — the clock caps nothing', async () => {
    const secret = secretAt(ring[0]);
    // Answers spaced 25 h apart used to bypass the 24 h rate limit; the
    // seq cap is what bounds a signer now, so all 200 valid seqs stand.
    for (let seq = 1; seq <= GPOLL_CHANGE_MAX; seq++) {
      const a = await mkAnswer({ ring, secret, seq, ts: NOW + seq * 25 * 60 * 60 * 1000 });
      expect(await verdict(a)).toEqual({ ok: true });
      put(a);
    }
    // seq 201 never validates — cap reached, whatever the timestamp says.
    await bad(await mkAnswer({ ring, secret, seq: 201, ts: NOW + 210 * 24 * 60 * 60 * 1000 }), 'bad-seq');
  });

  it('same tag + same seq from different ballotKeys: first stored, rest superseded — with NO ring verify', async () => {
    const secret = secretAt(ring[0]);
    const first = await mkAnswer({ ring, secret, seq: 1 });
    expect(await verdict(first)).toEqual({ ok: true });
    put(first);
    const spy = jest.spyOn(ringModule, 'ringVerify');
    try {
      for (let i = 0; i < 50; i++) {
        await bad(await mkAnswer({ ring, secret, seq: 1 }), 'superseded');
      }
      // Replays and low-seq floods are refused before the expensive check.
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('a lower-seq answer arriving after a higher one is superseded; the tally keeps the newer seq', async () => {
    const secret = secretAt(ring[0]);
    const s5 = await mkAnswer({ ring, secret, seq: 5 });
    expect(await verdict(s5)).toEqual({ ok: true });
    put(s5);
    await bad(await mkAnswer({ ring, secret, seq: 3 }), 'superseded');
    const tally = gpollResults([s5], 'gpoll-01');
    expect(tally?.respondents).toBe(1);
    expect(tally?.counts?.[s5.data.choice as number]).toBe(1);
  });

  it('seq 2 with an earlier timestamp than seq 1 still wins; a far-future seq 1 does not', async () => {
    const secret = secretAt(ring[0]);
    const s1 = await mkAnswer({ ring, secret, seq: 1, choice: 0, ts: NOW + 100 * 24 * 60 * 60 * 1000 });
    const s2 = await mkAnswer({ ring, secret, seq: 2, choice: 4, ts: NOW - 24 * 60 * 60 * 1000 });
    expect(await verdict(s1)).toEqual({ ok: true });
    put(s1);
    expect(await verdict(s2)).toEqual({ ok: true });
    const tally = gpollResults([s1, s2], 'gpoll-01');
    expect(tally?.counts?.[4]).toBe(1);
    expect(tally?.counts?.[0]).toBe(0);
  });

  it('a forged high-seq answer fails bad-ring-sig and consumes verify-budget; superseded does not', async () => {
    const secret = secretAt(ring[0]);
    const good = await mkAnswer({ ring, secret, seq: 5 });
    expect(await verdict(good)).toEqual({ ok: true });
    put(good);

    const budget = createVerifyBudget();
    const source = 'peer-x';
    // The same noteFailure rule the ingest seams apply: bad-ring-sig only.
    const note = async (o: SignedObject<any>) => {
      const v = await verdict(o);
      if (!v.ok && v.reason === 'bad-ring-sig') budget.noteFailure(source);
      return v;
    };
    // Forged high seq: the superseded check passes (nothing held at 9),
    // ringVerify runs and fails — that failure costs budget.
    const { privateKey, data } = await answerData({
      ring, secret, seq: 9,
      ringSig: { c0: 'ff'.repeat(32), s: [ring[0], ring[0], ring[0]] },
    });
    expect(await note(await signAnon(data, privateKey))).toMatchObject({ ok: false, reason: 'bad-ring-sig' });
    // A superseded replay never reaches the verify, so it is free.
    expect(await note(await mkAnswer({ ring, secret, seq: 2 }))).toMatchObject({ ok: false, reason: 'superseded' });
    for (let i = 0; i < 19; i++) budget.noteFailure(source);
    expect(budget.allowed(source)).toBe(false);
  });
});
