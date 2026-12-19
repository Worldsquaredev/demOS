/** @jest-environment node */
/**
 * Stage-poll panel determinism: raced versions of one stage poll must
 * derive the identical votePanel on every node — seed from the
 * deterministic poll id + proposal root cid, electorate snapshotted at
 * the previous stage's effective close, never from a stored version.
 */
import { createAccount, resolveSigchain, type SigchainLinkData, type DeviceKey } from '../identity';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { resolveHead } from '../records/heads';
import type { ReplicaView } from '../records/types';
import { stagePollId } from './flow';
import { votePanel, voteSeed, sealChoice, newBallotKey } from '../voting/anon';
import { validateRecord } from '../records/engine';
import { genesisReplacements } from '../records/validators';
import { TOKEN_DST, panelKeygen, blind, signBlinded, unblind, tokenMessage } from '../voting/blind';
import { bls12_381 } from '@noble/curves/bls12-381';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import { sha256 } from '@noble/hashes/sha256';
import { privateKeyToAccount } from 'viem/accounts';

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

interface Acct { accountId: string; device: DeviceKey }
async function mkAcct(label: string) {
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

/** The seed stagePanelInputs derives for rules-run polls: a hash of the
 *  pinned content only — never a cid. Mirrors the pinned set in
 *  voting/anon.ts. */
function stageSeed(pollId: string, eligible: string[],
    options: [string | undefined, string | undefined][], pollType: string) {
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify({
    id: pollId, eligible: [...eligible].sort(), options, pollType, anonymous: true,
  }))));
}
const H = 3600_000;
const DAY = 24 * H;

let A: Acct; let B: Acct; let C: Acct;
let proposalObj: SignedObject<any>;

async function baseView(): Promise<MemView> {
  const view = new MemView();
  view.add(A.genesis, B.genesis, C.genesis);
  view.add(await sign(A, {
    type: 'community', id: 'c1', name: 'c1', visibility: 'public',
    ownerId: A.accountId,
    rules: { decisionMethod: 'consent', responseWindowHours: 72, objectionVoteHours: 48 },
  }, NOW - 40 * DAY));
  for (const m of [A, B]) {
    view.add(await sign(m, {
      type: 'membership', id: `c1|${m.accountId}`, communityId: 'c1',
      accountId: m.accountId, status: 'joined',
    }, NOW - 40 * DAY));
  }
  // C joins AFTER the consent stage's effective close — a raced writer
  // may list C as eligible, but the snapshot at the stage start must not.
  view.add(await sign(C, {
    type: 'membership', id: `c1|${C.accountId}`, communityId: 'c1',
    accountId: C.accountId, status: 'joined',
  }, NOW - 10 * DAY));
  proposalObj = await sign(A, {
    type: 'proposal', id: 'p1', title: 't', status: 'published',
    communityId: 'c1', ownerId: A.accountId, updatedAt: new Date(NOW - DAY).toISOString(),
  }, NOW - DAY);
  view.add(proposalObj);
  // Consent poll that closed at NOW - 30*DAY ... must close BEFORE C's
  // join for the snapshot test: rewrite C joins at NOW-10D, so close
  // the consent poll at NOW - 20*DAY? The consent poll ran during the
  // response window; make its endDate NOW - 20*DAY.
  view.add(await sign(A, {
    type: 'poll', id: stagePollId('p1', 'consent'), title: 'Respond: t',
    pollType: 'CONSENT', stage: 'consent',
    options: [{ id: 'o0', text: 'Consent' }, { id: 'o1', text: 'Object' }],
    status: 'PUBLISHED', communityId: 'c1', proposalId: 'p1',
    ownerId: A.accountId, anonymous: true,
    eligibleVoterIds: [A.accountId, B.accountId].sort(),
    startDate: new Date(NOW - 23 * DAY).toISOString(),
    endDate: new Date(NOW - 20 * DAY).toISOString(),
  }, NOW - 23 * DAY));
  return view;
}

