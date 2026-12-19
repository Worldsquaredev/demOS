/**
 * M4b-6 mobile proof: the voting duty port runs on the phone's real
 * node — store/signAnon/ingest, SecureStore-free injected signer,
 * AsyncStorage-backed secrets, relay outbox over two fetch-mocked
 * hops, batched community-log entries, and sealedKey reveals on a
 * private community. No optOutOfEngine — every write is validated.
 */
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils';
import { sha256 } from '@noble/hashes/sha256';
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { createAccount, type DeviceKey } from '../vendor/core/identity';
import { votePanel, anonTally, openRevealKey } from '../vendor/core/voting/anon';
import { relayPubKey } from '../vendor/core/relay/onion';
import { pubKeyToAddress } from '../vendor/core/records/sealed';
import { logEntries } from '../vendor/core/records/logchain';
import {
  _setUnlockedForTests,
} from '../node/account';
import {
  _storage, _addCandidateForTests, ingest,
  requestAnonVote, getAnonVoteStatus,
} from '../node/node';
import { writeRecord } from '../node/write';
import {
  runVotingDuty, withdrawAnonVote, setDutyTimingsForTests,
} from '../node/voting-duty';
import {
  getVoteSecrets, updateVoteSecrets, secretsDocId, dutySecretsDocId,
  SecretsUnreadable,
} from '../node/secrets';
import { clearRelayKeyCache } from '../node/relay';
import {
  communityKeyHead, contentKeyFor, issueCommunityKey,
} from '../node/envelopes';
import { nodeView } from '../node/node-view';
import { approveNominee, cancelElection, createElection, nominateForElection, scheduleElection } from '../node/api/elections';
import { castAnonVote, getMyAnonVote, getVote, listVotes } from '../node/api/votes';
import { anonStateText, myVoteChip } from '../screens/vote-body';

/* ------------------------------ mocks ------------------------------ */
// In-memory AsyncStorage (jest.mock is hoisted above imports).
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
jest.mock('../nav', () => ({ useNav: jest.fn() }));
jest.mock('../ui', () => ({}));
jest.mock('../theme', () => ({}));
jest.mock('../screens/poll-controls', () => ({}));
jest.mock('../screens/elections', () => ({}));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const AS: { __map: Map<string, string> } =
  (require('@react-native-async-storage/async-storage') as any).default;

interface Acct { accountId: string; device: DeviceKey }
async function mkAcct(label: string): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'android' });
  await _storage.put(genesis as unknown as SignedObject<any>);
  return { accountId, device };
}
const asAccount = (a: Acct) =>
  _setUnlockedForTests({ device: a.device, accountId: a.accountId, displayName: a.accountId });

const DAY = 86400000;
const accts: Acct[] = [];
const realFetch = global.fetch;

async function allOfType<T = any>(type: string): Promise<SignedObject<T>[]> {
  return _storage.query({ type } as never) as Promise<SignedObject<T>[]>;
}

/** Community seed — same record shapes the app's seedCommunity writes. */
async function seedCommunity(
  owner: Acct, id: string,
  opts: { visibility?: 'public' | 'private'; members?: Acct[] } = {},
) {
  asAccount(owner);
  await writeRecord({ type: 'community', id, name: id, visibility: opts.visibility ?? 'public' });
  await writeRecord({
    type: 'membership', id: `${id}|${owner.accountId}`,
    communityId: id, accountId: owner.accountId, status: 'joined',
  });
  for (const m of opts.members ?? []) {
    if (opts.visibility === 'private') {
      const inv = await nodeView().head('invite', `${id}|${m.accountId}`);
      asAccount(owner);
      await writeRecord({
        type: 'invite', id: `${id}|${m.accountId}`, communityId: id,
        inviteeId: m.accountId, status: 'active',
      }, { previousCid: inv?.cid });
    }
    asAccount(m);
    await writeRecord({
      type: 'membership', id: `${id}|${m.accountId}`,
      communityId: id, accountId: m.accountId, status: 'joined',
    });
  }
  asAccount(owner);
  if (opts.visibility === 'private' && (opts.members?.length ?? 0) > 0) {
    // On a live node the owner's ingest re-keys on membership; in-suite
    // the owner re-keys explicitly (same code path as the app suite).
    await issueCommunityKey(
      _storage, nodeView(), id,
      { accountId: owner.accountId, privateKey: owner.device.privateKey, did: owner.device.did },
      (d) => writeRecord(d),
    );
  }
}

