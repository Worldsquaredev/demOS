import {
  resolveCommunityRules,
  discussionEndsAt,
  votingEndsAt,
  evaluateBinaryDecision,
  RULE_APPROVAL_THRESHOLD,
  DEFAULT_DISCUSSION_PERIOD_DAYS,
  DEFAULT_VOTING_PERIOD_DAYS,
} from './community-governance';

describe('resolveCommunityRules', () => {
  it('defaults to 2% of members, minimum 1', () => {
    expect(resolveCommunityRules(1).secondsRequired).toBe(1);
    expect(resolveCommunityRules(49).secondsRequired).toBe(1); // ceil(0.98)
    expect(resolveCommunityRules(50).secondsRequired).toBe(1); // ceil(1)
    expect(resolveCommunityRules(51).secondsRequired).toBe(2); // ceil(1.02)
    expect(resolveCommunityRules(200).secondsRequired).toBe(4);
  });

  it('uses documented defaults for period and quorum', () => {
    const r = resolveCommunityRules(100);
    expect(r.discussionPeriodDays).toBe(DEFAULT_DISCUSSION_PERIOD_DAYS);
    expect(r.votingPeriodDays).toBe(DEFAULT_VOTING_PERIOD_DAYS);
    expect(r.quorumPercent).toBe(0);
  });

  it('honors valid adopted overrides', () => {
    const r = resolveCommunityRules(500, {
      secondsRequired: 3,
      quorumPercent: 25,
      votingPeriodDays: 14,
      discussionPeriodDays: 0,
    });
    expect(r).toMatchObject({ secondsRequired: 3, quorumPercent: 25, votingPeriodDays: 14, discussionPeriodDays: 0 });
  });

  it('ignores invalid stored values', () => {
    const r = resolveCommunityRules(50, {
      secondsRequired: 0,
      quorumPercent: 150,
      votingPeriodDays: 365,
      discussionPeriodDays: -1,
    });
    expect(r).toMatchObject({ secondsRequired: 1, quorumPercent: 0, votingPeriodDays: 7, discussionPeriodDays: 7 });
    expect(resolveCommunityRules(50, { secondsRequired: 1.5 }).secondsRequired).toBe(1);
  });
});

describe('period helpers', () => {
  it('computes discussion and voting end dates', () => {
    const start = '2026-01-01T00:00:00.000Z';
    expect(discussionEndsAt(start, 3).toISOString()).toBe('2026-01-04T00:00:00.000Z');
    expect(votingEndsAt(start, 7).toISOString()).toBe('2026-01-08T00:00:00.000Z');
  });
});

describe('evaluateBinaryDecision', () => {
  const base = { ballotsCast: 10, eligibleCount: 20, quorumPercent: 0 };

  it('ordinary decisions need strictly more For than Against', () => {
    expect(evaluateBinaryDecision({ ...base, forCount: 2, againstCount: 1 }).passed).toBe(true);
    expect(evaluateBinaryDecision({ ...base, forCount: 1, againstCount: 1 }).passed).toBe(false);
    expect(evaluateBinaryDecision({ ...base, forCount: 1, againstCount: 2 }).passed).toBe(false);
  });

  it('exact 2/3 passes a rule change; less fails', () => {
    const pass = evaluateBinaryDecision({ ...base, forCount: 2, againstCount: 1, approvalThreshold: RULE_APPROVAL_THRESHOLD });
    expect(pass.passed).toBe(true);
    expect(pass.supportPercent).toBeCloseTo(66.67, 1);
    const fail = evaluateBinaryDecision({ ...base, forCount: 1, againstCount: 1, approvalThreshold: RULE_APPROVAL_THRESHOLD });
    expect(fail.passed).toBe(false);
    // A bare majority is not enough for rules.
    const mere = evaluateBinaryDecision({ ...base, forCount: 51, againstCount: 49, approvalThreshold: RULE_APPROVAL_THRESHOLD });
    expect(mere.passed).toBe(false);
  });

  it('enforces quorum against the snapshotted electorate', () => {
    const r = evaluateBinaryDecision({ forCount: 5, againstCount: 0, ballotsCast: 5, eligibleCount: 20, quorumPercent: 30 });
    expect(r.quorumRequired).toBe(6);
    expect(r.quorumMet).toBe(false);
    expect(r.passed).toBe(false);
    const ok = evaluateBinaryDecision({ forCount: 6, againstCount: 0, ballotsCast: 6, eligibleCount: 20, quorumPercent: 30 });
    expect(ok.quorumMet).toBe(true);
    expect(ok.passed).toBe(true);
  });

  it('zero valid votes never passes', () => {
    expect(evaluateBinaryDecision({ forCount: 0, againstCount: 0, ballotsCast: 3, eligibleCount: 20, quorumPercent: 0 }).passed).toBe(false);
    expect(evaluateBinaryDecision({ forCount: 0, againstCount: 0, ballotsCast: 0, eligibleCount: 0, quorumPercent: 0 }).passed).toBe(false);
  });
});