function objectionPoll(writer: Acct, ts: number, eligible: string[]) {
  return sign(writer, {
    type: 'poll', id: stagePollId('p1', 'objection-vote'), title: 'Vote: t',
    pollType: 'SINGLE_CHOICE', stage: 'objection-vote',
    options: [{ id: 'o0', text: 'For' }, { id: 'o1', text: 'Against' }],
    status: 'PUBLISHED', communityId: 'c1', proposalId: 'p1',
    ownerId: writer.accountId, anonymous: true,
    eligibleVoterIds: eligible,
    startDate: new Date(ts).toISOString(),
    endDate: new Date(ts + 48 * H).toISOString(),
  }, ts);
}

beforeEach(async () => {
  A = await mkAcct('a'); B = await mkAcct('b'); C = await mkAcct('c');
});

describe('stage-poll panel determinism', () => {
  it('raced versions give an identical panel and seed', async () => {
    const v1 = await baseView();
    const verA = await objectionPoll(A, NOW - 19 * DAY, [A.accountId, B.accountId]);
    v1.add(verA);
    const p1 = await votePanel(v1, 'poll', stagePollId('p1', 'objection-vote'));

    const v2 = await baseView();
    const verB = await objectionPoll(B, NOW - 18 * DAY, [B.accountId, A.accountId, C.accountId]);
    v2.add(verB);
    const p2 = await votePanel(v2, 'poll', stagePollId('p1', 'objection-vote'));

    const both = await baseView();
    both.add(verA, verB);
    const p3 = await votePanel(both, 'poll', stagePollId('p1', 'objection-vote'));

    expect(p1).toEqual(p2);
    expect(p3).toEqual(p1);
    expect(await voteSeed(both, 'poll', stagePollId('p1', 'objection-vote'))).toBe(p1!.seed);
    // Snapshot at the consent stage's effective close: C joined after
    // it, so C is not in the electorate even though a raced version
    // lists C.
    expect(p1!.eligible.sort()).toEqual([A.accountId, B.accountId].sort());
  });

  it('consent round 1 snapshots members at publish', async () => {
    const view = await baseView();
    view.add(await sign(A, {
      type: 'poll', id: stagePollId('p2', 'consent'), title: 'Respond: u',
      pollType: 'CONSENT', stage: 'consent',
      options: [{ id: 'o0', text: 'Consent' }, { id: 'o1', text: 'Object' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'p2',
      ownerId: A.accountId, anonymous: true,
      eligibleVoterIds: [A.accountId],
      startDate: new Date(NOW - H).toISOString(),
      endDate: new Date(NOW + 72 * H).toISOString(),
    }, NOW - H));
    view.add(await sign(A, {
      type: 'proposal', id: 'p2', title: 'u', status: 'published',
      communityId: 'c1', ownerId: A.accountId, updatedAt: new Date(NOW - 2 * H).toISOString(),
    }, NOW - 2 * H));
    const panel = await votePanel(view, 'poll', stagePollId('p2', 'consent'));
    expect(panel!.eligible.sort()).toEqual([A.accountId, B.accountId, C.accountId].sort());
    expect(panel!.seed).toBe(
      `${stagePollId('p2', 'consent')}|${(await view.versions('proposal', 'p2'))[0].cid}`);
  });

  it('rules-run election polls derive the panel without a proposal', async () => {
    const view = await baseView();
    const roleRef = 'e1|council';
    const pollId = `${roleRef}|t1|election`;
    const el = [A.accountId, B.accountId, C.accountId].sort();
    const ver = await sign(A, {
      type: 'poll', id: pollId, title: 'Election: Council, term 1',
      pollType: 'RANKED_CHOICE', stage: 'election',
      options: [{ id: 'o0', text: 'x' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: roleRef,
      ownerId: A.accountId, anonymous: true,
      eligibleVoterIds: el,
      startDate: new Date(NOW - H).toISOString(),
      endDate: new Date(NOW + 72 * H).toISOString(),
    }, NOW - H);
    view.add(ver);
    const panel = await votePanel(view, 'poll', pollId);
    const seed = stageSeed(pollId, el, [['o0', 'x']], 'RANKED_CHOICE');
    expect(panel).toBeDefined();
    expect(panel!.eligible).toEqual(el);
    expect(panel!.seed).toBe(seed);
    expect(panel!.seed).not.toBe(ver.cid);
    expect(panel!.pool.sort()).toEqual(el);
    expect(await voteSeed(view, 'poll', pollId)).toBe(seed);
  });

  it('raced election geneses by different authors draw the identical panel', async () => {
    // The panel seed is a hash of the pinned content (id, electorate,
    // options, ballot shape) — cids, timestamps, authors and the
    // grace-variable ruleSnapshot stay out, so whichever raced genesis
    // wins locally the panel is the same and grinding a cid gains
    // nothing.
    const mk = (writer: Acct, ts: number, extra: Record<string, unknown> = {}) => sign(writer, {
      type: 'poll', id: 'e1|council|t1|election', title: 'Election',
      pollType: 'RANKED_CHOICE', stage: 'election',
      options: [{ id: 'o0', text: 'x' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'e1|council',
      ownerId: writer.accountId, anonymous: true,
      eligibleVoterIds: [A.accountId, B.accountId],
      startDate: new Date(ts).toISOString(),
      endDate: new Date(ts + 72 * H).toISOString(),
      ...extra,
    }, ts);
    const seed = stageSeed('e1|council|t1|election', [A.accountId, B.accountId],
      [['o0', 'x']], 'RANKED_CHOICE');
    const v1 = await baseView();
    const early = await mk(A, NOW - 2 * H, { ruleSnapshot: { drawRefusalHours: 72 } });
    v1.add(early);
    const p1 = await votePanel(v1, 'poll', 'e1|council|t1|election');
    const v2 = await baseView();
    const late = await mk(B, NOW - H, { ruleSnapshot: { drawRefusalHours: 24 } });
    v2.add(late);
    const p2 = await votePanel(v2, 'poll', 'e1|council|t1|election');
    const both = await baseView();
    both.add(early, late);
    const p3 = await votePanel(both, 'poll', 'e1|council|t1|election');
    expect(early.cid).not.toBe(late.cid);
    expect(p1!.seed).toBe(seed);
    expect(p2).toEqual(p1);
    expect(p3).toEqual(p1);
    expect(p3!.eligible).toEqual([A.accountId, B.accountId].sort());
  });

  it('ordinary polls keep the stored-version derivation', async () => {
    const view = await baseView();
    const ordinary = await sign(A, {
      type: 'poll', id: 'plain', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'x' }],
      status: 'PUBLISHED', ownerId: A.accountId, anonymous: true,
      eligibleVoterIds: [A.accountId, B.accountId],
      startDate: new Date(NOW - H).toISOString(),
      endDate: new Date(NOW + DAY).toISOString(),
    }, NOW - H);
    view.add(ordinary);
    expect(await voteSeed(view, 'poll', 'plain')).toBe(ordinary.cid);
  });

  it('raced genesis replicas converge canonically; the ballot validates on both', async () => {
    // The lab case: two duty runs wrote the same removal stage poll as
    // separate geneses (no previousCid). First-arrival kept v1 on some
    // replicas and v2 on others — panel seeds diverged and the other
    // replica's ballots failed bad-holders for good. Canonically the
    // lowest cid wins on every replica.
    const mkView = async () => {
      const v = await baseView();
      v.add(await sign(A, {
        type: 'proposal', id: 'pr1', title: 'Remove the facilitator',
        status: 'published', communityId: 'c1', ownerId: A.accountId,
        removal: { roleId: 'c1|facilitator', holderId: B.accountId },
        updatedAt: new Date(NOW - DAY).toISOString(),
      }, NOW - DAY));
      return v;
    };
    const pollId = stagePollId('pr1', 'removal');
    const eligible = [A, B, C].map((a) => a.accountId).sort();
    const mk = (w: Acct, ts: number) => sign(w, {
      type: 'poll', id: pollId, title: 'Remove a Facilitator',
      pollType: 'SINGLE_CHOICE', stage: 'removal',
      options: [{ id: `${pollId}|opt0`, text: 'For' }, { id: `${pollId}|opt1`, text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'pr1',
      ownerId: w.accountId, anonymous: true,
      eligibleVoterIds: eligible,
      startDate: new Date(ts).toISOString(),
      endDate: new Date(ts + 72 * H).toISOString(),
    }, ts);
    const w1 = await mk(A, NOW);
    const w2 = await mk(B, NOW + H);
    const canonical = w1.cid < w2.cid ? w1 : w2;
    const loser = canonical === w1 ? w2 : w1;

    // Simulates the ingest seam: validate → store → evict the losers.
    const ingest = async (v: MemView, o: SignedObject<any>) => {
      const verdict = await validateRecord(o, v);
      if (!verdict.ok) return verdict;
      v.add(o);
      for (const c of genesisReplacements.get(o) ?? []) v.objects.delete(c);
      return verdict;
    };

    // Replica 1: the loser arrives first, the winner replaces it.
    const r1 = await mkView();
    expect(await ingest(r1, loser)).toEqual({ ok: true });
    expect(await ingest(r1, canonical)).toEqual({ ok: true });
    expect((await r1.versions('poll', pollId)).map((v) => v.cid)).toEqual([canonical.cid]);
    // Replica 2: the winner arrives first — the loser is refused.
    const r2 = await mkView();
    expect(await ingest(r2, canonical)).toEqual({ ok: true });
    const lv = await ingest(r2, loser);
    expect(lv.ok).toBe(false);
    expect((lv as { reason?: string }).reason).toBe('id-exists');
    expect((lv as { retry?: boolean }).retry).toBeFalsy();
    // Same version set → same panel on both replicas.
    const panel = (await votePanel(r1, 'poll', pollId))!;
    expect(await votePanel(r2, 'poll', pollId)).toEqual(panel);
    expect(panel.seed).toBe(stageSeed(pollId, eligible,
      [[`${pollId}|opt0`, 'For'], [`${pollId}|opt1`, 'Against']], 'SINGLE_CHOICE'));

    // Panel infra + one real ballot through the full engine, on both.
    const vb = `poll:${pollId}`;
    const bls = new Map<string, ReturnType<typeof panelKeygen>>();
    for (const id of panel.pool) {
      const acct = [A, B, C].find((a) => a.accountId === id)!;
      const k = panelKeygen();
      bls.set(id, k);
      const key = await sign(acct, {
        type: 'panel-key', id: `${vb}|${id}`,
        voteKind: 'poll', voteId: pollId, blsPk: k.pk, pop: k.pop,
      }, NOW + H);
      expect(await ingest(r1, key)).toEqual({ ok: true });
      expect(await ingest(r2, key)).toEqual({ ok: true });
    }
    const voter = A;
    const { privateKey, ballotKey } = newBallotKey();
    const { blinded, r } = blind(tokenMessage(pollId, ballotKey));
    const blindSigs: string[] = [];
    for (const s of panel.pool.slice(0, panel.t)) {
      const reqId = `${vb}|${voter.accountId}|${s}`;
      const req = await sign(voter, {
        type: 'token-request', id: reqId, voteKind: 'poll', voteId: pollId,
        voterId: voter.accountId, panelId: s, blinded,
      }, NOW + H);
      const issuer = [A, B, C].find((a) => a.accountId === s)!;
      const iss = await sign(issuer, {
        type: 'token-issue', id: reqId, voteKind: 'poll', voteId: pollId,
        voterId: voter.accountId,
        blindSig: signBlinded(bls.get(s)!.sk, blinded),
      }, NOW + H);
      for (const o of [req, iss]) {
        expect(await ingest(r1, o)).toEqual({ ok: true });
        expect(await ingest(r2, o)).toEqual({ ok: true });
      }
      blindSigs.push(iss.data.blindSig);
    }
    const aggSig = bytesToHex(bls12_381.aggregateShortSignatures(
      blindSigs.map((s) => unblind(s, r))));
    const holders = panel.shareholders.map((id) => ({
      accountId: id,
      devicePubKeys: [bytesToHex(secp256k1.getPublicKey(
        hexToBytes([A, B, C].find((a) => a.accountId === id)!
          .device.privateKey.replace(/^0x/, '')), false))],
    }));
    const seal = sealChoice({
      voteKind: 'poll', voteId: pollId, ballotKey,
      choice: { selections: [`${pollId}|opt0`] }, holders, t: panel.t,
    });
    const publicKey = privateKeyToAccount(privateKey as `0x${string}`).address.toLowerCase();
    const toSign = {
      data: {
        type: 'anon-ballot', id: `${vb}|${ballotKey}`,
        voteKind: 'poll', voteId: pollId, ballotKey,
        signers: panel.pool.slice(0, panel.t), aggSig, ...seal.fields,
      },
      publicKey, timestamp: NOW + H, vectorClock: {}, previousCid: undefined,
    };
    const cid = await CryptoUtilsViem.generateCID(toSign);
    const withCid = { ...toSign, cid };
    const ballot = {
      ...withCid,
      signature: await CryptoUtilsViem.signData(withCid, privateKey),
    } as SignedObject<any>;
    expect(await ingest(r1, ballot)).toEqual({ ok: true });
    expect(await ingest(r2, ballot)).toEqual({ ok: true });
  });

  it('raced chain: a lower-cid root replaces the loser root plus its children', async () => {
    // Held-chain edge: replica 1 holds the losing genesis PLUS a child
    // version before the winner arrives. A root-only canonical rule
    // would lock the loser in place here while replica 2 (winner first)
    // refuses the loser — permanent divergence. The chain-aware rule
    // evicts the loser's whole chain.
    const v = await baseView();
    v.add(await sign(A, {
      type: 'proposal', id: 'pr1', title: 'Remove the facilitator',
      status: 'published', communityId: 'c1', ownerId: A.accountId,
      removal: { roleId: 'c1|facilitator', holderId: B.accountId },
      updatedAt: new Date(NOW - DAY).toISOString(),
    }, NOW - DAY));
    const pollId = stagePollId('pr1', 'removal');
    const eligible = [A, B, C].map((a) => a.accountId).sort();
    const mk = (w: Acct, ts: number, previousCid?: string) => sign(w, {
      type: 'poll', id: pollId, title: 'Remove a Facilitator',
      pollType: 'SINGLE_CHOICE', stage: 'removal',
      options: [{ id: `${pollId}|opt0`, text: 'For' }, { id: `${pollId}|opt1`, text: 'Against' }],
      status: 'PUBLISHED', communityId: 'c1', proposalId: 'pr1',
      ownerId: w.accountId, anonymous: true,
      eligibleVoterIds: eligible,
      startDate: new Date(ts).toISOString(),
      endDate: new Date(ts + 72 * H).toISOString(),
    }, ts, previousCid);
    const w1 = await mk(A, NOW);
    const w2 = await mk(B, NOW + H);
    const canonical = w1.cid < w2.cid ? w1 : w2;
    const loser = canonical === w1 ? w2 : w1;
    // A child of the losing genesis — same stage payload chained on.
    const loserChild = await mk(loser.data.ownerId === A.accountId ? A : B, NOW + 2 * H, loser.cid);
    const ingest = async (vv: MemView, o: SignedObject<any>) => {
      const verdict = await validateRecord(o, vv);
      if (!verdict.ok) return verdict;
      vv.add(o);
      for (const c of genesisReplacements.get(o) ?? []) vv.objects.delete(c);
      return verdict;
    };
    // Replica 1: loser root, loser child, then the canonical root.
    const r1 = v;
    expect(await ingest(r1, loser)).toEqual({ ok: true });
    expect(await ingest(r1, loserChild)).toEqual({ ok: true });
    expect(await ingest(r1, canonical)).toEqual({ ok: true });
    const held = await r1.versions('poll', pollId);
    expect(held.map((x) => x.cid)).toEqual([canonical.cid]);
    // The orphaned child is refused missing-parent if it re-arrives.
    const orphan = await ingest(r1, await mk(loser.data.ownerId === A.accountId ? A : B, NOW + 3 * H, loserChild.cid));
    expect(orphan.ok).toBe(false);
    expect((orphan as { retry?: boolean }).retry).toBe(true);
    // Replica 2: canonical first — the loser root is refused.
    const r2 = await baseView();
    r2.add(await sign(A, {
      type: 'proposal', id: 'pr1', title: 'Remove the facilitator',
      status: 'published', communityId: 'c1', ownerId: A.accountId,
      removal: { roleId: 'c1|facilitator', holderId: B.accountId },
      updatedAt: new Date(NOW - DAY).toISOString(),
    }, NOW - DAY));
    expect(await ingest(r2, canonical)).toEqual({ ok: true });
    const lv = await ingest(r2, loser);
    expect(lv.ok).toBe(false);
    expect((await r2.versions('poll', pollId)).map((x) => x.cid)).toEqual([canonical.cid]);
    // Same version set → same panel seed on both replicas.
    expect((await votePanel(r1, 'poll', pollId))!.seed)
      .toBe((await votePanel(r2, 'poll', pollId))!.seed);
  });
});
