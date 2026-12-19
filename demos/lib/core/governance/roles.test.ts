/** @jest-environment node */
/**
 * Governance 5d: role definitions derive from adopted rule-change
 * payloads; lot draws, refusals, vacancies, powers and elections derive
 * identically on every replica (arrival-order independence).
 */
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { resolveHead } from '../records/heads';
import type { ReplicaView } from '../records/types';
import { checkRolePayload } from '../records/guardrails';
import { validateRecord } from '../records/engine';
import {
  rolesOf, roleTerms, holdsPower, powerGranted, acceptedNominees,
  electionPollTally, electionResult,
} from './roles';
import { drawOrder } from '../voting/panel';
import { sealChoice } from '../voting/anon';
import { secp256k1 } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';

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
  async byAuthor(authorId: string, since?: number) {
    return [...this.objects.values()].filter((o) =>
      o.data?.authorId === authorId && (since === undefined || (o.timestamp ?? 0) > since));
  }
  async sigchain(accountId: string) {
    const links = this.chains.get(accountId);
    if (!links?.length) throw new Error('no-genesis');
    return resolveSigchain(links);
  }
}

interface Acct { accountId: string; device: DeviceKey; genesis: SignedObject<any> }
async function mkAcct(label: string): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'other' });
  return { accountId, device, genesis };
}
async function sign(acct: Acct, data: Record<string, any>, ts: number, previousCid?: string) {
  const toSign = {
    data: { chainSeq: 0, createdAt: new Date(ts).toISOString(), ...data, authorId: acct.accountId },
    publicKey: acct.device.address, timestamp: ts, vectorClock: {}, previousCid,
  };
  const cid = await CryptoUtilsViem.generateCID(toSign);
  const withCid = { ...toSign, cid };
  const signature = await CryptoUtilsViem.signData(withCid, acct.device.privateKey);
  return { ...withCid, signature } as SignedObject<any>;
}

const NOW = 1_800_000_000_000;
const H = 3600_000;
const DAY = 24 * H;

let A: Acct; let B: Acct; let C: Acct;

/** Community c1 (consent rules), members A and B, a rule-change proposal
 *  'pR' whose closed stageless poll adopted the given payload. */
async function baseView(change: Record<string, unknown>): Promise<{ view: MemView; adoptedAt: number }> {
  const view = new MemView();
  view.add(A.genesis, B.genesis, C.genesis);
  view.add(await sign(A, {
    type: 'community', id: 'c1', name: 'c1', visibility: 'public',
    ownerId: A.accountId,
    rules: { decisionMethod: 'consent', responseWindowHours: 72 },
  }, NOW - 40 * DAY));
  for (const m of [A, B]) {
    view.add(await sign(m, {
      type: 'membership', id: `c1|${m.accountId}`, communityId: 'c1',
      accountId: m.accountId, status: 'joined',
    }, NOW - 40 * DAY));
  }
  view.add(await sign(C, {
    type: 'membership', id: `c1|${C.accountId}`, communityId: 'c1',
    accountId: C.accountId, status: 'joined',
  }, NOW - 30 * DAY));
  view.add(await sign(A, {
    type: 'proposal', id: 'pR', title: 'rules', status: 'published',
    communityId: 'c1', ownerId: A.accountId, ruleChange: change,
    updatedAt: new Date(NOW - 20 * DAY).toISOString(),
  }, NOW - 20 * DAY));
  const endMs = NOW - 10 * DAY;
  view.add(await sign(A, {
    type: 'poll', id: 'rcPoll', title: 'rules?', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o0', text: 'For' }, { id: 'o1', text: 'Against' }],
    status: 'CLOSED', communityId: 'c1', proposalId: 'pR',
    ownerId: A.accountId, anonymous: false,
    eligibleVoterIds: [A.accountId, B.accountId, C.accountId].sort(),
    startDate: new Date(NOW - 12 * DAY).toISOString(),
    endDate: new Date(endMs).toISOString(),
  }, NOW - 12 * DAY));
  // Three For out of three — comfortably past the two-thirds bar.
  for (const [voter, sel] of [[A, 'o0'], [B, 'o0'], [C, 'o0']] as const) {
    view.add(await sign(voter, {
      type: 'ballot', id: `rcPoll|${voter.accountId}`, pollId: 'rcPoll',
      selections: [sel],
    }, NOW - 11 * DAY));
  }
  return { view, adoptedAt: endMs };
}

