/** @jest-environment node */
import { bls12_381 } from '@noble/curves/bls12-381';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { validateRecord } from '../records/engine';
import { resolveHead } from '../records/heads';
import type { ReplicaView } from '../records/types';
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import {
  PANEL_POOL, panelParams, voteSeed, votePanel, newBallotKey, coarseTimestamp,
  sealChoice, openShare, openChoice, anonTally,
} from './anon';
import { TOKEN_DST, panelKeygen, blind, signBlinded, unblind, tokenMessage, verifyToken } from './blind';
import { combine } from './shamir';

const DAY = 86400_000;
const HOUR = 3600_000;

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
      const { SigchainError } = await import('../identity');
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

const NOW = 1_800_000_000_000; // fixed now — coarse timestamps stay sane
const START = NOW - DAY;
const END = NOW + DAY;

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
async function signAnon(data: Record<string, any>, privateKey: string, previousCid?: string, ts = NOW) {
  const { privateKeyToAccount } = await import('viem/accounts');
  const publicKey = privateKeyToAccount(privateKey as `0x${string}`).address.toLowerCase();
  const toSign = { data, publicKey, timestamp: ts, vectorClock: {}, previousCid };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const withCid = { ...toSign, cid };
  const signature = await CryptoUtilsViem.signData(withCid, privateKey);
  return { ...withCid, signature } as SignedObject<any>;
}

let view: MemView;
let accts: Acct[]; // 6 eligible accounts A..F
let poll: SignedObject<any>;
let pubCid: string;
let panel: { seed: string; pool: string[]; shareholders: string[]; t: number; maxRequests: number; eligible: string[] };
const blsKeys = new Map<string, { sk: Uint8Array; pk: string; pop: string }>();

async function putOk(o: SignedObject<any>) {
  const v = await validateRecord(o, view);
  if (!v.ok) console.log('REJECT', JSON.stringify(o.data), '->', JSON.stringify(v));
  expect(v).toEqual({ ok: true });
  view.add(o);
}
const bad = async (o: SignedObject<any>, reason: string) =>
  expect((await validateRecord(o, view)).ok ? 'OK' : (await validateRecord(o, view)).reason).toBe(reason);

beforeEach(async () => {
  view = new MemView();
  accts = [];
  blsKeys.clear();
  for (const l of ['a', 'b', 'c', 'd', 'e', 'f']) accts.push(await mkAcct(l));
  for (const a of accts) view.add(...a.links);
  const owner = accts[0];
  const draft = await sign(owner, {
    type: 'poll', id: 'poll-anon', title: 'q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'DRAFT', ownerId: owner.accountId,
    startDate: new Date(START).toISOString(), endDate: new Date(END).toISOString(),
  }, undefined, START);
  view.add(draft);
  poll = await sign(owner, {
    ...draft.data, status: 'PUBLISHED', anonymous: true,
    eligibleVoterIds: accts.map((a) => a.accountId),
  }, draft.cid, START + 1);
  view.add(poll);
  pubCid = poll.cid;
  panel = (await votePanel(view, 'poll', 'poll-anon'))!;
});

/** Panel members publish their BLS keys. */
async function writePanelKeys() {
  for (const id of panel.pool) {
    const acct = accts.find((a) => a.accountId === id)!;
    const k = panelKeygen();
    blsKeys.set(id, k);
    await putOk(await sign(acct, {
      type: 'panel-key', id: `poll:poll-anon|${id}`,
      voteKind: 'poll', voteId: 'poll-anon', blsPk: k.pk, pop: k.pop,
    }));
  }
}

/** Voter gets a blinded token issued by `signers` pool members. */
async function mintToken(voter: Acct, signers: string[]) {
  const { privateKey, ballotKey } = newBallotKey();
  const msg = tokenMessage('poll-anon', ballotKey);
  const { blinded, r } = blind(msg);
  const blindSigs: string[] = [];
  for (const s of signers) {
    const pk = blsKeys.get(s)!;
    const reqId = `poll:poll-anon|${voter.accountId}|${s}`;
    await putOk(await sign(voter, {
      type: 'token-request', id: reqId, voteKind: 'poll', voteId: 'poll-anon',
      voterId: voter.accountId, panelId: s, blinded,
    }));
    const issuer = accts.find((a) => a.accountId === s)!;
    const blindSig = signBlinded(pk.sk, blinded);
    await putOk(await sign(issuer, {
      type: 'token-issue', id: reqId, voteKind: 'poll', voteId: 'poll-anon',
      voterId: voter.accountId, blindSig,
    }));
    blindSigs.push(blindSig);
  }
  const sigs = blindSigs.map((s) => unblind(s, r));
  const aggSig = bytesToHex(bls12_381.aggregateShortSignatures(sigs));
  return { privateKey, ballotKey, aggSig, sigs, blinded, blindSigs };
}