async function seedAnonPoll(pollId: string, communityId: string) {
  asAccount(accts[0]);
  await writeRecord({
    type: 'poll', id: pollId, title: 'anon q', pollType: 'SINGLE_CHOICE',
    options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
    status: 'PUBLISHED', communityId, anonymous: true,
    eligibleVoterIds: accts.map((a) => a.accountId),
    startDate: new Date(Date.now() - DAY).toISOString(),
    endDate: new Date(Date.now() + DAY).toISOString(),
  });
  return votePanel(nodeView(), 'poll', pollId);
}

async function closePoll(pollId: string) {
  asAccount(accts[0]);
  const head = await nodeView().head('poll', pollId);
  await writeRecord(
    { ...head!.data, endDate: new Date(Date.now() - DAY).toISOString() },
    { previousCid: head!.cid });
}

async function dutyAll() {
  for (const a of accts) { asAccount(a); await runVotingDuty(); }
}

/** Elections these fixtures leave mid-flight: their outbox ballots get
 *  minted by any later cumulative dutyAll (the mock clock calls the
 *  election open), so tests that count sends must retire them first. */
const staleVoteIds: { kind: 'poll' | 'election'; id: string }[] = [];

async function startElectionWithUnreadIssues() {
  const now = Date.now();
  const start = now + DAY;
  const end = start + DAY;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  const [owner, voter, first, second] = accts;
  asAccount(owner);
  const { id } = await createElection('m4b6-pub', {
    title: 'Synthetic coordinator election',
    description: 'Exercise post-close ballot status.',
    terms: ['One year'],
    electionType: 'FIRST_PAST_THE_POST',
    anonymous: true,
    startDate: new Date(start).toISOString(),
    endDate: new Date(end).toISOString(),
  });
  for (const nominee of [first, second]) {
    asAccount(nominee);
    await nominateForElection(id, 'Synthetic candidate.');
    asAccount(owner);
    await approveNominee(id, nominee.accountId, true);
  }
  await scheduleElection(id);
  clock.mockReturnValue(start + 1);
  await dutyAll();
  asAccount(voter);
  await castAnonVote('election', id, { selections: [first.accountId] });
  // Let the voter issue its own signature if requested, before any
  // other issuer runs. Leave its inbox unticked after the others issue.
  await runVotingDuty();
  for (const a of accts.filter((a) => a !== voter)) {
    asAccount(a);
    await runVotingDuty();
  }
  const panel = (await votePanel(nodeView(), 'election', id))!;
  const issues = await nodeView().heads('token-issue', (d) =>
    d.voteKind === 'election' && d.voteId === id && d.voterId === voter.accountId);
  expect(issues.length).toBeGreaterThanOrEqual(panel.t);
  expect(issues.every((issue) => issue.timestamp! < end)).toBe(true);
  asAccount(voter);
  expect((await getVote('election', id)).status).toBe('open');
  expect((await getMyAnonVote('election', id))?.state).toBe('awaiting-token');
  staleVoteIds.push({ kind: 'election', id });
  return { id, end, clock, owner, voter };
}

/** Feed every account's outbox record back through engine-validated
 *  ingest — the relay return a real exit hop would perform. */
async function returnOutbox(kind: 'poll' | 'election', id: string) {
  for (const a of accts) {
    asAccount(a);
    const sec = await getVoteSecrets(kind, id).catch(() => null);
    for (const o of sec?.voter?.outbox ?? []) {
      await ingest(o.record as SignedObject<any>);
    }
  }
}

