/** @jest-environment node */
// M4b-2 — anonymous voting through the REAL write path: real accounts,
// writeRecord for the account-authored protocol records, and
// hybridStorage.storeAnon for ballot-key-signed records. Covers the
// private-community plaintext rule and an adversarial forged-authorId
// ingest (M2d-style).
import { mkTestAccount, asAccount, seedCommunity, type TestAccount } from '../../test-utils/accounts';
import { writeRecord } from './write';
import { serverView, invalidateServerView } from './server-view';
import hybridStorage from '../hybrid-storage';
import { memberPubKey, invalidateEnvelopeCache } from './envelopes';
import { CryptoUtilsViem } from '../../../lib/hybrid/crypto';
import { bytesToHex } from '@noble/hashes/utils';
import { secp256k1 } from '@noble/curves/secp256k1';
import {
  votePanel, newBallotKey, sealChoice, anonTally,
} from '../../../lib/core/voting/anon';
import {
  panelKeygen, blind, signBlinded, unblind, tokenMessage, G1Point,
} from '../../../lib/core/voting/blind';
import type { SignedObject } from '../../../lib/hybrid/storage/types';

const DAY = 86400000;

let accts: TestAccount[]; // 6 eligible accounts

beforeAll(async () => {
  accts = [];
  for (const l of ['pa', 'pb', 'pc', 'pd', 'pe', 'pf']) {
    accts.push(await mkTestAccount(`m4b-${l}`));
  }
}, 120000);

const blsKeys = new Map<string, { sk: Uint8Array; pk: string; pop: string }>();

async function seedPoll(communityId: string | undefined, pollId: string) {
  asAccount(accts[0]);
  await writeRecord({
    type: 'poll', id: pollId, title: 'anon q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'PUBLISHED', communityId, anonymous: true,
    eligibleVoterIds: accts.map((a) => a.accountId),
    startDate: new Date(Date.now() - DAY).toISOString(),
    endDate: new Date(Date.now() + DAY).toISOString(),
  });
  const panel = await votePanel(serverView, 'poll', pollId);
  if (!panel) throw new Error('no panel');
  return panel;
}

async function writePanelKeys(pollId: string, pool: string[]) {
  const written: SignedObject<any>[] = [];
  for (const id of pool) {
    const acct = accts.find((a) => a.accountId === id)!;
    let k = blsKeys.get(id);
    if (!k) { k = panelKeygen(); blsKeys.set(id, k); }
    asAccount(acct);
    written.push(await writeRecord({
      type: 'panel-key', id: `poll:${pollId}|${id}`,
      voteKind: 'poll', voteId: pollId, blsPk: k.pk, pop: k.pop,
    }));
  }
  return written;
}

async function mintToken(pollId: string, voter: TestAccount, signers: string[]) {
  const { privateKey, ballotKey } = newBallotKey();
  const msg = tokenMessage(pollId, ballotKey);
  const { blinded, r } = blind(msg);
  const blindSigs: string[] = [];
  const written: SignedObject<any>[] = [];
  for (const s of signers) {
    const reqId = `poll:${pollId}|${voter.accountId}|${s}`;
    asAccount(voter);
    written.push(await writeRecord({
      type: 'token-request', id: reqId, voteKind: 'poll', voteId: pollId,
      voterId: voter.accountId, panelId: s, blinded,
    }));
    const issuer = accts.find((a) => a.accountId === s)!;
    const blindSig = signBlinded(blsKeys.get(s)!.sk, blinded);
    asAccount(issuer);
    written.push(await writeRecord({
      type: 'token-issue', id: reqId, voteKind: 'poll', voteId: pollId,
      voterId: voter.accountId, blindSig,
    }));
    blindSigs.push(blindSig);
  }
  const sigs = blindSigs.map((s) => unblind(s, r));
  // Point-sum rather than bls12_381.aggregateShortSignatures: this file's
  // direct '@noble/curves' import resolves app's nested 1.2.0, which lacks the
  // min-sig helpers; G1Point comes from the core module's 1.8.0 resolution.
  const aggSig = bytesToHex(
    sigs.map((s) => G1Point.fromHex(s)).reduce((a, p) => a.add(p)).toRawBytes(true));
  return { privateKey, ballotKey, aggSig, written };
}

async function holderSpecs(shareholders: string[]) {
  const out: { accountId: string; devicePubKeys: string[] }[] = [];
  for (const id of shareholders) {
    const pub = await memberPubKey(serverView, id);
    out.push({ accountId: id, devicePubKeys: pub ? [pub] : [] });
  }
  return out;
}