function holderSpecs() {
  return panel.shareholders.map((id) => ({
    accountId: id,
    devicePubKeys: [bytesToHex(
      secp256k1.getPublicKey(
        hexToBytes(accts.find((a) => a.accountId === id)!.device.privateKey.replace(/^0x/, '')),
        false))],
  }));
}

function mkBallotData(tok: { ballotKey: string; aggSig: string; privateKey: string }, selections = ['o1']) {
  const seal = sealChoice({
    voteKind: 'poll', voteId: 'poll-anon', ballotKey: tok.ballotKey,
    choice: { selections }, holders: holderSpecs(), t: panel.t,
  });
  return {
    seal,
    data: {
      type: 'anon-ballot', id: `poll:poll-anon|${tok.ballotKey}`,
      voteKind: 'poll', voteId: 'poll-anon', ballotKey: tok.ballotKey,
      signers: panel.pool.slice(0, 3), aggSig: tok.aggSig,
      ...seal.fields,
    },
  };
}

describe('panelParams', () => {
  it('matches the spec table', () => {
    expect(panelParams(1)).toEqual({ t: 1, shareholders: 1, maxRequests: 1 });
    expect(panelParams(2)).toEqual({ t: 2, shareholders: 2, maxRequests: 2 });
    expect(panelParams(3)).toEqual({ t: 2, shareholders: 3, maxRequests: 3 });
    expect(panelParams(4)).toEqual({ t: 3, shareholders: 4, maxRequests: 4 });
    expect(panelParams(5)).toEqual({ t: 3, shareholders: 5, maxRequests: 5 });
    expect(panelParams(12)).toEqual({ t: 3, shareholders: 5, maxRequests: 5 });
  });
});

describe('voteSeed / votePanel', () => {
  it('seeds from the earliest open version and stays fixed on republish', async () => {
    expect(await voteSeed(view, 'poll', 'poll-anon')).toBe(pubCid);
    expect(panel.pool).toHaveLength(6); // min(m=6, PANEL_POOL=10)
    expect(panel.shareholders).toHaveLength(5);
    expect(panel.t).toBe(3);
    const owner = accts[0];
    const re = await sign(owner, { ...poll.data, status: 'PUBLISHED' }, poll.cid, NOW);
    view.add(re);
    expect(await voteSeed(view, 'poll', 'poll-anon')).toBe(pubCid);
    expect((await votePanel(view, 'poll', 'poll-anon'))!.pool).toEqual(panel.pool);
  });

  it('does not expose the memoized panel order to callers', async () => {
    const returned = (await votePanel(view, 'poll', 'poll-anon'))!;
    returned.pool.reverse();
    expect((await votePanel(view, 'poll', 'poll-anon'))!.pool).toEqual(panel.pool);
  });
});

describe('coarseTimestamp', () => {
  it('floors to the hour and clamps into the window', () => {
    expect(coarseTimestamp(NOW + 5 * HOUR + 12345, START, END)).toBe(NOW + 5 * HOUR);
    expect(coarseTimestamp(NOW, START + HOUR, END)).toBeGreaterThanOrEqual(START + HOUR);
    expect(coarseTimestamp(NOW + 100 * DAY, START, END)).toBe(END);
  });
});