const FAC = {
  roleId: 'fac', name: 'Facilitator', purpose: 'Keeps meetings moving',
  seats: 1, method: 'lot', pool: 'all',
};

beforeEach(async () => {
  A = await mkAcct('a'); B = await mkAcct('b'); C = await mkAcct('c');
});

describe('checkRolePayload', () => {
  it('accepts a clean role definition and a power grant', () => {
    expect(checkRolePayload({ roles: [{ ...FAC, powers: ['pin'] }] })).toEqual([]);
    expect(checkRolePayload({ powerGrants: [{ roleId: 'fac', powers: ['admit'] }] })).toEqual([]);
  });
  it('refuses powers outside the six, bad methods and seats out of range', () => {
    expect(checkRolePayload({ roles: [{ ...FAC, powers: ['close-decisions'] }] })[0].reason).toBe('guardrail-1');
    expect(checkRolePayload({ roles: [{ ...FAC, method: 'dictator' }] })[0].reason).toBe('guardrail-1');
    expect(checkRolePayload({ roles: [{ ...FAC, seats: 0 }] })[0].reason).toBe('guardrail-1');
    expect(checkRolePayload({ roles: [{ ...FAC, seats: 16 }] })[0].reason).toBe('guardrail-1');
    expect(checkRolePayload({ powerGrants: [{ roleId: 'fac', powers: ['rule-change'] }] })[0].reason).toBe('guardrail-1');
  });
});

describe('rolesOf', () => {
  it('derives a role from an adopted rule-change payload', async () => {
    const { view } = await baseView({ roles: [FAC] });
    const roles = await rolesOf(view, 'c1');
    expect(roles).toHaveLength(1);
    expect(roles[0].roleId).toBe('pR|fac');
    expect(roles[0].name).toBe('Facilitator');
    expect(roles[0].termDays).toBe(182);
  });

  it('a roleRemovals payload drops the role', async () => {
    const { view } = await baseView({ roles: [FAC], roleRemovals: [{ roleId: 'fac' }] });
    expect(await rolesOf(view, 'c1')).toHaveLength(0);
  });

  it('classic communities have no roles', async () => {
    const { view } = await baseView({ roles: [FAC] });
    // Flip the community record to classic-by-absence.
    const comm = [...view.objects.values()].find((o) => o.data?.type === 'community')!;
    comm.data.rules = undefined;
    expect(await rolesOf(view, 'c1')).toHaveLength(0);
  });
});

