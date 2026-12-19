// @jest-environment node
/**
 * M4b-3 — anonymous voting wired into the app: local secrets, the
 * duty loop, routes and results, through the REAL write path. Six
 * real accounts; the shared test signer is swapped per account.
 */
import { getServerSession } from 'next-auth/next';
import { mkTestAccount, asAccount, seedCommunity, type TestAccount } from '../../test-utils/accounts';
import hybridStorage from '../hybrid-storage';
import { writeRecord } from '../records/write';
import { serverView } from '../records/server-view';
import {
  votePanel, anonTally, panelKeygen, blind, signBlinded,
  verifyBlindIssue, tokenMessage,
} from '../../../lib/core/voting';
import { runVotingDuty } from './duty';
import { getVoteSecrets, updateVoteSecrets, secretsFilePath, SecretsUnreadable } from './secrets';
import { logPosition, logEntries } from '../../../lib/core/records/logchain';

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
  for (const l of 'abcdef') accts.push(await mkTestAccount(`m4b3-${l}`));
  communityId = 'm4b3-com';
  await seedCommunity(accts[0], communityId,
    { visibility: 'private', members: accts.slice(1) });
}, 180000);

async function seedAnonPoll(pollId: string, opts: { proposalId?: string } = {}) {
  asAccount(accts[0]);
  await writeRecord({
    type: 'poll', id: pollId, title: 'anon q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'PUBLISHED', communityId, anonymous: true,
    eligibleVoterIds: accts.map((a) => a.accountId),
    startDate: new Date(Date.now() - DAY).toISOString(),
    endDate: new Date(Date.now() + DAY).toISOString(),
    ...(opts.proposalId ? { proposalId: opts.proposalId, finality: 'sealed' } : {}),
  });
  const panel = await votePanel(serverView, 'poll', pollId);
  if (!panel) throw new Error('no panel');
  return panel;
}

/** Everyone's duty once — publishes panel-keys for pool members. */
async function dutyAll(now?: number) {
  for (const a of accts) { asAccount(a); await runVotingDuty(now); }
}

/**
 * M4b-4: single-node suite — the relay return can't happen over a real
 * network, so feed every account's outbox record back through the same
 * engine-validated ingest an exit hop would perform.
 */
async function returnOutbox(kind: 'poll' | 'election', id: string) {
  for (const a of accts) {
    asAccount(a);
    const sec = await getVoteSecrets(kind, id).catch(() => null);
    for (const o of sec?.voter?.outbox ?? []) {
      await hybridStorage.ingest(o.record as any).catch(() => 'error');
    }
  }
}

async function closePoll(pollId: string) {
  asAccount(accts[0]);
  const head = await serverView.head('poll', pollId);
  await writeRecord(
    { ...head!.data, endDate: new Date(Date.now() - DAY).toISOString() },
    { previousCid: head!.cid });
}

const postVote = async (pollId: string, optionId: string) => {
  const { POST } = await import('../../api/polls/[id]/vote/route');
  const res = await POST(
    new Request('https://x/api/polls/p/vote', {
      method: 'POST', body: JSON.stringify({ optionIds: [optionId] }),
    }) as any,
    { params: Promise.resolve({ id: pollId }) });
  return res;
};

