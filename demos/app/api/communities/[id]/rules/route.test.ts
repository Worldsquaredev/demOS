import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { pollStorage, voteStorage } from '@/lib/hybrid-storage-poll-vote';
import { proposalStorage, proposalVersionStorage } from '@/lib/hybrid-storage-proposal';
import { POST } from './route';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

let community: any = null;
let poll: any = null;
let votes: any[] = [];

jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: {
    get: jest.fn(async () => community),
    isMember: jest.fn(async (_id: string, uid: string) => community?.memberIds?.includes(uid) ?? false),
    update: jest.fn(async (_id: string, fields: any) => ({ ...community, ...fields })),
  },
}));
jest.mock('@/lib/hybrid-storage-poll-vote', () => ({
  pollStorage: { get: jest.fn(async () => poll), getAll: jest.fn(async () => []) },
  voteStorage: { getAll: jest.fn(async () => votes) },
}));
jest.mock('@/lib/hybrid-storage-proposal', () => ({
  proposalStorage: {
    put: jest.fn(async () => ({})),
    get: jest.fn(async () => ({ id: 'prop-1', ruleProposal: { quorumPercent: 10 } })),
  },
  proposalVersionStorage: { put: jest.fn(async () => ({})) },
}));

const params = { params: Promise.resolve({ id: 'comm-1' }) };
const req = (method: string, body?: unknown) =>
  new Request('https://example.test/api/communities/comm-1/rules', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });

const asUser = (id: string | null) =>
  jest.mocked(getServerSession).mockResolvedValue(id ? ({ user: { id } } as any) : (null as any));

const rulePoll = (overrides: Record<string, unknown> = {}) => ({
  id: 'poll-1',
  communityId: 'comm-1',
  proposalId: 'prop-1',
  ruleProposal: { quorumPercent: 10 },
  status: 'CLOSED',
  endDate: new Date(Date.now() - 60_000).toISOString(),
  eligibleVoterCount: 3,
  ruleSnapshot: { quorumPercent: 0 },
  options: [
    { id: 'for', text: 'For' },
    { id: 'against', text: 'Against' },
  ],
  ...overrides,
});

const ballots = (list: Array<[string, string]>) =>
  list.map(([userId, optionId], i) => ({ id: `v${i}`, pollId: 'poll-1', userId, optionId }));

describe('POST /api/communities/[id]/rules', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    community = { id: 'comm-1', memberIds: ['m1', 'm2', 'm3'], rules: {} };
    asUser('m1');
  });

  it('requires sign-in and membership', async () => {
    asUser(null);
    expect((await POST(req('POST', { quorumPercent: 10 }) as any, params as any)).status).toBe(401);
    asUser('outsider');
    expect((await POST(req('POST', { quorumPercent: 10 }) as any, params as any)).status).toBe(403);
    expect(jest.mocked(proposalStorage.put)).not.toHaveBeenCalled();
  });

  it('creates a rule-change proposal and version 1 for a valid change', async () => {
    const res = await POST(req('POST', { quorumPercent: 10, discussionPeriodDays: 1 }) as any, params as any);
    expect(res.status).toBe(201);
    const proposal = await res.json();
    expect(proposal.title).toBe('Amend community rules');
    expect(proposal.communityId).toBe('comm-1');
    expect(proposal.ruleProposal).toEqual({ quorumPercent: 10, discussionPeriodDays: 1 });
    expect(jest.mocked(proposalVersionStorage.put)).toHaveBeenCalledTimes(1);
    expect(jest.mocked(proposalVersionStorage.put).mock.calls[0][1].version).toBe(1);
  });

  it('writes an explanation for a future vote without promising a threshold', async () => {
    community.rules = { ruleChangeThresholdPercent: 80 };
    const res = await POST(req('POST', { ruleChangeThresholdPercent: 70 }) as any, params as any);
    expect(res.status).toBe(201);
    const proposal = await res.json();
    const explanation = proposal.sections[0].content.split('\n\n')[1];
    expect(explanation).toContain('community’s rules in effect when voting opens');
    expect(explanation).not.toMatch(/two-thirds|\d+%/);
    expect(jest.mocked(proposalVersionStorage.put).mock.calls[0][1].sections).toEqual(proposal.sections);
  });

  it('accepts any RULE_SPECS key and a catalogue attribution', async () => {
    const res = await POST(req('POST', {
      change: { responseWindowHours: 48, decisionMethod: 'consent', attributedVotes: false },
      title: 'Adopt: Consent, objection goes to a vote',
      fromCatalogue: 'consent-then-vote',
    }) as any, params as any);
    expect(res.status).toBe(201);
    const proposal = await res.json();
    expect(proposal.title).toBe('Adopt: Consent, objection goes to a vote');
    expect(proposal.ruleChange.decisionMethod).toBe('consent');
    expect(proposal.fromCatalogue).toBe('consent-then-vote');
  });

  it('rejects guardrail violations with the guardrail note', async () => {
    const res = await POST(req('POST', { ruleChangeThresholdPercent: 95 }) as any, params as any);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('Rules stay changeable');
    expect(jest.mocked(proposalStorage.put)).not.toHaveBeenCalled();
  });

  it.each([
    [{}],
    [{ unknownKey: 1 }],
    [{ quorumPercent: 101 }],
    [{ secondsRequired: 0 }],
    [{ votingPeriodDays: 1.5 }],
    [{ discussionPeriodDays: -1 }],
  ])('rejects invalid rule changes %j', async (body) => {
    expect((await POST(req('POST', body) as any, params as any)).status).toBe(400);
    expect(jest.mocked(proposalStorage.put)).not.toHaveBeenCalled();
  });
});