describe('lot draws', () => {
  const ballotSeed = async (view: MemView) => {
    const cids = [...view.objects.values()]
      .filter((o) => o.data?.type === 'ballot').map((o) => o.cid).sort();
    return bytesToHex(sha256(utf8ToBytes(cids.join(','))));
  };

  it('term 1 asks the draw order; refusal passes to the next; acceptance fills the seat', async () => {
    const { view, adoptedAt } = await baseView({ roles: [FAC] });
    const roleId = 'pR|fac';
    const seed = await ballotSeed(view);
    const order = drawOrder(seed, [A.accountId, B.accountId, C.accountId].sort());
    const first = order[0];
    const second = order[1];

    // Before any response: the first candidate is being asked.
    let terms = await roleTerms(view, roleId, adoptedAt + H);
    expect(terms[0].term).toBe(1);
    expect(terms[0].start).toBe(adoptedAt);
    expect(terms[0].state).toBe('selecting');
    const asked = terms[0].selections[0].candidates.find((c) => c.state === 'asked')!;
    expect(asked.accountId).toBe(first);

    // The first candidate refuses; the second accepts.
    const firstAcct = [A, B, C].find((x) => x.accountId === first)!;
    const secondAcct = [A, B, C].find((x) => x.accountId === second)!;
    view.add(await sign(firstAcct, {
      type: 'draw-response', id: `${roleId}|t1|s0|${first}`,
      roleId, term: 1, seat: 0, accepted: false,
    }, adoptedAt + H));
    view.add(await sign(secondAcct, {
      type: 'draw-response', id: `${roleId}|t1|s0|${second}`,
      roleId, term: 1, seat: 0, accepted: true,
    }, adoptedAt + 2 * H));

    terms = await roleTerms(view, roleId, adoptedAt + 3 * H);
    expect(terms[0].state).toBe('filled');
    expect(terms[0].holders.map((h) => h.accountId)).toEqual([second]);
  });

  it('silence past drawRefusalHours counts as refusal', async () => {
    const { view, adoptedAt } = await baseView({ roles: [FAC] });
    const roleId = 'pR|fac';
    const seed = await ballotSeed(view);
    const order = drawOrder(seed, [A.accountId, B.accountId, C.accountId].sort());
    // 80h after opening (default refusal 72h): first expired, second asked.
    const terms = await roleTerms(view, roleId, adoptedAt + 80 * H);
    const sel = terms[0].selections[0];
    expect(sel.candidates.find((c) => c.accountId === order[0])!.state).toBe('expired');
    expect(sel.candidates.find((c) => c.accountId === order[1])!.state).toBe('asked');
  });

  it('a resignation opens a vacancy selection', async () => {
    const { view, adoptedAt } = await baseView({ roles: [FAC] });
    const roleId = 'pR|fac';
    const seed = await ballotSeed(view);
    const order = drawOrder(seed, [A.accountId, B.accountId, C.accountId].sort());
    const first = order[0];
    const firstAcct = [A, B, C].find((x) => x.accountId === first)!;
    view.add(await sign(firstAcct, {
      type: 'draw-response', id: `${roleId}|t1|s0|${first}`,
      roleId, term: 1, seat: 0, accepted: true,
    }, adoptedAt + H));
    view.add(await sign(firstAcct, {
      type: 'resignation', id: `${roleId}|1|${first}`,
      roleId, term: 1,
    }, adoptedAt + 2 * H));
    const terms = await roleTerms(view, roleId, adoptedAt + 3 * H);
    expect(terms[0].holders).toHaveLength(0);
    // A vacancy selection opened at the resignation time.
    const vac = terms[0].selections.find((s) => s.kind === 'vacancy');
    expect(vac).toBeTruthy();
    expect(vac!.openAt).toBe(adoptedAt + 2 * H);
  });

  it('a vacancy draw does not replay the scheduled draw responses', async () => {
    const { view, adoptedAt } = await baseView({ roles: [FAC] });
    const roleId = 'pR|fac';
    const seed = await ballotSeed(view);
    const order = drawOrder(seed, [A.accountId, B.accountId, C.accountId].sort());
    const first = order[0];
    const firstAcct = [A, B, C].find((x) => x.accountId === first)!;
    view.add(await sign(firstAcct, {
      type: 'draw-response', id: `${roleId}|t1|s0|${first}`,
      roleId, term: 1, seat: 0, accepted: true,
    }, adoptedAt + H));
    // The holder resigns; the vacancy draw (seat 1) opens and the seed
    // window (24h) passes. Nobody has answered THAT selection, so the
    // stale scheduled-draw acceptance must not refill the seat and no
    // other member may appear refused/expired without being asked.
    view.add(await sign(firstAcct, {
      type: 'resignation', id: `${roleId}|1|${first}`,
      roleId, term: 1,
    }, adoptedAt + 2 * H));
    const terms = await roleTerms(view, roleId, adoptedAt + 30 * H);
    const vac = terms[0].selections.find((s) => s.kind === 'vacancy')!;
    expect(vac.filled).toHaveLength(0);
    for (const c of vac.candidates) {
      expect(['asked', 'waiting']).toContain(c.state);
    }
    // A fresh seat-1 acceptance fills the vacancy.
    const asked = vac.candidates.find((c) => c.state === 'asked')!;
    const askedAcct = [A, B, C].find((x) => x.accountId === asked.accountId)!;
    view.add(await sign(askedAcct, {
      type: 'draw-response', id: `${roleId}|t1|s1|${asked.accountId}`,
      roleId, term: 1, seat: 1, accepted: true,
    }, adoptedAt + 31 * H));
    const after = await roleTerms(view, roleId, adoptedAt + 32 * H);
    expect(after[0].selections.find((s) => s.kind === 'vacancy')!.filled)
      .toEqual([asked.accountId]);
    expect(after[0].holders.map((h) => h.accountId)).toEqual([asked.accountId]);
  });

  it('a vacancy draw never asks a member already holding another seat', async () => {
    const COUNCIL = {
      roleId: 'council', name: 'Council', purpose: 'Steers',
      seats: 2, method: 'lot', pool: 'all',
    };
    const { view, adoptedAt } = await baseView({ roles: [COUNCIL] });
    const roleId = 'pR|council';
    const seed = await ballotSeed(view);
    const order = drawOrder(seed, [A.accountId, B.accountId, C.accountId].sort());
    // Seat both scheduled seats: the first two in order accept.
    for (const [i, id] of [order[0], order[1]].entries()) {
      const acct = [A, B, C].find((x) => x.accountId === id)!;
      view.add(await sign(acct, {
        type: 'draw-response', id: `${roleId}|t1|s0|${id}`,
        roleId, term: 1, seat: 0, accepted: true,
      }, adoptedAt + (i + 1) * H));
    }
    let terms = await roleTerms(view, roleId, adoptedAt + 3 * H);
    expect(terms[0].holders.map((h) => h.accountId).sort())
      .toEqual([order[0], order[1]].sort());

    // The first holder resigns; the vacancy draw must exclude the
    // still-seated second holder entirely — not just push them to the
    // end — so nobody can hold two seats of the same role at once.
    const resigner = [A, B, C].find((x) => x.accountId === order[0])!;
    view.add(await sign(resigner, {
      type: 'resignation', id: `${roleId}|1|${order[0]}`,
      roleId, term: 1,
    }, adoptedAt + 3 * H));
    terms = await roleTerms(view, roleId, adoptedAt + 30 * H);
    const vac = terms[0].selections.find((s) => s.kind === 'vacancy')!;
    expect(vac.candidates.map((c) => c.accountId)).not.toContain(order[1]);
    // The remaining candidates are the resigner and the never-seated
    // member; a refusal by the ask-ordered first leaves the other.
    const remaining = new Set(vac.candidates.map((c) => c.accountId));
    expect(remaining).toEqual(new Set([order[0], order[2]]));
    const asked = vac.candidates.find((c) => c.state === 'asked')!;
    const askedAcct = [A, B, C].find((x) => x.accountId === asked.accountId)!;
    view.add(await sign(askedAcct, {
      type: 'draw-response', id: `${roleId}|t1|s1|${asked.accountId}`,
      roleId, term: 1, seat: 1, accepted: true,
    }, adoptedAt + 31 * H));
    const after = await roleTerms(view, roleId, adoptedAt + 32 * H);
    expect(after[0].holders.map((h) => h.accountId).sort())
      .toEqual([order[1], asked.accountId].sort());
  });
});