describe('m4b3 application wiring', () => {
  it('full flow: POST 202 → duty mints/submits → closed totals via shares+reveal', async () => {
    const pollId = 'poll-m4b3-main';
    const panel = await seedAnonPoll(pollId);
    // Panel members publish keys on their duty ticks.
    await dutyAll();
    for (const id of panel.pool) {
      expect(await serverView.head('panel-key', `poll:${pollId}|${id}`)).toBeTruthy();
    }
    // Voter (accts[1]) casts through the route → 202 awaiting tokens.
    const voter = accts[1];
    asAccount(voter); asUser(voter.accountId);
    const res = await postVote(pollId, 'o1');
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.anonymous).toBe(true);
    // Duty rounds: voter requests → members issue → voter submits.
    for (let i = 0; i < 4; i++) await dutyAll();
    await returnOutbox('poll', pollId); // M4b-4: the ballot comes back via the relay return
    asAccount(voter);
    const sec = await getVoteSecrets('poll', pollId);
    expect(sec?.voter?.ballotCids.length).toBeGreaterThan(0);
    // Open phase: ballot counted, nothing unlocked.
    const open = await anonTally(serverView, 'poll', pollId, Date.now());
    expect(open.phase).toBe('open');
    expect(open.ballots).toBe(1);
    expect(open.choices).toEqual([]);
    expect(open.disputed).toBe(false);
    // The voter's own node never logs its own ballot.
    const logHeads = await serverView.heads('community-log', (d) => d.communityId === communityId);
    const voterLog = logHeads.filter((h) => h.data.authorId === voter.accountId);
    for (const h of voterLog) {
      const cids = h.data.cids ?? [h.data.cid];
      expect(cids).not.toContain(sec!.voter!.ballotCids[0]);
    }
    // Change vote → still one ballot head, newer version.
    const res2 = await postVote(pollId, 'o2');
    expect(res2.status).toBe(202);
    await dutyAll();
    await returnOutbox('poll', pollId);
    const open2 = await anonTally(serverView, 'poll', pollId, Date.now());
    expect(open2.ballots).toBe(1);
    // Close the poll → shareholders publish tally-shares; the voter
    // reveals on its own post-close duty tick.
    await closePoll(pollId);
    await dutyAll(); await dutyAll();
    await returnOutbox('poll', pollId); // the reveal travels the outbox too
    await dutyAll(); // another member's tick batches it into the community log
    const closed = await anonTally(serverView, 'poll', pollId, Date.now());
    expect(closed.phase).toBe('closed');
    expect(closed.unlocked).toBe(1);
    expect(closed.choices[0]?.selections).toEqual(['o2']);
    // Batched logging: the ballot AND the reveal land in community-log
    // entries authored by ANOTHER account's duty — never the voter's.
    const ballotCid = (await serverView.heads('anon-ballot',
      (d) => d.voteId === pollId))[0].cid;
    const revealCid = (await serverView.heads('anon-reveal',
      (d) => d.voteId === pollId))[0]?.cid;
    const pos = await logPosition(serverView, communityId, ballotCid);
    expect(pos).not.toBeNull();
    const entries = await logEntries(serverView, communityId);
    const containing = (cid: string) =>
      entries.filter((e) => (e.data.recordsCids ?? []).includes(cid));
    expect(containing(ballotCid).length).toBeGreaterThan(0);
    expect(containing(ballotCid).every(
      (e) => e.data.authorId !== voter.accountId)).toBe(true);
    if (revealCid) {
      expect(containing(revealCid).length).toBeGreaterThan(0);
      expect(containing(revealCid).every(
        (e) => e.data.authorId !== voter.accountId)).toBe(true);
    }
  }, 120000);

  it('attributed ballot on an anonymous poll is rejected (non-anon polls still work)', async () => {
    const pollId = 'poll-m4b3-main';
    asAccount(accts[2]);
    await expect(writeRecord({
      type: 'ballot', id: `${pollId}|${accts[2].accountId}`,
      pollId, selections: ['o1'],
    })).rejects.toThrow(/anonymous-vote/);
    // The attributed path is untouched on non-anonymous polls —
    // moderation review polls ride it (anonymous: false).
    const plainId = 'poll-m4b3-plain';
    asAccount(accts[0]);
    await writeRecord({
      type: 'poll', id: plainId, title: 'plain q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'PUBLISHED', communityId, anonymous: false,
      eligibleVoterIds: accts.map((a) => a.accountId),
      startDate: new Date(Date.now() - DAY).toISOString(),
      endDate: new Date(Date.now() + DAY).toISOString(),
    });
    asAccount(accts[2]);
    const signed = await writeRecord({
      type: 'ballot', id: `${plainId}|${accts[2].accountId}`,
      pollId: plainId, selections: ['o1'],
    });
    expect(signed.cid).toBeTruthy();
  });

  it('timeout redraw: an unresponsive member is skipped within maxRequests', async () => {
    const pollId = 'poll-m4b3-timeout';
    const panel = await seedAnonPoll(pollId);
    await dutyAll(); // panel keys
    // Voter secrets pending; the FIRST pool member never issues because
    // we never run their duty — only the others'.
    const voter = accts[3];
    asAccount(voter); asUser(voter.accountId);
    await postVote(pollId, 'o1');
    await runVotingDuty(); // voter: requests first t pool members
    // Withhold TWO requested members (excluding the voter, which may sit
    // in the pool and legitimately self-issue) so issued stays < t no
    // matter where the voter lands in the draw — the redraw then fires.
    const requested = panel.pool.slice(0, panel.t);
    const withhold = requested.filter((id) => id !== voter.accountId).slice(0, 2);
    const members = accts.filter((a) =>
      panel.pool.includes(a.accountId) && !withhold.includes(a.accountId));
    for (const a of members) { asAccount(a); await runVotingDuty(); }
    // Voter again: timeout (env 0, but pass a later `now` — a same-ms
    // tick is not a timeout) → requests the next member, issues
    // from t-1 + the skipped slot refill.
    asAccount(voter); await runVotingDuty(Date.now() + 60_000);
    const reqHeads = await serverView.heads('token-request',
      (d) => d.voteId === pollId && d.voterId === voter.accountId);
    expect(reqHeads.length).toBeGreaterThan(panel.t);
    expect(reqHeads.length).toBeLessThanOrEqual(panel.maxRequests);
    // Enough issues still arrive to complete the ballot.
    for (const a of members) { asAccount(a); await runVotingDuty(); }
    asAccount(voter); await runVotingDuty();
    await returnOutbox('poll', pollId);
    const tally = await anonTally(serverView, 'poll', pollId, Date.now());
    expect(tally.ballots).toBe(1);
  }, 120000);

  it('a token-issue that fails verifyBlindIssue is skipped', async () => {
    const pollId = 'poll-m4b3-badissue';
    const panel = await seedAnonPoll(pollId);
    await dutyAll();
    const voter = accts[4];
    // Forge against the first pool member that is NOT the voter —
    // otherwise the voter's own duty would issue honestly first and
    // the forged write clashes on the immutable id.
    const forgeTarget = panel.pool.find((p) => p !== voter.accountId)!;
    asAccount(voter); asUser(voter.accountId);
    await postVote(pollId, 'o1');
    asAccount(voter); await runVotingDuty(); // requests
    // Honest issues from the pool, plus one forgery from forgeTarget
    // signing with a DIFFERENT bls key than their panel-key.
    const reqs = await serverView.heads('token-request',
      (d) => d.voteId === pollId && d.voterId === voter.accountId);
    for (const r of reqs) {
      const panelId = r.data.panelId;
      const acct = accts.find((a) => a.accountId === panelId)!;
      const realKey = (await serverView.head('panel-key',
        `poll:${pollId}|${panelId}`))!.data.blsPk;
      if (panelId !== forgeTarget) {
        asAccount(acct); await runVotingDuty();
        continue;
      }
      asAccount(acct);
      const forged = signBlinded(panelKeygen().sk, r.data.blinded);
      expect(verifyBlindIssue(r.data.blinded, forged, realKey)).toBe(false);
      await writeRecord({
        type: 'token-issue', id: r.data.id, voteKind: 'poll', voteId: pollId,
        voterId: voter.accountId, blindSig: forged,
      });
    }
    // Voter's duty: the forged issue fails verifyBlindIssue and is
    // skipped; with the timeout elapsed the next pool member gets a
    // request instead.
    asAccount(voter); await runVotingDuty();
    const sec2 = await getVoteSecrets('poll', pollId);
    expect(sec2!.voter!.issued.every((i) => i.panelId !== forgeTarget)).toBe(true);
  }, 120000);

  it('anonymous decision poll applies a ruleChange via effectiveRules', async () => {
    const propId = 'prop-m4b3-rule';
    const pollId = 'poll-m4b3-rule';
    // Backdate the proposal's published version past the discussion
    // period — createSignedObject hardcodes Date.now(), so sign the
    // envelope manually like engine.test.ts does.
    const owner = accts[0];
    const oldTs = Date.now() - 30 * DAY;
    const toSign = {
      data: {
        chainSeq: 0, type: 'proposal', id: propId, title: 'rule change',
        status: 'published', communityId, ownerId: owner.accountId,
        authorId: owner.accountId, createdAt: new Date(oldTs).toISOString(),
        updatedAt: new Date(oldTs).toISOString(),
        ruleChange: { quorumPercent: 5 },
      },
      publicKey: owner.device.address,
      timestamp: oldTs,
      vectorClock: {},
      previousCid: undefined,
    };
    const { CryptoUtilsViem } = await import('../../../lib/hybrid/crypto');
    const cid = await CryptoUtilsViem.generateCID(toSign);
    const signature = await CryptoUtilsViem.signData({ ...toSign, cid }, owner.device.privateKey);
    await hybridStorage.ingest({ ...toSign, cid, signature } as any);
    // secondsRequired ≥ 1 — one member seconds the proposal now.
    asAccount(accts[1]);
    await writeRecord({
      type: 'second', id: `${propId}|${accts[1].accountId}`,
      proposalId: propId, active: true,
    });
    await seedAnonPoll(pollId, { proposalId: propId });
    await dutyAll();
    const voter = accts[5];
    asAccount(voter); asUser(voter.accountId);
    await postVote(pollId, 'o1');
    for (let i = 0; i < 4; i++) await dutyAll();
    await returnOutbox('poll', pollId);
    // Sealed finality: close with endDate at the present instant (not
    // rewound past the ballot's timestamp, which would exclude it from
    // every shareholder's seal list), then tick duty with `now` past the
    // end+10min seal gate so all shareholders seal and the counted set
    // turns final.
    asAccount(accts[0]);
    const head = await serverView.head('poll', pollId);
    await writeRecord(
      { ...head!.data, endDate: new Date().toISOString() },
      { previousCid: head!.cid });
    const pastSealGate = Date.now() + 11 * 60_000;
    await dutyAll(pastSealGate); await dutyAll(pastSealGate);
    await returnOutbox('poll', pollId);
    const { effectiveRules } = await import('../../../lib/core/records/views');
    const rules = await effectiveRules(serverView, communityId);
    expect((rules as any).quorumPercent).toBe(5);
  }, 120000);

  it('secrets are unreadable when the signer is absent and never leak into the store', async () => {
    const pollId = 'poll-m4b3-main';
    const g = (globalThis as any).__demosStorage;
    const saved = g.testSigner;
    g.testSigner = null;
    try {
      expect(await getVoteSecrets('poll', pollId)).toBeNull();
    } finally {
      g.testSigner = saved;
    }
  });

  it('a corrupt secrets file throws SecretsUnreadable, duty skips, route 503s, file untouched', async () => {
    const voter = accts[1];
    await seedAnonPoll('poll-m4b3-corrupt');
    asAccount(voter);
    const f = secretsFilePath();
    const fs = await import('node:fs/promises');
    const before = await fs.readFile(f).catch(() => null);
    await fs.writeFile(f, 'not-valid-secret-doc', 'utf8');
    try {
      await expect(getVoteSecrets('poll', 'poll-m4b3-main')).rejects.toBeInstanceOf(SecretsUnreadable);
      await expect(updateVoteSecrets('poll', 'poll-m4b3-main', (c) => c))
        .rejects.toBeInstanceOf(SecretsUnreadable);
      // Duty skips this vote's tick instead of wiping the file.
      await expect(runVotingDuty()).resolves.toBeUndefined();
      // Route → 503.
      asUser(voter.accountId);
      const res = await postVote('poll-m4b3-corrupt', 'o1');
      expect(res.status).toBe(503);
      expect((await res.json()).error).toBe('secrets-unreadable');
      // File byte-identical — never written over.
      expect(await fs.readFile(f, 'utf8')).toBe('not-valid-secret-doc');
    } finally {
      if (before) await fs.writeFile(f, before);
      else await fs.rm(f, { force: true });
    }
  });

  it('a POSTed change during/after a tick ends up in the final ballot version', async () => {
    const pollId = 'poll-m4b3-race';
    const panel = await seedAnonPoll(pollId);
    await dutyAll();
    const voter = accts[2];
    asAccount(voter); asUser(voter.accountId);
    await postVote(pollId, 'o1');
    for (let i = 0; i < 4; i++) await dutyAll();
    await returnOutbox('poll', pollId);
    asAccount(voter);
    const sec1 = await getVoteSecrets('poll', pollId);
    expect(sec1?.voter?.ballotCids.length).toBeGreaterThan(0);
    // Change lands while a duty tick may still be in flight — either
    // way, choiceRev keeps the new choice pending and the next tick
    // submits it as the ballot head.
    const kick = runVotingDuty();
    await updateVoteSecrets('poll', pollId, (cur) => {
      if (cur.voter) {
        cur.voter.choice = { selections: ['o2'] };
        cur.voter.pending = true;
        cur.voter.choiceRev = (cur.voter.choiceRev ?? 0) + 1;
        delete cur.voter.submitAfter;
      }
      return cur;
    });
    await kick;
    for (let i = 0; i < 4; i++) await dutyAll();
    await returnOutbox('poll', pollId);
    await closePoll(pollId);
    await dutyAll(); await dutyAll();
    await returnOutbox('poll', pollId);
    const tally = await anonTally(serverView, 'poll', pollId, Date.now());
    expect(tally.choices[0]?.selections).toEqual(['o2']);
    void panel;
  }, 120000);

  it('an unpublished request is republished with its stored blinded value', async () => {
    const pollId = 'poll-m4b3-crash';
    const panel = await seedAnonPoll(pollId);
    await dutyAll();
    const voter = accts[5];
    asAccount(voter); asUser(voter.accountId);
    await postVote(pollId, 'o1');
    // Simulate the crash window: request persisted, record never wrote.
    const cand = panel.pool[0];
    const { blinded, r } = blind(tokenMessage(pollId,
      (await getVoteSecrets('poll', pollId))!.voter!.ballotKey));
    asAccount(voter);
    await updateVoteSecrets('poll', pollId, (cur) => {
      cur.voter!.requests.push({
        panelId: cand, r: r.toString(16), blinded,
        requestedAt: Date.now(), published: false,
      });
      return cur;
    });
    await runVotingDuty();
    const rec = await serverView.head('token-request',
      `poll:${pollId}|${voter.accountId}|${cand}`);
    expect(rec?.data.blinded).toBe(blinded);
    const sec = await getVoteSecrets('poll', pollId);
    expect(sec!.voter!.requests.find((x) => x.panelId === cand)?.published).toBe(true);
  }, 120000);

  it('a holder with two devices opens its share from either', async () => {
    const { memberPubKeys } = await import('../records/envelopes');
    const { addDevice, generateDeviceKey, resolveSigchain } =
      await import('../../../lib/core/identity');
    const holder = accts[0];
    // Give the holder a second live device, with a record authored by it
    // so the pubkey is recoverable from the store.
    const dev2 = generateDeviceKey();
    const state = await resolveSigchain(holder.links);
    const link = await addDevice(state, holder.device,
      { address: dev2.address, label: 'phone', platform: 'android' });
    await hybridStorage.put(link).catch(() => {});
    holder.links.push(link);
    (await import('../device/keystore')).invalidateSigchainCache(holder.accountId);
    const { CryptoUtilsViem } = await import('../../../lib/hybrid/crypto');
    const asDev2 = await CryptoUtilsViem.createSignedObject(
      { type: 'profile', id: `dev2-${holder.accountId}`, authorId: holder.accountId,
        chainSeq: 1, name: 'dev2 proof' },
      dev2.privateKey, dev2.address, {}, undefined) as any;
    await hybridStorage.put(asDev2);
    const pubs = await memberPubKeys(serverView, holder.accountId);
    expect(pubs.length).toBeGreaterThanOrEqual(2);
    // Build a share wrapped to every live device; open with each key.
    const { sealChoice, openShare } = await import('../../../lib/core/voting/anon');
    const sealed = sealChoice({
      voteKind: 'poll', voteId: 'poll-x', ballotKey: 'ab'.repeat(32),
      choice: { selections: ['o1'] },
      holders: [{ accountId: holder.accountId, devicePubKeys: pubs }],
      t: 1,
    });
    const share = sealed.fields.shares.find((s: any) => s.holder === holder.accountId)!;
    expect(share.wraps.length).toBe(pubs.length);
    expect(openShare(share, holder.accountId, holder.device.privateKey)).not.toBeNull();
    expect(openShare(share, holder.accountId, dev2.privateKey)).not.toBeNull();
  });

  it('closed anonymous poll detail exposes governanceOutcome and no leak of secrets anywhere', async () => {
    const pollId = 'poll-m4b3-rule'; // decision poll from the rule-change test
    const voter = accts[5];
    asAccount(voter); asUser(voter.accountId);
    const { GET } = await import('../../api/polls/[id]/route');
    const res = await GET(
      new Request(`https://x/api/polls/${pollId}`) as any,
      { params: Promise.resolve({ id: pollId }) });
    const body = await res.json();
    // Closed → real totals; the For vote passed → outcome hook input.
    expect(body.anon.phase).toBe('closed');
    expect(body.governanceOutcome?.passed).toBe(true);

    // No-leak sweep: every secret value must be absent from held anon
    // records and the API responses we produced.
    const sec = await getVoteSecrets('poll', pollId);
    // The choice key for a REVEALED ballot is public by design — the
    // reveal record carries it. Everything else stays secret forever.
    const publicKey = sec?.voter?.revealedCid
      ? sec.voter.keyByCid[sec.voter.revealedCid] : undefined;
    const sensitive: string[] = [
      sec?.voter?.ballotPrivKey,
      ...(sec?.voter?.requests.map((x) => x.r) ?? []),
      ...Object.entries(sec?.voter?.keyByCid ?? {})
        .filter(([, k]) => k !== publicKey).map(([, k]) => k),
      sec?.panel?.blsSk,
    ].filter((x): x is string => typeof x === 'string' && x.length > 8);
    expect(sensitive.length).toBeGreaterThan(0);
    const surfaces: string[] = [JSON.stringify(body)];
    for (const t of ['anon-ballot', 'anon-reveal', 'tally-share'] as const) {
      for (const h of await serverView.heads(t, () => true)) {
        surfaces.push(JSON.stringify(h.data));
      }
    }
    for (const s of surfaces) {
      for (const secret of sensitive) expect(s).not.toContain(secret);
    }
  });

  it('private-community reveal is sealed — member unlocks, non-member cannot', async () => {
    // poll-m4b3-main is already closed with a published reveal (first test).
    const pollId = 'poll-m4b3-main';
    const reveal = (await serverView.heads('anon-reveal',
      (d) => d.voteId === pollId))[0];
    expect(reveal).toBeTruthy();
    // No plaintext key anywhere on the record.
    expect(reveal.data.key).toBeUndefined();
    const sealed = reveal.data.sealedKey;
    expect(sealed?.epoch).toBeGreaterThanOrEqual(1);
    expect(sealed?.ciphertext?.length).toBeGreaterThan(0);
    // A member resolves the sealed key to the ballot's unlock key.
    const { contentKeyFor, communityKeyHead } = await import('../records/envelopes');
    const { openRevealKey } = await import('../../../lib/core/voting/anon');
    asAccount(accts[0]);
    const keyHead = await communityKeyHead(serverView, communityId);
    const contentKey = await contentKeyFor(serverView, communityId, keyHead!.data.epoch);
    const ballot = (await serverView.heads('anon-ballot', (d) => d.voteId === pollId))[0];
    const k = openRevealKey(sealed, contentKey!, 'poll', pollId, reveal.data.ballotCid);
    const { sha256 } = await import('@noble/hashes/sha256');
    const { bytesToHex, hexToBytes } = await import('@noble/hashes/utils');
    expect(bytesToHex(sha256(hexToBytes(k!)))).toBe(ballot.data.keyHash);
    // Member tally unlocks via the resolver hook.
    const closed = await anonTally(serverView, 'poll', pollId, Date.now());
    expect(closed.unlocked).toBeGreaterThan(0);
    // A non-member holds no wrap — the sealed key opens to nothing.
    const outsider = await mkTestAccount('m4b3-outsider');
    asAccount(outsider);
    const outsideKey = await contentKeyFor(serverView, communityId, keyHead!.data.epoch);
    expect(outsideKey).toBeNull();
    const outside = await anonTally(serverView, 'poll', pollId, Date.now());
    expect(outside.unlocked).toBe(0);
    expect(outside.choices).toEqual([]);
  }, 120000);

  it('an issue that cannot be adopted counts as unresponsive for the redraw', async () => {
    const pollId = 'poll-m4b3-unresp';
    const panel = await seedAnonPoll(pollId);
    await dutyAll();
    const voter = accts[3];
    // Long timeout: the redraw must come from the unresponsive count,
    // not from request aging.
    const savedTimeout = process.env.DEMOS_TOKEN_TIMEOUT_MS;
    process.env.DEMOS_TOKEN_TIMEOUT_MS = '3600000';
    try {
      const forgeTarget = panel.pool.find((p) => p !== voter.accountId)!;
      asAccount(voter); asUser(voter.accountId);
      await postVote(pollId, 'o1');
      asAccount(voter); await runVotingDuty();
      const reqs = await serverView.heads('token-request',
        (d) => d.voteId === pollId && d.voterId === voter.accountId);
      // Honest issues except a forged one from forgeTarget.
      for (const r of reqs) {
        const panelId = r.data.panelId;
        const acct = accts.find((a) => a.accountId === panelId)!;
        if (panelId !== forgeTarget) { asAccount(acct); await runVotingDuty(); continue; }
        asAccount(acct);
        await writeRecord({
          type: 'token-issue', id: r.data.id, voteKind: 'poll', voteId: pollId,
          voterId: voter.accountId, blindSig: signBlinded(panelKeygen().sk, r.data.blinded),
        });
      }
      // Voter duty: forged issue counts as unresponsive → requests the
      // next pool member immediately (timeout is an hour away).
      asAccount(voter); await runVotingDuty();
      const reqs2 = await serverView.heads('token-request',
        (d) => d.voteId === pollId && d.voterId === voter.accountId);
      expect(reqs2.length).toBeGreaterThan(reqs.length);
      expect(reqs2.length).toBeLessThanOrEqual(panel.maxRequests);
      const sec = await getVoteSecrets('poll', pollId);
      expect(sec!.voter!.issued.every((i) => i.panelId !== forgeTarget)).toBe(true);
    } finally {
      if (savedTimeout === undefined) delete process.env.DEMOS_TOKEN_TIMEOUT_MS;
      else process.env.DEMOS_TOKEN_TIMEOUT_MS = savedTimeout;
    }
  }, 120000);
});