/** Two relay hops as discovery candidates + fetch serving relay keys
 *  and onion POSTs. Returns posted hop-1 urls and every url fetched. */
function twoHops(onionStatus = 200) {
  const hops = [0, 1].map((i) => {
    const priv = bytesToHex(randomBytes(32));
    const pub = relayPubKey(priv);
    return { priv, pub, did: `did:ethr:${pubKeyToAddress(pub)}`, origin: `http://hop${i}:9${i}` };
  });
  for (const h of hops) _addCandidateForTests(
    { origin: h.origin, did: h.did, source: 'bootstrap', lastSeen: Date.now() });
  const posted: string[] = [];
  const seen: string[] = [];
  global.fetch = (async (url: any) => {
    const u = String(url);
    seen.push(u);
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
  return { hops, posted, seen };
}

beforeAll(async () => {
  for (const l of 'abcdef') accts.push(await mkAcct(`m4b6-${l}`));
  setDutyTimingsForTests({ anonDelayMs: 0, anonLogDelayMs: 0, tokenTimeoutMs: 0 });
  // Private like the app suites — public communities enforce a 7-day
  // joining cooldown before members can vote, which fixtures can't age.
  await seedCommunity(accts[0], 'm4b6-pub', { visibility: 'private', members: accts.slice(1) });
}, 180000);

afterEach(() => {
  jest.restoreAllMocks();
  clearRelayKeyCache();
  global.fetch = realFetch;
});

describe('M4b-6 mobile voting duty', () => {
  it.each(['closed', 'cancelled'] as const)(
    'does not overstate the ballot outcome for a %s election with unread token issues', async (status) => {
      // The fixture never sends packets, including when the relay outbox runs.
      const fetchStub = jest.fn(async () => { throw new Error('No network in this fixture'); });
      global.fetch = fetchStub;
      const { id, end, clock, owner, voter } = await startElectionWithUnreadIssues();
      if (status === 'cancelled') {
        asAccount(owner);
        await cancelElection(id);
      } else {
        clock.mockReturnValue(end + 1);
      }
      asAccount(voter);
      const vote = await getVote('election', id);
      const before = (await getMyAnonVote('election', id))!;
      expect(vote.status).toBe(status);
      expect(vote.votingOpen).toBe(false);
      expect(before.state).toBe('awaiting-token');
      expect(before.tokens.received).toBeLessThan(before.tokens.needed);
      const summary = (await listVotes('m4b6-pub')).find((entry) => entry.id === id)!;
      expect(summary.status).toBe(status);
      expect(summary.my?.state).toBe('awaiting-token');
      await runVotingDuty();
      if (status === 'closed') {
        const after = (await getMyAnonVote('election', id))!;
        // Sealed finality: a token completed after the effective end
        // could only mint a ballot that can never count, so the duty
        // stops collecting issues — the state must not pretend a
        // ballot is still travelling.
        expect(after.tokens.received).toBeLessThan(after.tokens.needed);
        expect(after.state).toBe('awaiting-token');
      }
      expect(fetchStub).not.toHaveBeenCalled();

      const line = anonStateText('election', before, vote.status);
      const chip = myVoteChip(summary.my, summary.status);
      if (status === 'cancelled') {
        expect(line).toMatch(/election was cancelled/i);
        expect(chip).toBeNull();
      } else {
        expect(line).toMatch(/does not have your voting token yet/i);
        expect(chip).toBe('Not confirmed');
      }
    }, 120000,
  );

  it('secrets persist and a corrupt doc is never wiped', async () => {
    asAccount(accts[1]);
    await updateVoteSecrets('poll', 'sec-1', (cur) => {
      cur.panel = { blsSk: 'aa', blsPk: 'bb', pop: 'cc' };
      return cur;
    });
    expect((await getVoteSecrets('poll', 'sec-1'))?.panel?.blsPk).toBe('bb');
    // Corrupt both stored docs (account v1 + duty v2): reads throw
    // SecretsUnreadable and neither doc is overwritten with a fresh
    // empty map.
    const doc = secretsDocId();
    const dutyDoc = dutySecretsDocId();
    AS.__map.set(doc, 'not-json');
    AS.__map.set(dutyDoc, 'not-json');
    await expect(getVoteSecrets('poll', 'sec-1')).rejects.toBeInstanceOf(SecretsUnreadable);
    expect(AS.__map.get(doc)).toBe('not-json');
    expect(AS.__map.get(dutyDoc)).toBe('not-json');
    AS.__map.delete(doc);
    AS.__map.delete(dutyDoc);
    expect(await getVoteSecrets('poll', 'sec-1')).toBeNull();
  });

  it('an update started while locked refuses instead of wiping the doc', async () => {
    asAccount(accts[1]);
    await updateVoteSecrets('poll', 'sec-lock', (cur) => ({
      ...cur,
      panel: { blsSk: 'a', blsPk: 'b', pop: 'c' },
    }));
    expect((await getVoteSecrets('poll', 'sec-lock'))?.panel?.blsPk).toBe('b');

    _setUnlockedForTests(null);
    // A locked read is "no view", not an empty store.
    expect(await getVoteSecrets('poll', 'sec-lock')).toBeNull();
    // The write side can never start from an empty snapshot.
    await expect(
      updateVoteSecrets('poll', 'sec-lock-2', (cur) => cur),
    ).rejects.toThrow('device-locked');

    asAccount(accts[1]);
    // The earlier entry survived the refused update.
    expect((await getVoteSecrets('poll', 'sec-lock'))?.panel?.blsPk).toBe('b');
    expect(await getVoteSecrets('poll', 'sec-lock-2')).toBeNull();
  });

  it('an update that begins locked and unlocks mid-flight still cannot wipe the doc', async () => {
    asAccount(accts[1]);
    await updateVoteSecrets('poll', 'sec-race', (cur) => ({
      ...cur,
      panel: { blsSk: 'a', blsPk: 'keep', pop: 'c' },
    }));

    // Locked at entry; the device unlocks while the patch runs — the
    // update must refuse (or write nothing), never commit the empty
    // snapshot it read while locked.
    _setUnlockedForTests(null);
    await expect(
      updateVoteSecrets('poll', 'sec-race-2', (cur) => {
        asAccount(accts[1]);
        return { ...cur, panel: { blsSk: 'x', blsPk: 'lost', pop: 'y' } };
      }),
    ).rejects.toThrow();

    asAccount(accts[1]);
    expect((await getVoteSecrets('poll', 'sec-race'))?.panel?.blsPk).toBe('keep');
    expect(await getVoteSecrets('poll', 'sec-race-2')).toBeNull();
  });

  it('writeRecord appends a DAG community-log entry + checkpoint', async () => {
    asAccount(accts[0]);
    const rec = await writeRecord({
      type: 'poll', id: 'm4b6-log-poll', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }], status: 'PUBLISHED',
      communityId: 'm4b6-pub',
      eligibleVoterIds: [accts[0].accountId],
      startDate: new Date(Date.now() - DAY).toISOString(),
      endDate: new Date(Date.now() + DAY).toISOString(),
    });
    const entries = await logEntries(nodeView(), 'm4b6-pub');
    expect(entries.some((e) => (e.data.recordsCids ?? []).includes(rec.cid))).toBe(true);
    const cp = await nodeView().head('log-checkpoint', `m4b6-pub|${accts[0].accountId}`);
    expect(cp?.data.headCids?.length).toBeGreaterThan(0);
    expect(cp?.data.headsHash).toBeTruthy();
  });

  it('drives the full voter flow to the relay outbox — nothing stored, nothing pushed', async () => {
    const pollId = 'm4b6-flow';
    const panel = await seedAnonPoll(pollId, 'm4b6-pub');
    await dutyAll();
    for (const id of panel!.pool) {
      expect(await nodeView().head('panel-key', `poll:${pollId}|${id}`)).toBeTruthy();
    }
    const voter = accts[1];
    asAccount(voter);
    const st0 = await requestAnonVote('poll', pollId, { selections: ['o1'] });
    expect(st0.state).toBe('awaiting-token');
    for (let i = 0; i < 5; i++) await dutyAll();
    asAccount(voter);
    const sec = (await getVoteSecrets('poll', pollId))!.voter!;
    expect(sec.ballotCids.length).toBe(1);
    expect(sec.outbox?.length).toBe(1);
    // The signed ballot is NOT in the local store.
    expect(await _storage.get(sec.ballotCids[0])).toBeUndefined();
    // Fewer than 2 hops → waiting-for-relays, never a shortcut.
    expect((await getAnonVoteStatus('poll', pollId)).state).toBe('waiting-for-relays');

    // Suite is cumulative — earlier election fixtures left outbox
    // ballots that minted during the dutyAll ticks above; retire them
    // so only this poll's ballot travels (same convention as the
    // refused-send test).
    asAccount(voter);
    for (const s of staleVoteIds) {
      await updateVoteSecrets(s.kind, s.id, (cur) => {
        if (cur.voter) cur.voter.outbox = [];
        return cur;
      });
    }
    const { posted, seen } = twoHops();
    asAccount(voter); await runVotingDuty();
    expect(posted.length).toBe(1);
    expect((await getAnonVoteStatus('poll', pollId)).state).toBe('relaying');
    // Nothing was pushed to a peer sync endpoint or stored locally.
    expect(seen.some((u) => u.includes('/api/storage/sync'))).toBe(false);
    expect(await _storage.get(sec.ballotCids[0])).toBeUndefined();

    // Relay return: the record is held only once it comes back via ingest.
    await returnOutbox('poll', pollId);
    asAccount(voter); await runVotingDuty();
    const sec2 = (await getVoteSecrets('poll', pollId))!.voter!;
    expect(sec2.outbox ?? []).toHaveLength(0);
    expect((await getAnonVoteStatus('poll', pollId)).state).toBe('submitted');
    expect(await _storage.get(sec2.ballotCids[0])).toBeTruthy();
  }, 120000);

  it('a refused send waits the retry interval — the sender cannot self-DoS the relay limit', async () => {
    const pollId = 'm4b6-refused';
    await seedAnonPoll(pollId, 'm4b6-pub');
    await dutyAll();
    const voter = accts[3];
    asAccount(voter);
    await requestAnonVote('poll', pollId, { selections: ['o1'] });
    for (let i = 0; i < 5; i++) await dutyAll();
    asAccount(voter);
    const sec = (await getVoteSecrets('poll', pollId))!.voter!;
    expect(sec.outbox?.length).toBe(1);

    const { posted } = twoHops(429);
    asAccount(voter); await runVotingDuty();
    const sent = posted.length;
    expect(sent).toBe(1);
    // The refusal counts as an attempt: the next tick does not re-POST,
    // so the sender's own rate-limit bucket can drain.
    await runVotingDuty();
    expect(posted.length).toBe(sent);
    const ob = (await getVoteSecrets('poll', pollId))!.voter!.outbox![0];
    expect(ob.attempts).toBe(1);
    expect(ob.lastSentAt).toBeUndefined();
    expect((await getAnonVoteStatus('poll', pollId)).state).toBe('waiting-for-relays');
    // Once the window has passed it tries again.
    await updateVoteSecrets('poll', pollId, (cur) => {
      for (const o of cur.voter!.outbox ?? []) o.lastTriedAt = Date.now() - 21 * 60_000;
      return cur;
    });
    await runVotingDuty();
    expect(posted.length).toBe(sent + 1);
    // Suite is cumulative — retire the entry so later ticks stay cheap.
    await updateVoteSecrets('poll', pollId, (cur) => {
      if (cur.voter) cur.voter.outbox = [];
      return cur;
    });
  }, 120000);

  it('withdrawal queues a ballot-key-signed withdrawn version through the outbox', async () => {
    const pollId = 'm4b6-withdraw';
    await seedAnonPoll(pollId, 'm4b6-pub');
    await dutyAll();
    const voter = accts[2];
    asAccount(voter);
    await requestAnonVote('poll', pollId, { selections: ['o1'] });
    for (let i = 0; i < 5; i++) await dutyAll();
    await returnOutbox('poll', pollId);
    asAccount(voter);
    const st = await withdrawAnonVote('poll', pollId);
    expect(st.anonymous).toBe(true);
    for (let i = 0; i < 3; i++) { asAccount(voter); await runVotingDuty(); }
    const sec = (await getVoteSecrets('poll', pollId))!.voter!;
    const latest = sec.outbox?.find((o) => o.cid === sec.ballotCids[sec.ballotCids.length - 1]);
    const outRecord = sec.outbox?.map((o) => o.cid);
    const lastCid = sec.ballotCids[sec.ballotCids.length - 1];
    const rec = (sec.outbox ?? []).find((o) => o.cid === lastCid)?.record as SignedObject<any>;
    expect(rec?.data?.withdrawn).toBe(true);
    expect(rec?.data?.authorId).toBeUndefined();
    expect(await _storage.get(lastCid)).toBeUndefined();
    void latest; void outRecord;
  }, 120000);

  it('batched community-log entries cover OTHER nodes\' anon records, never own', async () => {
    const pollId = 'm4b6-flow'; // ballot held from the earlier test
    const voter = accts[1];
    asAccount(voter);
    const sec = (await getVoteSecrets('poll', pollId))!.voter!;
    const ballotCid = sec.ballotCids[0];
    // A member other than the voter logs the held anon record after its
    // (zeroed) per-record delay.
    asAccount(accts[3]);
    await runVotingDuty();
    const entries = await logEntries(nodeView(), 'm4b6-pub');
    const containing = (cid: string) =>
      entries.filter((e) => (e.data.recordsCids ?? []).includes(cid));
    expect(containing(ballotCid).length).toBeGreaterThan(0);
    expect(containing(ballotCid).every(
      (e) => e.data.authorId !== voter.accountId)).toBe(true);
  });

  it('a ballot the engine can never accept leaves the outbox and reads not-counted', async () => {
    // The effective end moved BEFORE the ballot's coarse stamp (e.g. a
    // decision-close, or a clock-skewed stamp): 'outside-window' is
    // non-retryable on every node, so relaying it forever only burns
    // send slots.
    const pollId = 'm4b6-dead';
    await seedAnonPoll(pollId, 'm4b6-pub');
    global.fetch = (async () => ({ ok: false })) as any;
    await dutyAll();
    const voter = accts[4];
    asAccount(voter);
    await requestAnonVote('poll', pollId, { selections: ['o1'] });
    for (let i = 0; i < 5; i++) await dutyAll();
    asAccount(voter);
    const sec = (await getVoteSecrets('poll', pollId))!.voter!;
    const cid = sec.ballotCids[sec.ballotCids.length - 1];
    const stamp = (sec.outbox!.find((o) => o.cid === cid)!.record as any)
      .timestamp as number;
    asAccount(accts[0]);
    const head = await nodeView().head('poll', pollId);
    await writeRecord(
      { ...head!.data, endDate: new Date(stamp - 1).toISOString() },
      { previousCid: head!.cid });
    asAccount(voter);
    // Re-validation runs at most once per relay window; age the stamp so
    // this tick re-checks against the moved end.
    await updateVoteSecrets('poll', pollId, (cur) => {
      for (const o of cur.voter!.outbox ?? []) o.lastCheckedAt = Date.now() - 21 * 60_000;
      return cur;
    });
    await runVotingDuty(); // validates before send → drops the dead record
    const sec2 = (await getVoteSecrets('poll', pollId))!.voter!;
    expect((sec2.outbox ?? []).some((o) => sec2.ballotCids.includes(o.cid)))
      .toBe(false);
    expect(sec2.notCounted).toBe(true);
    expect((await getAnonVoteStatus('poll', pollId)).state).toBe('not-counted');
  }, 120000);

  it('a forged outbox entry leaves; a live ballot stays queued without a route', async () => {
    const pollId = 'm4b6-retry-stays';
    await seedAnonPoll(pollId, 'm4b6-pub');
    global.fetch = (async () => ({ ok: false })) as any;
    await dutyAll();
    const voter = accts[5];
    asAccount(voter);
    await requestAnonVote('poll', pollId, { selections: ['o1'] });
    for (let i = 0; i < 5; i++) await dutyAll();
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
    asAccount(voter);
    await runVotingDuty();
    const after = (await getVoteSecrets('poll', pollId))!.voter!;
    const kept = (after.outbox ?? []).map((o) => o.cid);
    for (const c of before.ballotCids) expect(kept).toContain(c); // live stays
    expect(kept).not.toContain(deadCid);                        // dead leaves
    expect(after.notCounted).toBeUndefined();
    // Retire so later ticks stay cheap.
    await updateVoteSecrets('poll', pollId, (cur) => {
      if (cur.voter) cur.voter.outbox = [];
      return cur;
    });
  }, 120000);

  it('private community: sealedKey reveal resolves for a member, nothing for a non-member', async () => {
    const pollId = 'm4b6-priv';
    await seedCommunity(accts[0], 'm4b6-privc', { visibility: 'private', members: accts.slice(1) });
    await seedAnonPoll(pollId, 'm4b6-privc');
    await dutyAll();
    const voter = accts[1];
    asAccount(voter);
    await requestAnonVote('poll', pollId, { selections: ['o2'] });
    for (let i = 0; i < 6; i++) await dutyAll();
    await returnOutbox('poll', pollId);
    asAccount(voter);
    expect((await getAnonVoteStatus('poll', pollId)).state).toBe('submitted');
    await closePoll(pollId);
    for (let i = 0; i < 3; i++) await dutyAll();
    await returnOutbox('poll', pollId);
    // The reveal record carries sealedKey, never a plaintext key.
    const reveals = await nodeView().heads('anon-reveal', (d) => d.voteId === pollId);
    expect(reveals.length).toBe(1);
    expect(reveals[0].data.key).toBeUndefined();
    const sealed = reveals[0].data.sealedKey;
    expect(sealed?.epoch).toBeGreaterThanOrEqual(1);
    // Member resolves the sealed key to the ballot's unlock key.
    asAccount(accts[0]);
    const keyHead = await communityKeyHead(_storage, 'm4b6-privc');
    const contentKey = await contentKeyFor(_storage, 'm4b6-privc', keyHead!.data.epoch);
    const k = openRevealKey(sealed, contentKey!, 'poll', pollId, reveals[0].data.ballotCid);
    const ballots = await nodeView().heads('anon-ballot', (d) => d.voteId === pollId);
    expect(bytesToHex(sha256(hexToBytes(k!)))).toBe(ballots[0].data.keyHash);
    const closed = await anonTally(nodeView(), 'poll', pollId, Date.now());
    expect(closed.unlocked).toBeGreaterThan(0);
    // Non-member: no wrap → resolver material absent → nothing unlocks.
    const outsider = await mkAcct('m4b6-outsider');
    asAccount(outsider);
    expect(await contentKeyFor(_storage, 'm4b6-privc', keyHead!.data.epoch)).toBeNull();
    const outside = await anonTally(nodeView(), 'poll', pollId, Date.now());
    expect(outside.unlocked).toBe(0);
    expect(outside.choices).toEqual([]);
  }, 180000);
});