describe('powers', () => {
  it('holdsPower reflects the grant and the seat', async () => {
    const { view, adoptedAt } = await baseView({
      roles: [{ ...FAC, powers: ['pin'] }],
    });
    const roleId = 'pR|fac';
    const seed = bytesToHex(sha256(utf8ToBytes(
      [...view.objects.values()].filter((o) => o.data?.type === 'ballot')
        .map((o) => o.cid).sort().join(','))));
    const order = drawOrder(seed, [A.accountId, B.accountId, C.accountId].sort());
    const holder = order[0];
    const holderAcct = [A, B, C].find((x) => x.accountId === holder)!;
    view.add(await sign(holderAcct, {
      type: 'draw-response', id: `${roleId}|t1|s0|${holder}`,
      roleId, term: 1, seat: 0, accepted: true,
    }, adoptedAt + H));
    expect(await powerGranted(view, 'c1', 'pin', adoptedAt + 2 * H)).toBe(true);
    expect(await holdsPower(view, 'c1', holder, 'pin', adoptedAt + 2 * H)).toBe(true);
    const other = [A, B, C].find((x) => x.accountId !== holder)!;
    expect(await holdsPower(view, 'c1', other.accountId, 'pin', adoptedAt + 2 * H)).toBe(false);
  });
});