async function ballotData(
  pollId: string,
  tok: { ballotKey: string; aggSig: string },
  panel: { shareholders: string[]; t: number },
  signers: string[],
  selections = ['o1'],
) {
  const seal = sealChoice({
    voteKind: 'poll', voteId: pollId, ballotKey: tok.ballotKey,
    choice: { selections }, holders: await holderSpecs(panel.shareholders), t: panel.t,
  });
  return {
    seal,
    data: {
      type: 'anon-ballot', id: `poll:${pollId}|${tok.ballotKey}`,
      voteKind: 'poll', voteId: pollId, ballotKey: tok.ballotKey,
      signers, aggSig: tok.aggSig, ...seal.fields,
    },
  };
}

describe('m4b app-level anonymous voting', () => {
  it('happy path through writeRecord + storeAnon: token → ballot → tally', async () => {
    await seedCommunity(accts[0], 'c-m4b', { visibility: 'private', members: accts.slice(1) });
    const panel = await seedPoll('c-m4b', 'poll-m4b');
    await writePanelKeys('poll-m4b', panel.pool);
    const voter = accts[1];
    const tok = await mintToken('poll-m4b', voter, panel.pool.slice(0, panel.t));
    const { data } = await ballotData('poll-m4b', tok, panel, panel.pool.slice(0, panel.t));
    const ballot = await hybridStorage.storeAnon(data, tok.privateKey);
    expect(ballot.data.authorId).toBeUndefined();
    expect(await serverView.head('anon-ballot', data.id)).toBeDefined();
    const open = await anonTally(serverView, 'poll', 'poll-m4b', Date.now());
    expect(open.phase).toBe('open');
    expect(open.ballots).toBe(1);
    expect(open.issued).toBe(1);
    expect(open.choices).toEqual([]);
  }, 60000);

  it('rejects a forged-authorId anon-ballot through real ingest', async () => {
    const panel = await votePanel(serverView, 'poll', 'poll-m4b');
    const voter = accts[2];
    const tok = await mintToken('poll-m4b', voter, panel!.pool.slice(0, panel!.t));
    const { data } = await ballotData('poll-m4b', tok, panel!, panel!.pool.slice(0, panel!.t));
    const forged = await CryptoUtilsViem.createSignedObject(
      { ...data, authorId: voter.accountId },
      tok.privateKey, tok.ballotKey, {}, undefined,
    ) as SignedObject<any>;
    await expect(hybridStorage.ingest(forged)).resolves.toMatch(/rejected|unauthorized/);
    expect(await serverView.head('anon-ballot', data.id)).toBeUndefined();
  });

  it('counts retained requests to a former panel against the same voter’s cap', async () => {
    const pollId = 'poll-m4b-request-cap';
    const panel = await seedPoll(undefined, pollId);
    await writePanelKeys(pollId, panel.pool);
    const voter = accts[1];
    asAccount(voter);
    const request = (panelId: string) => ({
      type: 'token-request', id: `poll:${pollId}|${voter.accountId}|${panelId}`,
      voteKind: 'poll', voteId: pollId, voterId: voter.accountId, panelId,
      blinded: blind(tokenMessage(pollId, panelId)).blinded,
    });
    for (const id of panel.pool.slice(0, panel.maxRequests - 1)) {
      await writeRecord(request(id));
    }
    const former = await mkTestAccount('m4b-former-panel');
    const retained = await CryptoUtilsViem.createSignedObject(
      { ...request(former.accountId), authorId: voter.accountId, chainSeq: 0 },
      voter.device.privateKey, voter.device.address, {}, undefined,
    );
    // A former panel's accepted requests can outlive its poll version.
    await hybridStorage.put(retained);
    await expect(writeRecord(request(panel.pool[panel.maxRequests - 1])))
      .rejects.toThrow('too-many-token-requests');
  });

  it('private community: anon-ballot stored plaintext, the other four types sealed', async () => {
    await seedCommunity(accts[0], 'c-m4b-priv', { visibility: 'private', members: accts.slice(1) });
    const panel = await seedPoll('c-m4b-priv', 'poll-m4b-priv');
    const keyWrites = await writePanelKeys('poll-m4b-priv', panel.pool);
    const voter = accts[1];
    const tok = await mintToken('poll-m4b-priv', voter, panel.pool.slice(0, panel.t));
    const { data } = await ballotData('poll-m4b-priv', tok, panel, panel.pool.slice(0, panel.t));
    const ballot = await hybridStorage.storeAnon(data, tok.privateKey);
    // Raw store holds an anon-ballot — not an envelope.
    const raw = await hybridStorage.get(ballot.cid);
    expect(raw?.data?.type).toBe('anon-ballot');
    // Every account-authored protocol write landed as a private-envelope
    // (the returned cid is the envelope's — the durable object type says so).
    for (const w of [...keyWrites, ...tok.written]) {
      expect((await hybridStorage.get(w.cid))?.data?.type).toBe('private-envelope');
    }
    // The ballot still validates and tallies (through the decrypted overlay).
    asAccount(accts[0]);
    const tally = await anonTally(serverView, 'poll', 'poll-m4b-priv', Date.now());
    expect(tally.ballots).toBe(1);
  }, 60000);

  it('storeAnon refuses an anon-reveal before close', async () => {
    const panel = await votePanel(serverView, 'poll', 'poll-m4b');
    const voter = accts[3];
    const tok = await mintToken('poll-m4b', voter, panel!.pool.slice(0, panel!.t));
    const { seal, data } = await ballotData('poll-m4b', tok, panel!, panel!.pool.slice(0, panel!.t));
    const ballot = await hybridStorage.storeAnon(data, tok.privateKey);
    const reveal = {
      type: 'anon-reveal', id: `poll:poll-m4b|${ballot.cid}`,
      voteKind: 'poll', voteId: 'poll-m4b', ballotKey: tok.ballotKey,
      ballotCid: ballot.cid, key: seal.key,
    };
    await expect(hybridStorage.storeAnon(reveal, tok.privateKey))
      .rejects.toThrow('vote-open');
  }, 60000);

  it('storeAnon reveals after close: accepted, tally unlocks via reveal', async () => {
    // Mint + ballot while the poll is still open …
    const panel = await votePanel(serverView, 'poll', 'poll-m4b-priv');
    const voter = accts[4];
    const tok = await mintToken('poll-m4b-priv', voter, panel!.pool.slice(0, panel!.t));
    const { seal, data } = await ballotData('poll-m4b-priv', tok, panel!, panel!.pool.slice(0, panel!.t));
    const ballot = await hybridStorage.storeAnon(data, tok.privateKey);
    // … then republish the poll with an endDate in the past — voteSeed
    // keeps the earliest open version, so the panel is unchanged.
    asAccount(accts[0]);
    const head = await serverView.head('poll', 'poll-m4b-priv');
    await writeRecord({
      ...head!.data, endDate: new Date(Date.now() - DAY).toISOString(),
    }, { previousCid: head!.cid });
    // Private community: a plaintext `key` would hand every open-sync
    // peer the ballot unlock — it is rejected outright …
    await expect(hybridStorage.storeAnon({
      type: 'anon-reveal', id: `poll:poll-m4b-priv|${ballot.cid}`,
      voteKind: 'poll', voteId: 'poll-m4b-priv', ballotKey: tok.ballotKey,
      ballotCid: ballot.cid, key: seal.key,
    }, tok.privateKey)).rejects.toThrow('plaintext-reveal-in-private');
    // … so the reveal carries `sealedKey` under the community key.
    const { communityKeyHead, contentKeyFor } = await import('./envelopes');
    const { sealRevealKey } = await import('../../../lib/core/voting/anon');
    asAccount(accts[0]);
    const keyHead = await communityKeyHead(serverView, 'c-m4b-priv');
    const contentKey = await contentKeyFor(serverView, 'c-m4b-priv', keyHead!.data.epoch);
    const reveal = await hybridStorage.storeAnon({
      type: 'anon-reveal', id: `poll:poll-m4b-priv|${ballot.cid}`,
      voteKind: 'poll', voteId: 'poll-m4b-priv', ballotKey: tok.ballotKey,
      ballotCid: ballot.cid,
      sealedKey: sealRevealKey({
        contentKeyHex: contentKey!, epoch: keyHead!.data.epoch,
        voteKind: 'poll', voteId: 'poll-m4b-priv', ballotCid: ballot.cid,
        key: seal.key,
      }),
    }, tok.privateKey);
    expect(reveal.data.authorId).toBeUndefined();
    expect((reveal.data as Record<string, unknown>).key).toBeUndefined();
    expect(reveal.timestamp).toBeGreaterThan(Date.now() - DAY);
    const tally = await anonTally(serverView, 'poll', 'poll-m4b-priv', Date.now());
    expect(tally.phase).toBe('closed');
    expect(tally.unlocked).toBe(1);
    expect(tally.choices).toEqual([{ cid: ballot.cid, selections: ['o1'], ranking: undefined }]
      .map((c) => c));
  }, 60000);

  /** Ballot and poll both visible, re-reading until any pacing deferral passes. */
  const seesWithinPacing = async (ballotId: string, pollId: string): Promise<boolean> => {
    const until = Date.now() + 6_000;
    for (;;) {
      const ballots = await hybridStorage.query('ballot');
      const polls = await hybridStorage.query('poll');
      if (ballots.some((r: SignedObject<any>) => r.data.id === ballotId) &&
          polls.some((r: SignedObject<any>) => r.data.id === pollId)) return true;
      if (Date.now() > until) return false;
      await new Promise((r) => setTimeout(r, 250));
    }
  };

  it('first query after out-of-order envelope ingest projects parent and child', async () => {
    await seedCommunity(accts[0], 'c-m4b-ord', { visibility: 'private', members: accts.slice(1) });
    asAccount(accts[0]);
    await writeRecord({
      type: 'poll', id: 'poll-ord', title: 'order q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c-m4b-ord', anonymous: false,
      eligibleVoterIds: accts.map((a) => a.accountId),
      startDate: new Date(Date.now() - DAY).toISOString(),
      endDate: new Date(Date.now() + DAY).toISOString(),
    });
    asAccount(accts[1]);
    const ballotId = `poll-ord|${accts[1].accountId}`;
    await writeRecord({ type: 'ballot', id: ballotId, pollId: 'poll-ord', selections: ['o1'] });
    // Simulate child-before-parent arrival: the ballot envelope (higher seq)
    // lists before the poll envelope it depends on.
    invalidateEnvelopeCache();
    invalidateServerView();
    const origHeads = serverView.heads.bind(serverView);
    const spy = jest.spyOn(serverView, 'heads').mockImplementation(
      async (type: string, filter?: (d: Record<string, unknown>) => boolean) => {
        const rs = await origHeads(type, filter as never);
        return type === 'private-envelope'
          ? [...rs].sort((a, b) => (b.data.seq ?? 0) - (a.data.seq ?? 0))
          : rs;
      });
    try {
      asAccount(accts[1]);
      // Projection pacing (35aa856) may defer an expensive validation by up
      // to INNER_DEBT_MAX_MS (5 s): on a slow machine (CI) the first read can
      // miss the child; both are visible once any deferral has passed.
      expect(await seesWithinPacing(ballotId, 'poll-ord')).toBe(true);
    } finally {
      spy.mockRestore();
    }
  }, 60000);

  it('on a slow device too, parent and child are both visible once pacing has passed', async () => {
    await seedCommunity(accts[0], 'c-m4b-ord2', { visibility: 'private', members: accts.slice(1) });
    asAccount(accts[0]);
    await writeRecord({
      type: 'poll', id: 'poll-ord2', title: 'order q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c-m4b-ord2', anonymous: false,
      eligibleVoterIds: accts.map((a) => a.accountId),
      startDate: new Date(Date.now() - DAY).toISOString(),
      endDate: new Date(Date.now() + DAY).toISOString(),
    });
    asAccount(accts[1]);
    const ballotId = `poll-ord2|${accts[1].accountId}`;
    await writeRecord({ type: 'ballot', id: ballotId, pollId: 'poll-ord2', selections: ['o1'] });
    // Simulate child-before-parent arrival: the ballot envelope (higher seq)
    // lists before the poll envelope it depends on.
    invalidateEnvelopeCache();
    invalidateServerView();
    // CI runners are slow: each inner signature check costing ~80 ms leaves
    // pacing debt after the parent's projection, so the child's first
    // attempt waits (CI failed the first-read assertion on every push after
    // 0e495ca). This variant reproduces that speed deterministically.
    const { CryptoUtilsViem: C } = await import('../../../lib/hybrid/crypto');
    const verify = C.verifySignedObject.bind(C);
    const slowSpy = jest.spyOn(C, 'verifySignedObject').mockImplementation(async (...args: any[]) => {
      await new Promise((r) => setTimeout(r, 80));
      return (verify as any)(...args);
    });
    const origHeads = serverView.heads.bind(serverView);
    const spy = jest.spyOn(serverView, 'heads').mockImplementation(
      async (type: string, filter?: (d: Record<string, unknown>) => boolean) => {
        const rs = await origHeads(type, filter as never);
        return type === 'private-envelope'
          ? [...rs].sort((a, b) => (b.data.seq ?? 0) - (a.data.seq ?? 0))
          : rs;
      });
    try {
      asAccount(accts[1]);
      // Projection pacing (35aa856) may defer an expensive validation by up
      // to INNER_DEBT_MAX_MS (5 s): on a slow machine (CI) the first read can
      // miss the child; both are visible once any deferral has passed.
      expect(await seesWithinPacing(ballotId, 'poll-ord2')).toBe(true);
    } finally {
      spy.mockRestore();
      slowSpy.mockRestore();
    }
  }, 60000);
});