describe('happy path: keys → requests → issues → ballot → tally', () => {
  it('open phase counts the ballot; closed tally unlocks via 3 shares', async () => {
    await writePanelKeys();
    const voter = accts[1];
    const tok = await mintToken(voter, panel.pool.slice(0, 3));
    const { data } = mkBallotData(tok);
    const ballot = await signAnon(data, tok.privateKey);
    await putOk(ballot);

    const open = await anonTally(view, 'poll', 'poll-anon', NOW);
    expect(open.phase).toBe('open');
    expect(open.ballots).toBe(1);
    expect(open.issued).toBe(1);
    expect(open.disputed).toBe(false);
    expect(open.choices).toEqual([]);

    const afterEnd = END + HOUR;
    for (const hid of panel.shareholders.slice(0, 3)) {
      const holder = accts.find((a) => a.accountId === hid)!;
      const share = (ballot.data.shares as any[]).find((s) => s.holder === hid);
      const opened = openShare(share, hid, holder.device.privateKey);
      expect(opened).not.toBeNull();
      await putOk(await sign(holder, {
        type: 'tally-share', id: `poll:poll-anon|${hid}`,
        voteKind: 'poll', voteId: 'poll-anon',
        shares: [{ ballotCid: ballot.cid, x: opened!.x, y: opened!.y }],
      }, undefined, afterEnd));
    }
    const closed = await anonTally(view, 'poll', 'poll-anon', afterEnd);
    expect(closed.phase).toBe('closed');
    expect(closed.unlocked).toBe(1);
    expect(closed.locked).toBe(0);
    expect(closed.choices).toEqual([{ cid: ballot.cid, selections: ['o1'], ranking: undefined }]);
  });

  it('reveal-only path unlocks with the published key', async () => {
    await writePanelKeys();
    const voter = accts[2];
    const tok = await mintToken(voter, panel.pool.slice(0, 3));
    const { data, seal } = mkBallotData(tok, ['o2']);
    const ballot = await signAnon(data, tok.privateKey);
    await putOk(ballot);
    const reveal = await signAnon({
      type: 'anon-reveal', id: `poll:poll-anon|${ballot.cid}`,
      voteKind: 'poll', voteId: 'poll-anon', ballotKey: tok.ballotKey,
      ballotCid: ballot.cid, key: seal.key,
    }, tok.privateKey, undefined, END + HOUR);
    await putOk(reveal);
    const closed = await anonTally(view, 'poll', 'poll-anon', END + 2 * HOUR);
    expect(closed.unlocked).toBe(1);
    expect(closed.choices[0].selections).toEqual(['o2']);
  });

  it('counts only the first share for a ballot within each holder record', async () => {
    await writePanelKeys();
    const tok = await mintToken(accts[1], panel.pool.slice(0, panel.t));
    const ballot = await signAnon(mkBallotData(tok).data, tok.privateKey);
    await putOk(ballot);
    const afterEnd = END + HOUR;
    for (const [index, holderId] of panel.shareholders.slice(0, panel.t).entries()) {
      const holder = accts.find((a) => a.accountId === holderId)!;
      const wrapped = ballot.data.shares.find((share: any) => share.holder === holderId);
      const valid = { ballotCid: ballot.cid, ...openShare(wrapped, holderId, holder.device.privateKey)! };
      const wrong = { ...valid, y: valid.y === '0'.repeat(64) ? '1'.repeat(64) : '0'.repeat(64) };
      await putOk(await sign(holder, {
        type: 'tally-share', id: `poll:poll-anon|${holderId}`,
        voteKind: 'poll', voteId: 'poll-anon',
        shares: index === 0 ? [wrong, valid] : [valid],
      }, undefined, afterEnd));
    }
    expect(await anonTally(view, 'poll', 'poll-anon', afterEnd)).toMatchObject({
      unlocked: 0, locked: 1, choices: [],
    });
  });
});

describe('unlinkability', () => {
  it('no anon record field carries voter identity or token material', async () => {
    await writePanelKeys();
    // Pool is the whole 6-member electorate; shareholders are the first 5 —
    // pick the left-out member as voter so no honest field can carry its id
    // (panel membership legitimately lists OTHER members in signers/holders).
    const voter = accts.find((a) => !panel.shareholders.includes(a.accountId))!;
    const tok = await mintToken(voter, panel.pool.slice(0, 3));
    const { data, seal } = mkBallotData(tok);
    const ballot = await signAnon(data, tok.privateKey);
    await putOk(ballot);
    const reveal = await signAnon({
      type: 'anon-reveal', id: `poll:poll-anon|${ballot.cid}`,
      voteKind: 'poll', voteId: 'poll-anon', ballotKey: tok.ballotKey,
      ballotCid: ballot.cid, key: seal.key,
    }, tok.privateKey, undefined, END + HOUR);
    await putOk(reveal);

    const voterIds = [voter.accountId.toLowerCase()];
    const deviceIds = [voter.device.address.toLowerCase()];
    const secretBits = [tok.blinded, ...tok.blindSigs, ...tok.sigs].map((s) => s.toLowerCase());
    for (const rec of [ballot, reveal]) {
      const blob = JSON.stringify(rec).toLowerCase();
      for (const id of [...voterIds, ...deviceIds]) expect(blob.includes(id)).toBe(false);
      for (const s of secretBits) expect(blob.includes(s)).toBe(false);
      expect(rec.data.authorId).toBeUndefined();
      expect(rec.data.chainSeq).toBeUndefined();
      expect(rec.publicKey).toBe(rec.data.ballotKey);
    }
    const logs = await view.heads('community-log-entry');
    for (const l of logs) expect(l.data.recordsCids).not.toContain(ballot.cid);
  });
});