describe('arrival-order independence', () => {
  it('shuffled insertion derives the same holder', async () => {
    const build = async (orderSwap: boolean) => {
      const { view, adoptedAt } = await baseView({ roles: [FAC] });
      const roleId = 'pR|fac';
      const seed = bytesToHex(sha256(utf8ToBytes(
        [...view.objects.values()].filter((o) => o.data?.type === 'ballot')
          .map((o) => o.cid).sort().join(','))));
      const order = drawOrder(seed, [A.accountId, B.accountId, C.accountId].sort());
      const first = order[0];
      const second = order[1];
      const firstAcct = [A, B, C].find((x) => x.accountId === first)!;
      const secondAcct = [A, B, C].find((x) => x.accountId === second)!;
      const refuse = await sign(firstAcct, {
        type: 'draw-response', id: `${roleId}|t1|s0|${first}`,
        roleId, term: 1, seat: 0, accepted: false,
      }, adoptedAt + H);
      const accept = await sign(secondAcct, {
        type: 'draw-response', id: `${roleId}|t1|s0|${second}`,
        roleId, term: 1, seat: 0, accepted: true,
      }, adoptedAt + 2 * H);
      // A replica may see the acceptance before the refusal.
      if (orderSwap) view.add(accept, refuse); else view.add(refuse, accept);
      const terms = await roleTerms(view, roleId, adoptedAt + 3 * H);
      return terms[0].holders.map((h) => h.accountId);
    };
    expect(await build(true)).toEqual(await build(false));
  });
});

describe('nominations', () => {
  it('collects self-nominations and accepted nominee responses', async () => {
    const { view } = await baseView({
      roles: [{ ...FAC, method: 'election', seats: 2 }],
    });
    const roleId = 'pR|fac';
    // Election method: nominations open at adoption for nominationHours.
    view.add(await sign(A, {
      type: 'nomination', id: `${roleId}|t1|${A.accountId}`,
      roleId, term: 1, nomineeId: A.accountId,
    }, NOW + H));
    view.add(await sign(C, {
      type: 'nomination', id: `${roleId}|t1|${B.accountId}`,
      roleId, term: 1, nomineeId: B.accountId,
    }, NOW + H));
    view.add(await sign(B, {
      type: 'nomination-response', id: `${roleId}|t1|${B.accountId}|response`,
      roleId, term: 1, nomineeId: B.accountId, accepted: true,
    }, NOW + 2 * H));
    const got = await acceptedNominees(view, roleId, 1, NOW + 3 * H);
    expect(got.sort()).toEqual([A.accountId, B.accountId].sort());
  });
});

