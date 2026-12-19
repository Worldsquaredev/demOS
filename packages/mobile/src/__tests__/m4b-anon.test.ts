/**
 * M4b-2 mobile proof: the VENDORED engine (what Metro actually bundles)
 * accepts a happy-path anonymous ballot and rejects one carrying
 * authorId. Exercises the same code the Hermes build runs — vendored
 * core/voting + core/records + hybrid/crypto, no app code.
 */
import { bls12_381 } from '@noble/curves/bls12-381';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { CryptoUtilsViem } from '../vendor/hybrid/crypto';
import { privateKeyToAccount } from 'viem/accounts';
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { validateRecord } from '../vendor/core/records/engine';
import { resolveHead } from '../vendor/core/records/heads';
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../vendor/core/identity';
import {
  votePanel, newBallotKey, sealChoice, anonTally,
} from '../vendor/core/voting/anon';
import {
  panelKeygen, blind, signBlinded, unblind, tokenMessage,
} from '../vendor/core/voting/blind';

/* ---------------- in-memory ReplicaView ---------------- */
class MemView {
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
  async head(type: string, id: string) { return resolveHead(await this.versions(type, id)).head; }
  async heads(type: string, filter?: (d: any) => boolean) {
    const ids = new Set([...this.objects.values()].filter((o) => o.data?.type === type).map((o) => o.data.id));
    const out: SignedObject<any>[] = [];
    for (const id of ids) {
      const h = await this.head(type, id);
      if (h && (!filter || filter(h.data))) out.push(h);
    }
    return out;
  }
  async byAuthor(authorId: string, since?: number) {
    return [...this.objects.values()].filter((o) =>
      o.data?.authorId === authorId && (since === undefined || (o.timestamp ?? 0) > since));
  }
  async sigchain(accountId: string) {
    const links = this.chains.get(accountId);
    if (!links?.length) {
      const { SigchainError } = await import('../vendor/core/identity');
      throw new SigchainError('no-genesis');
    }
    return resolveSigchain(links);
  }
}

interface Acct { accountId: string; device: DeviceKey; links: SignedObject<SigchainLinkData>[] }
async function mkAcct(label: string): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'other' });
  return { accountId, device, links: [genesis] };
}

const DAY = 86400000;
const NOW = 1_800_000_000_000;
const START = NOW - DAY;
const END = NOW + DAY;

async function sign(acct: Acct, data: Record<string, any>, ts = NOW) {
  const toSign = {
    data: { chainSeq: 0, createdAt: new Date(ts).toISOString(), ...data, authorId: acct.accountId },
    publicKey: acct.device.address, timestamp: ts, vectorClock: {}, previousCid: undefined,
  };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const signature = await CryptoUtilsViem.signData({ ...toSign, cid }, acct.device.privateKey);
  return { ...toSign, cid, signature } as SignedObject<any>;
}

async function signAnon(data: Record<string, any>, privateKey: string, ts = NOW) {
  const publicKey = privateKeyToAccount(privateKey as `0x${string}`).address.toLowerCase();
  const toSign = { data, publicKey, timestamp: ts, vectorClock: {}, previousCid: undefined };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const signature = await CryptoUtilsViem.signData({ ...toSign, cid }, privateKey);
  return { ...toSign, cid, signature } as SignedObject<any>;
}

let view: MemView;
let accts: Acct[];
let panel: { pool: string[]; shareholders: string[]; t: number };
const blsKeys = new Map<string, { sk: Uint8Array; pk: string; pop: string }>();

async function putOk(o: SignedObject<any>) {
  expect(await validateRecord(o, view as any)).toEqual({ ok: true });
  view.add(o);
}

beforeAll(async () => {
  view = new MemView();
  accts = [];
  for (const l of ['a', 'b', 'c', 'd', 'e', 'f']) accts.push(await mkAcct(l));
  for (const a of accts) view.add(...a.links);
  const owner = accts[0];
  const pub = await sign(owner, {
    type: 'poll', id: 'poll-m', title: 'q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'PUBLISHED', anonymous: true,
    eligibleVoterIds: accts.map((a) => a.accountId),
    startDate: new Date(START).toISOString(), endDate: new Date(END).toISOString(),
  });
  view.add(pub);
  const p = await votePanel(view as any, 'poll', 'poll-m');
  if (!p) throw new Error('no panel');
  panel = p;
  for (const id of p.pool) {
    const acct = accts.find((a) => a.accountId === id)!;
    const k = panelKeygen();
    blsKeys.set(id, k);
    await putOk(await sign(acct, {
      type: 'panel-key', id: `poll:poll-m|${id}`,
      voteKind: 'poll', voteId: 'poll-m', blsPk: k.pk, pop: k.pop,
    }));
  }
}, 120000);

async function mintBallot(voter: Acct) {

  const { privateKey, ballotKey } = newBallotKey();
  const msg = tokenMessage('poll-m', ballotKey);
  const { blinded, r } = blind(msg);
  const blindSigs: string[] = [];
  for (const s of panel.pool.slice(0, panel.t)) {
    const reqId = `poll:poll-m|${voter.accountId}|${s}`;
    await putOk(await sign(voter, {
      type: 'token-request', id: reqId, voteKind: 'poll', voteId: 'poll-m',
      voterId: voter.accountId, panelId: s, blinded,
    }));
    const issuer = accts.find((a) => a.accountId === s)!;
    const blindSig = signBlinded(blsKeys.get(s)!.sk, blinded);
    await putOk(await sign(issuer, {
      type: 'token-issue', id: reqId, voteKind: 'poll', voteId: 'poll-m',
      voterId: voter.accountId, blindSig,
    }));
    blindSigs.push(blindSig);
  }
  const sigs = blindSigs.map((s) => unblind(s, r));
  const aggSig = bytesToHex(bls12_381.aggregateShortSignatures(sigs.map((x) => hexToBytes(x))));
  const holders = panel.shareholders.map((id) => ({
    accountId: id,
    devicePubKeys: [bytesToHex(secp256k1.getPublicKey(
      hexToBytes(accts.find((a) => a.accountId === id)!.device.privateKey.replace(/^0x/, '')), false))],
  }));
  const seal = sealChoice({
    voteKind: 'poll', voteId: 'poll-m', ballotKey,
    choice: { selections: ['o1'] }, holders, t: panel.t,
  });
  const data = {
    type: 'anon-ballot', id: `poll:poll-m|${ballotKey}`,
    voteKind: 'poll', voteId: 'poll-m', ballotKey,
    signers: panel.pool.slice(0, panel.t), aggSig, ...seal.fields,
  };
  return { data, privateKey };
}

describe('vendored engine — M4b anonymous ballot', () => {
  it('accepts a happy-path anon-ballot and tallies it', async () => {
    const { data, privateKey } = await mintBallot(accts[1]);
    await putOk(await signAnon(data, privateKey));
    const tally = await anonTally(view as any, 'poll', 'poll-m', NOW);
    expect(tally.ballots).toBe(1);
    expect(tally.issued).toBe(1);
  }, 60000);

  it('rejects an anon-ballot carrying authorId', async () => {
    const { data, privateKey } = await mintBallot(accts[2]);
    const forged = await signAnon({ ...data, authorId: accts[2].accountId }, privateKey);
    const v = await validateRecord(forged, view as any);
    expect(v.ok ? 'OK' : v.reason).toBe('anon-authored');
  }, 60000);
});