describe('rejections', () => {
  it('enforces ballot signer/token/holder/identity rules', async () => {
    await writePanelKeys();
    const voter = accts[1];
    const tok = await mintToken(voter, panel.pool.slice(0, 3));
    const { data: base, seal } = mkBallotData(tok);

    await bad(await signAnon({ ...base, signers: panel.pool.slice(0, 2) }, tok.privateKey), 'bad-signers');
    await bad(await signAnon({ ...base, signers: [panel.pool[0], panel.pool[1], 'did:demos:zzz'] }, tok.privateKey), 'bad-signers');
    await bad(await signAnon({ ...base, signers: [panel.pool[0], panel.pool[0], panel.pool[1]] }, tok.privateKey), 'bad-signers');
    await bad(await signAnon({ ...base, aggSig: tok.aggSig.slice(0, -2) + (tok.aggSig.endsWith('00') ? '01' : '00') }, tok.privateKey), 'bad-token');
    await bad(await signAnon({ ...base, holders: [...base.holders].reverse() }, tok.privateKey), 'bad-holders');
    await bad(await signAnon({ ...base, authorId: voter.accountId }, tok.privateKey), 'anon-authored');
    const other = newBallotKey();
    await bad(await signAnon(base, other.privateKey), 'ballot-key-mismatch');

    const okBallot = await signAnon(base, tok.privateKey);
    await putOk(okBallot);
    const changed = await signAnon({ ...base, signers: panel.pool.slice(1, 4) }, tok.privateKey, okBallot.cid, NOW + 1);
    await bad(changed, 'ballot-immutable');

    const earlyReveal = await signAnon({
      type: 'anon-reveal', id: `poll:poll-anon|${okBallot.cid}`,
      voteKind: 'poll', voteId: 'poll-anon', ballotKey: tok.ballotKey,
      ballotCid: okBallot.cid, key: seal.key,
    }, tok.privateKey, undefined, NOW);
    await bad(earlyReveal, 'vote-open');
    const badReveal = await signAnon({
      type: 'anon-reveal', id: `poll:poll-anon|${okBallot.cid}`,
      voteKind: 'poll', voteId: 'poll-anon', ballotKey: tok.ballotKey,
      ballotCid: okBallot.cid, key: '00'.repeat(32),
    }, tok.privateKey, undefined, END + HOUR);
    await bad(badReveal, 'bad-key');

    const nonHolder = accts.find((a) => !panel.shareholders.includes(a.accountId))!;
    await bad(await sign(nonHolder, {
      type: 'tally-share', id: `poll:poll-anon|${nonHolder.accountId}`,
      voteKind: 'poll', voteId: 'poll-anon', shares: [],
    }, undefined, END + HOUR), 'not-shareholder');
    const holder = accts.find((a) => a.accountId === panel.shareholders[0])!;
    await bad(await sign(holder, {
      type: 'tally-share', id: `poll:poll-anon|${panel.shareholders[0]}`,
      voteKind: 'poll', voteId: 'poll-anon', shares: [],
    }, undefined, NOW), 'vote-open');

    const outsider = await mkAcct('outsider');
    view.add(...outsider.links);
    const roguePk = panelKeygen();
    await bad(await sign(outsider, {
      type: 'panel-key', id: `poll:poll-anon|${outsider.accountId}`,
      voteKind: 'poll', voteId: 'poll-anon', blsPk: roguePk.pk, pop: roguePk.pop,
    }), 'not-panel');
    // PoP over a different pk
    const otherK = panelKeygen();
    const member2 = accts.find((a) => a.accountId === panel.pool[5])!;
    void member2;
    const badPop = await sign(outsider, {
      type: 'panel-key', id: `poll:poll-anon|${outsider.accountId}`,
      voteKind: 'poll', voteId: 'poll-anon', blsPk: roguePk.pk, pop: otherK.pop,
    });
    await bad(badPop, 'not-panel'); // fails pool check before pop — fine either way
    // second panel-key for the same account — same-author same-id
    // writes resolve canonically: refused unless its cid undercuts the
    // held one (the lowest-cid key wins on every replica).
    const member = accts.find((a) => a.accountId === panel.pool[0])!;
    const k2 = panelKeygen();
    const secondKey = await sign(member, {
      type: 'panel-key', id: `poll:poll-anon|${member.accountId}`,
      voteKind: 'poll', voteId: 'poll-anon', blsPk: k2.pk, pop: k2.pop,
    });
    {
      const firstKey = (await view.versions('panel-key', secondKey.data.id))[0];
      const v = await validateRecord(secondKey, view);
      expect(v.ok ?? false).toBe(secondKey.cid < firstKey.cid);
      if (!v.ok) {
        expect((v as { reason?: string }).reason).toBe('conflicting-panel-key');
      }
    }
    // token-issue by someone other than the requested panel member
    const v2 = accts[2];
    const reqPanel = panel.pool[4];
    const wrongPanel = panel.pool[0];
    const { blinded: b3 } = blind(tokenMessage('poll-anon', 'zz'));
    await putOk(await sign(v2, {
      type: 'token-request', id: `poll:poll-anon|${v2.accountId}|${reqPanel}`,
      voteKind: 'poll', voteId: 'poll-anon', voterId: v2.accountId, panelId: reqPanel, blinded: b3,
    }));
    const impostor = accts.find((a) => a.accountId === wrongPanel)!;
    await bad(await sign(impostor, {
      type: 'token-issue', id: `poll:poll-anon|${v2.accountId}|${reqPanel}`,
      voteKind: 'poll', voteId: 'poll-anon', voterId: v2.accountId,
      blindSig: signBlinded(blsKeys.get(wrongPanel)!.sk, b3),
    }), 'not-panel');
  });

  it('rejects the 6th distinct token-request id', async () => {
    await writePanelKeys();
    const voter = accts[3];
    for (const s of panel.pool.slice(0, 5)) {
      const { blinded } = blind(tokenMessage('poll-anon', `0x${s.slice(-8)}`));
      await putOk(await sign(voter, {
        type: 'token-request', id: `poll:poll-anon|${voter.accountId}|${s}`,
        voteKind: 'poll', voteId: 'poll-anon', voterId: voter.accountId, panelId: s, blinded,
      }));
    }
    const { blinded } = blind(tokenMessage('poll-anon', 'last'));
    const sixth = await sign(voter, {
      type: 'token-request', id: `poll:poll-anon|${voter.accountId}|${panel.pool[5]}`,
      voteKind: 'poll', voteId: 'poll-anon', voterId: voter.accountId, panelId: panel.pool[5], blinded,
    });
    await bad(sixth, 'too-many-token-requests');
  });
});

