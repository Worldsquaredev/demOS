import { describeRuleChange, proposalPhase, proposalStages, voteKind } from './proposal-stage';

describe('proposalPhase', () => {
  const now = Date.parse('2026-06-01T12:00:00Z');

  it('needs a second until enough members second it', () => {
    expect(proposalPhase({ seconds: [] }, now)).toBe('needs-second');
    expect(proposalPhase({ seconds: ['a'] }, now)).toBe('ready');
    expect(proposalPhase({ seconds: ['a'], secondsRequired: 2 }, now)).toBe('needs-second');
  });

  it('follows the linked vote once one is open', () => {
    expect(proposalPhase({ seconds: ['a'], votes: [{ status: 'PUBLISHED' }] }, now)).toBe('voting');
    expect(proposalPhase({ seconds: ['a'], votes: [{ status: 'CLOSED' }] }, now)).toBe('closed');
    expect(proposalPhase({ seconds: ['a'], votes: [{ status: 'PUBLISHED', endDate: '2026-05-01T00:00:00Z' }] }, now)).toBe('closed');
  });
});

describe('proposalStages', () => {
  it('marks exactly one current step until the vote closes', () => {
    const states = (p: Parameters<typeof proposalStages>[0]) => proposalStages(p).map((s) => s.state);
    expect(states('needs-second')).toEqual(['complete', 'current', 'upcoming', 'upcoming']);
    expect(states('ready')).toEqual(['complete', 'complete', 'current', 'upcoming']);
    expect(states('voting')).toEqual(['complete', 'complete', 'current', 'upcoming']);
    expect(states('closed')).toEqual(['complete', 'complete', 'complete', 'complete']);
  });
});

describe('vote context helpers', () => {
  it('recognises rule-change and removal votes', () => {
    expect(voteKind('rules:abc')).toBe('rules');
    expect(voteKind('moderation:xyz')).toBe('removal');
    expect(voteKind('p-1')).toBe('proposal');
    expect(voteKind(null)).toBe('poll');
  });

  it('describes a rule change in plain language', () => {
    expect(describeRuleChange({ secondsRequired: 2, quorumPercent: 20, votingPeriodDays: 1 })).toEqual([
      'Seconds a proposal needs: 2',
      'Quorum: 20% of members',
      'Votes stay open: 1 day',
    ]);
  });
});
