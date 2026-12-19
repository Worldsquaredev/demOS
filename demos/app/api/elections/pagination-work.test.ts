import { afterEach, expect, it, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { GET } from './route';
import * as results from '@/lib/election-results';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { electionStorage, electionVoteQuery } from '@/lib/hybrid-storage-election';
import { serverView } from '@/lib/records/server-view';
import type { SignedObject } from '../../../lib/hybrid/storage/types';
import { newBallotKey, sealChoice } from '../../../lib/core/voting/anon';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/hybrid-storage-community', () => ({ communityStorage: { isMember: jest.fn() } }));
jest.mock('@/lib/hybrid-storage-election', () => ({
  electionStorage: { getAll: jest.fn(), put: jest.fn() },
  electionVoteQuery: { all: jest.fn() },
}));
jest.mock('@/lib/records/server-view', () => ({
  serverView: { head: jest.fn(), heads: jest.fn(), versions: jest.fn() },
}));

const viewer = 'fixture-reader-a';
const electorate = [viewer, 'fixture-reader-b', 'fixture-reader-c'];
const candidates = [
  { id: viewer, name: 'Reader A', userId: viewer, approved: true, approvedBy: 'fixture-owner' },
  { id: 'fixture-reader-b', name: 'Reader B', userId: 'fixture-reader-b', approved: true },
];
const election = (n: number) => ({
  id: `fixture-election-${n}`,
  title: 'Example library committee',
  description: 'Elect a reader to organize the book exchange.',
  electionType: 'FIRST_PAST_THE_POST',
  status: 'SCHEDULED',
  isPublic: true,
  anonymous: n % 2 === 0,
  createdBy: 'fixture-owner',
  communityId: 'fixture-library',
  eligibleVoterIds: electorate,
  candidateSnapshotIds: candidates.map(c => c.id),
  candidates,
  terms: [{ id: 'fixture-term', content: 'Organize one book exchange.', version: 1 }],
  createdAt: new Date(Date.UTC(2025, 0, 31 - n)).toISOString(),
  startDate: '2025-02-01T00:00:00.000Z',
  endDate: '2025-02-08T00:00:00.000Z',
});

const projected = (data: Record<string, unknown>): SignedObject<any> => ({
  data, cid: `cid-${data.id}`, publicKey: '', signature: '', vectorClock: {}, timestamp: 1,
});

const list = async (page: number, limit: number) => {
  const response = await GET(new Request(
    `https://example.test/api/elections?status=COMPLETED&type=FIRST_PAST_THE_POST&search=BOOK%20exchange&page=${page}&limit=${limit}`,
  ));
  expect(response.status).toBe(200);
  return response.json();
};

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it.each([
  { page: 2, rows: [6, 7, 8, 9, 10], votes: [1, 2, 0, 1, 1], hasMore: true },
  { page: 3, rows: [11, 12], votes: [2, 0], hasMore: false },
  { page: 4, rows: [], votes: [], hasMore: false },
])('counts only the returned elections on page $page', async ({ page, rows, votes, hasMore }) => {
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2025-02-10T00:00:00.000Z'));
  jest.mocked(getServerSession).mockResolvedValue({ user: { id: viewer } });
  jest.mocked(communityStorage.isMember).mockResolvedValue(false);
  const matches = Array.from({ length: 12 }, (_, i) => ({
    ...election(i + 1), isPublic: i + 1 !== 11,
  }));
  const records = [
    ...matches.slice().reverse(),
    { ...election(0), isPublic: false, eligibleVoterIds: electorate.slice(1) },
    { ...election(-1), status: 'DRAFT' },
    { ...election(-2), electionType: 'MAJORITY' },
    { ...election(-3), description: 'Organize the library calendar.' },
    { ...election(-4), isPublic: false, eligibleVoterIds: undefined },
  ];
  jest.mocked(electionStorage.getAll).mockResolvedValue(records);
  jest.mocked(electionVoteQuery.all).mockImplementation(async electionId => {
    const n = Number(electionId.slice('fixture-election-'.length));
    return electorate.slice(0, n % 4 === 3 ? 2 : 1).map(voterId => {
      const id = `${electionId}|${voterId}`;
      const cid = `cid-${id}`;
      return {
        id, electionId, voterId, cid, receipt: cid, type: 'election-vote', authorId: voterId,
        candidateIds: [voterId], rankedChoices: [{ candidateId: voterId, rank: 1 }],
        timestamp: Date.parse('2025-02-02T00:00:00Z'), createdAt: '2025-02-02T00:00:00Z',
      };
    });
  });

  // The replica contains synthetic projections; run the real tally against those reads.
  const replica = records.map(e => projected({ ...e, type: 'election' }));
  for (const [i, e] of matches.entries()) {
    if (!e.anonymous) continue;
    const { ballotKey } = newBallotKey();
    const { fields, key } = sealChoice({
      voteKind: 'election', voteId: e.id, ballotKey,
      choice: { selections: [viewer] },
      holders: electorate.map(accountId => ({ accountId, devicePubKeys: [] })), t: 3,
    });
    const ballot = projected({
      ...fields, type: 'anon-ballot', id: `ballot|${e.id}`, voteId: e.id, voteKind: 'election', ballotKey,
    });
    replica.push(ballot);
    if ((i + 1) % 4 === 2) {
      replica.push(projected({
        type: 'anon-reveal', id: `reveal|${e.id}`, voteId: e.id, voteKind: 'election', ballotCid: ballot.cid, key,
      }));
    }
  }
  jest.mocked(serverView.head).mockImplementation(async (type, id) =>
    replica.find(r => r.data.type === type && r.data.id === id));
  jest.mocked(serverView.versions).mockImplementation(async (type, id) =>
    replica.filter(r => r.data.type === type && r.data.id === id));
  jest.mocked(serverView.heads).mockImplementation(async (type, filter) =>
    replica.filter(r => r.data.type === type && (!filter || filter(r.data))));
  const replicaBefore = JSON.stringify(replica);

  const all = await list(1, 50);
  expect(all.items.map((e: { id: string }) => e.id)).toEqual(matches.map(e => e.id));
  jest.clearAllMocks();
  const count = jest.spyOn(results, 'countedBallotCount');
  const result = await list(page, 5);
  expect(result).toEqual({ items: all.items.slice((page - 1) * 5, page * 5), total: 12, page, limit: 5, hasMore });
  expect(result.items.map((e: { _count: unknown }) => e._count))
    .toEqual(votes.map(voteCount => ({ candidates: candidates.length, votes: voteCount })));
  expect(communityStorage.isMember).toHaveBeenCalledWith('fixture-library', viewer);
  expect(electionStorage.put).not.toHaveBeenCalled();
  expect(JSON.stringify(replica)).toBe(replicaBefore);

  const idFor = (n: number) => election(n).id;
  expect(count.mock.calls.map(([e]) => e.id)).toEqual(rows.map(idFor));
  const anonRows = rows.filter(n => n % 2 === 0);
  expect(jest.mocked(serverView.head).mock.calls).toEqual([
    ...anonRows.map(n => ['election', idFor(n)]),
  ]);
  // Per-writer closes (5d): the canonical close is resolved via heads,
  // one filtered call per anonymous election.
  expect(jest.mocked(serverView.heads).mock.calls
    .filter(([t]) => t === 'decision-close')).toHaveLength(anonRows.length);
  expect(jest.mocked(electionVoteQuery.all).mock.calls).toEqual(rows.filter(n => n % 2 !== 0).map(n => [idFor(n)]));
});