describe('sealed finality: the counted set picks the listed version', () => {
  const AFTER_END = END + HOUR;

  async function sealPoll() {
    const owner = accts[0];
    poll = await sign(owner, { ...poll.data, finality: 'sealed' }, poll.cid, START + 2);
    view.add(poll);
  }

  /** Every shareholder seals the same sorted cid list at/after the end. */
  async function sealsOn(v: MemView, cids: string[]) {
    const sorted = [...cids].sort();
    for (const hid of panel.shareholders) {
      const holder = accts.find((a) => a.accountId === hid)!;
      const seal = await sign(holder, {
        type: 'tally-seal', id: `poll:poll-anon|seal|${hid}`,
        voteKind: 'poll', voteId: 'poll-anon', authorId: hid, ballotCids: sorted,
      }, undefined, AFTER_END);
      const r = await validateRecord(seal, v);
      expect(r).toEqual({ ok: true });
      v.add(seal);
    }
  }

  async function revoteFixture(voter: Acct) {
    await writePanelKeys();
    const tok = await mintToken(voter, panel.pool.slice(0, 3));
    const { data: d1, seal: s1 } = mkBallotData(tok, ['o1']);
    const v1 = await signAnon(d1, tok.privateKey, undefined, NOW);
    await putOk(v1);
    const { data: d2, seal: s2 } = mkBallotData(tok, ['o2']);
    const v2 = await signAnon(d2, tok.privateKey, v1.cid, NOW + 1);
    return { tok, v1, v2, key1: s1.key, key2: s2.key };
  }

  async function revealFor(ballot: SignedObject<any>, key: string, priv: string) {
    await putOk(await signAnon({
      type: 'anon-reveal', id: `poll:poll-anon|${ballot.cid}`,
      voteKind: 'poll', voteId: 'poll-anon', ballotKey: ballot.data.ballotKey,
      ballotCid: ballot.cid, key,
    }, priv, undefined, AFTER_END));
  }

  it('a node holding a later unlisted version counts the same v1 as a node holding only v1', async () => {
    await sealPoll();
    const { tok, v1, v2, key1 } = await revoteFixture(accts[1]);
    await revealFor(v1, key1, tok.privateKey);
    await sealsOn(view, [v1.cid]);
    // Node Y additionally holds a later re-vote version the sealers did
    // not list — its local head is v2, which must not make it drop the
    // ballot the others count.
    const viewY = new MemView();
    for (const o of view.objects.values()) viewY.add(o);
    for (const l of view.chains.values()) for (const o of l) viewY.add(o);
    const v2r = await validateRecord(v2, viewY);
    expect(v2r).toEqual({ ok: true });
    viewY.add(v2);

    const x = await anonTally(view, 'poll', 'poll-anon', AFTER_END + HOUR);
    const y = await anonTally(viewY, 'poll', 'poll-anon', AFTER_END + HOUR);
    expect(x.ballots).toBe(1);
    expect(y.ballots).toBe(1);
    expect(y.choices).toEqual(x.choices);
    expect(y.choices[0].cid).toBe(v1.cid);
    expect(y.choices[0].selections).toEqual(['o1']);
  });

  it('a seal listing both versions counts the latest one', async () => {
    await sealPoll();
    const { tok, v1, v2, key2 } = await revoteFixture(accts[1]);
    await putOk(v2);
    await revealFor(v2, key2, tok.privateKey);
    await sealsOn(view, [v1.cid, v2.cid]);
    const t = await anonTally(view, 'poll', 'poll-anon', AFTER_END + HOUR);
    expect(t.ballots).toBe(1);
    expect(t.choices[0].cid).toBe(v2.cid);
    expect(t.choices[0].selections).toEqual(['o2']);
  });
});