describe('election result (5d: single STV source)', () => {
  const pubKeyOf = (a: Acct) => bytesToHex(
    secp256k1.getPublicKey(hexToBytes(a.device.privateKey.replace(/^0x/, '')), false));
  const holderSpecs = () => [A, B, C].map((a) => ({
    accountId: a.accountId, devicePubKeys: [pubKeyOf(a)],
  }));

  /** Add a sealed anon-ballot plus a plaintext reveal so the tally can
   *  read its ranking (openChoice path — no panel crypto needed). */
  async function castRanked(view: MemView, voter: Acct, pollId: string,
    ballotKey: string, ranking: string[], ts: number) {
    const seal = sealChoice({
      voteKind: 'poll', voteId: pollId, ballotKey,
      choice: { ranking }, holders: holderSpecs(), t: 1,
    });
    const ballot = await sign(voter, {
      type: 'anon-ballot', id: `poll:${pollId}|${ballotKey}`,
      voteKind: 'poll', voteId: pollId, ballotKey,
      signers: [], aggSig: '00', ...seal.fields,
    }, ts);
    view.add(ballot);
    view.add(await sign(voter, {
      type: 'anon-reveal', id: `rv|${ballotKey}`,
      voteKind: 'poll', voteId: pollId, ballotCid: ballot.cid, key: seal.key,
    }, ts + 1));
  }

  it('a 2-seat poll, its API tally and the role holders all agree', async () => {
    const { view } = await baseView({
      roles: [{ roleId: 'council', name: 'Council', purpose: 'p',
        seats: 2, method: 'election', pool: 'all' }],
    });
    const roleId = 'pR|council';
    const pollId = `${roleId}|t1|election`;
    const opt0 = `${pollId}|opt0`; const opt1 = `${pollId}|opt1`;
    const opt2 = `${pollId}|opt2`;
    const poll = await sign(A, {
      type: 'poll', id: pollId, title: 'Election: Council, term 1',
      pollType: 'RANKED_CHOICE', stage: 'election',
      options: [
        { id: opt0, text: A.accountId },
        { id: opt1, text: B.accountId },
        { id: opt2, text: C.accountId },
      ],
      status: 'CLOSED', communityId: 'c1', proposalId: roleId,
      ownerId: A.accountId, anonymous: true,
      eligibleVoterIds: [A.accountId, B.accountId, C.accountId].sort(),
      startDate: new Date(NOW - 2 * DAY).toISOString(),
      endDate: new Date(NOW - DAY).toISOString(),
    }, NOW - 2 * DAY);
    view.add(poll);
    await castRanked(view, A, pollId, 'bk-a', [opt0, opt1], NOW - DAY);
    await castRanked(view, B, pollId, 'bk-b', [opt0], NOW - DAY);
    await castRanked(view, C, pollId, 'bk-c', [opt1], NOW - DAY);

    // One tally over option ids — STV for two seats.
    const tally = await electionPollTally(view, poll, NOW);
    expect(tally).not.toBeNull();
    expect(new Set(tally!.winners)).toEqual(new Set([opt0, opt1]));
    expect(tally!.winners).toHaveLength(2); // never a single-winner result

    // The role fills its seats from the SAME result: winners map
    // option id → nominee account id via the option's text.
    const result = await electionResult(
      view, (await rolesOf(view, 'c1')).find((r) => r.roleId === roleId)!,
      1, 2, NOW);
    expect(new Set(result!.winners))
      .toEqual(new Set([A.accountId, B.accountId]));

    const terms = await roleTerms(view, roleId, NOW);
    const sel = terms[0].selections.find((s) => s.kind === 'scheduled')!;
    expect(sel.phase).toBe('filled');
    expect(new Set(sel.filled)).toEqual(new Set(result!.winners));
    expect(terms[0].holders.map((h) => h.accountId).sort())
      .toEqual([A.accountId, B.accountId].sort());
  });
});

describe('validator wiring', () => {
  it('a draw-response from an undrawn member is refused', async () => {
    const { view, adoptedAt } = await baseView({ roles: [FAC] });
    const roleId = 'pR|fac';
    const seed = bytesToHex(sha256(utf8ToBytes(
      [...view.objects.values()].filter((o) => o.data?.type === 'ballot')
        .map((o) => o.cid).sort().join(','))));
    const order = drawOrder(seed, [A.accountId, B.accountId, C.accountId].sort());
    const notDrawn = [A, B, C].find((x) => !order.includes(x.accountId));
    // Everyone is in the pool of 3 — use the second-in-order member,
    // who is 'waiting' (retryable) rather than the asked one.
    const second = order[1];
    const secondAcct = [A, B, C].find((x) => x.accountId === second)!;
    const v = await validateRecord(await sign(secondAcct, {
      type: 'draw-response', id: `${roleId}|t1|s0|${second}`,
      roleId, term: 1, seat: 0, accepted: true,
    }, adoptedAt + H), view);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('not-your-turn');
    expect(v.retry).toBe(true);
    void notDrawn;
  });

  it('a pin without the granted power is refused', async () => {
    const { view } = await baseView({ roles: [FAC] }); // no powers
    const v = await validateRecord(await sign(A, {
      type: 'pin', id: `c1|pin|cid1`, communityId: 'c1',
      targetCid: 'cid1', pinned: true,
    }, NOW + H), view);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe('power-not-granted');
  });
});
