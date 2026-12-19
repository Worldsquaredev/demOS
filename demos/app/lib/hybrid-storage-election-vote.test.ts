import { electionVoteStorage, type ElectionVoteInput } from './hybrid-storage-election-vote';
import hybridStorage from './hybrid-storage';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1/m2b2.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();


// storeData requires a signing identity — set a test node identity once.
beforeAll(async () => {
  const privateKey = generatePrivateKey();
  const account = privateKeyToAccount(privateKey);
  await (hybridStorage as any).setNodeIdentity({
    did: `did:ethr:${account.address}`,
    privateKey,
    publicKey: account.address,
    name: 'test-node',
    createdAt: Date.now(),
    lastUsed: Date.now(),
  });
});

// In-memory adapter; unsigned path (no identity signing needed here —
// put() supplies its own verification metadata). Mirrors the runtime
// object shape the routes produced in live smoke tests.
const vote = (over: Partial<ElectionVoteInput> = {}): ElectionVoteInput => ({
  id: '',
  electionId: 'election-1',
  voterId: 'did:ethr:0xvoter1',
  candidateIds: ['c1'],
  isAnonymous: false,
  rankedChoices: [],
  createdAt: new Date(),
  ...over,
});

describe('electionVoteStorage (real adapter, in-memory storage)', () => {
  it('stores a vote whose receipt is the signed ballot version’s cid', async () => {
    const stored = await electionVoteStorage.put(vote(), null);
    expect(stored.id).toBeDefined();
    // M4a: the receipt IS the signed version's cid — no separate code.
    expect(stored.receipt).toBe(stored.cid);
    expect(stored.type).toBe('election-vote');
    expect(stored.authorId).toBe('did:ethr:0xvoter1');
  });

  it('retrieves a voter vote and all votes for an election', async () => {
    const v = await electionVoteStorage.getVoterVote('election-1', 'did:ethr:0xvoter1');
    expect(v).not.toBeNull();
    const all = await electionVoteStorage.getAllForElection('election-1');
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('isolates queries by both election and voter', async () => {
    await electionVoteStorage.put(vote({ electionId: 'other-election', voterId: 'other-voter' }), null);
    await electionVoteStorage.put(vote({ electionId: 'isolated-election', voterId: 'isolated-voter' }), null);
    await electionVoteStorage.put(vote({ electionId: 'isolated-election', voterId: 'other-voter' }), null);
    const all = await electionVoteStorage.getAllForElection('isolated-election');
    expect(all).toHaveLength(2);
    expect(all.every(v => v.data.electionId === 'isolated-election')).toBe(true);
    const selected = await electionVoteStorage.getVoterVote('isolated-election', 'isolated-voter');
    expect(selected?.data.voterId).toBe('isolated-voter');
    expect(selected?.data.electionId).toBe('isolated-election');
    expect(await electionVoteStorage.getVoterVote('isolated-election', 'missing-voter')).toBeNull();
  });

  it('counts votes by candidate', async () => {
    await electionVoteStorage.put(vote({ voterId: 'did:ethr:0xv2', candidateIds: ['c1'] }), null);
    await electionVoteStorage.put(vote({ voterId: 'did:ethr:0xv3', candidateIds: ['c2'] }), null);
    const counts = await electionVoteStorage.getVotesByCandidateId('election-1');
    expect(counts.c1).toBeGreaterThanOrEqual(2);
    expect(counts.c2).toBe(1);
  });

  it('deletes all versions of a vote', async () => {
    const stored = await electionVoteStorage.put(vote({ voterId: 'did:ethr:0xv4' }), null);
    await electionVoteStorage.delete(stored.id);
    const v = await electionVoteStorage.getVoterVote('election-1', 'did:ethr:0xv4');
    expect(v).toBeNull();
  });
});