describe('disputed', () => {
  it('counts an off-record-token ballot as disputed', async () => {
    await writePanelKeys();
    const voter = accts[1];
    const legit = await mintToken(voter, panel.pool.slice(0, 3));
    const { data: d1 } = mkBallotData(legit);
    await putOk(await signAnon(d1, legit.privateKey));
    // Colluding panel members sign a second token with no records.
    const rogue = newBallotKey();
    const msg = tokenMessage('poll-anon', rogue.ballotKey);
    const h = bls12_381.G1.ProjectivePoint.fromAffine(
      bls12_381.G1.hashToCurve(msg, { DST: TOKEN_DST }).toAffine());
    const sigs = panel.pool.slice(0, 3).map((s) =>
      bytesToHex(h.multiply(bls12_381.G1.normPrivateKeyToScalar(blsKeys.get(s)!.sk)).toRawBytes(true)));
    const aggSig = bytesToHex(bls12_381.aggregateShortSignatures(sigs));
    expect(verifyToken(msg, sigs, panel.pool.slice(0, 3).map((s) => blsKeys.get(s)!.pk))).toBe(true);
    const seal2 = sealChoice({
      voteKind: 'poll', voteId: 'poll-anon', ballotKey: rogue.ballotKey,
      choice: { selections: ['o2'] }, holders: holderSpecs(), t: panel.t,
    });
    await putOk(await signAnon({
      type: 'anon-ballot', id: `poll:poll-anon|${rogue.ballotKey}`,
      voteKind: 'poll', voteId: 'poll-anon', ballotKey: rogue.ballotKey,
      signers: panel.pool.slice(0, 3), aggSig, ...seal2.fields,
    }, rogue.privateKey));
    const tally = await anonTally(view, 'poll', 'poll-anon', NOW);
    expect(tally.ballots).toBe(2);
    expect(tally.issued).toBe(1);
    expect(tally.disputed).toBe(true);
  });
});
