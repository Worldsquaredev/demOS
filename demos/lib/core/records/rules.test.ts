import {
  resolveCommunityRules, RULE_SPECS, NEW_COMMUNITY_RULES,
  type CommunityRulebook,
} from './rules';

describe('resolveCommunityRules — new-member voting cooldown (ADR 045)', () => {
  it('defaults votingCooldownDays to 0 for the alpha', () => {
    expect(resolveCommunityRules(1).votingCooldownDays).toBe(0);
    expect(resolveCommunityRules(100).votingCooldownDays).toBe(0);
  });

  it('keeps the machinery: an explicit rulebook cooldown still resolves', () => {
    expect(resolveCommunityRules(10, { votingCooldownDays: 7 }).votingCooldownDays).toBe(7);
    expect(resolveCommunityRules(10, { votingCooldownDays: 30 }).votingCooldownDays).toBe(30);
  });

  it('falls back to the alpha default on out-of-range or non-integer values', () => {
    expect(resolveCommunityRules(10, { votingCooldownDays: -3 }).votingCooldownDays).toBe(0);
    expect(resolveCommunityRules(10, { votingCooldownDays: 9999 }).votingCooldownDays).toBe(0);
    expect(resolveCommunityRules(10, { votingCooldownDays: 1.5 }).votingCooldownDays).toBe(0);
  });
});

describe('governance 5a rule model (ADR 065/067)', () => {
  it('resolves a rulebook with no decisionMethod as classic, values unchanged', () => {
    const r = resolveCommunityRules(10);
    expect(r.decisionMethod).toBe('classic');
    expect(r.secondsPercent).toBe(2);
    expect(r.secondsRequired).toBe(1);
    expect(resolveCommunityRules(100).secondsRequired).toBe(2);
    expect(r.secondsWindowDays).toBe(60);
    expect(r.discussionPeriodDays).toBe(7);
    expect(r.votingPeriodDays).toBe(7);
    expect(r.quorumPercent).toBe(0);
    expect(r.ruleChangeThresholdPercent).toBe(67);
    expect(r.votingCooldownDays).toBe(0);
    expect(r.referendumPercent).toBe(1);
    expect(r.referendumWindowDays).toBe(30);
    expect(r.votingDays).toBeNull();
  });

  it('gives new keys their classic defaults when no method is stored', () => {
    const r = resolveCommunityRules(10);
    expect(r.agendaBar).toBe('percent');
    expect(r.responseWindowHours).toBe(168);
    expect(r.closeWhenAllResponded).toBe(false);
    expect(r.attributedVotes).toBe(false);
    expect(r.challengeWindowDays).toBe(0);
  });

  it('resolves new keys to the 6.1 defaults under a stored method', () => {
    const r = resolveCommunityRules(10, { decisionMethod: 'consent' });
    expect(r.decisionMethod).toBe('consent');
    expect(r.agendaBar).toBe('none');
    expect(r.responseWindowHours).toBe(72);
    expect(r.closeWhenAllResponded).toBe(true);
    expect(r.reminderHoursBefore).toBe(24);
    expect(r.objectionVoteHours).toBe(72);
    expect(r.objectionVoteThresholdPercent).toBe(50);
    expect(r.ruleChangeSeconds).toBe(1);
    expect(r.decisionEffect).toBe('binding');
    expect(r.argumentMaxChars).toBe(1500);
    expect(r.challengeWindowDays).toBe(7);
    expect(r.termDays).toBe(182);
    expect(r.selectionLeadDays).toBe(14);
    expect(r.drawRefusalHours).toBe(72);
    expect(r.electionCountingSingle).toBe('ranked');
    expect(r.electionCountingMulti).toBe('stv');
    expect(r.nominationHours).toBe(72);
    expect(r.removalThresholdPercent).toBe(67);
    expect(r.removalTurnoutPercent).toBe(50);
    expect(r.powerGrantThresholdPercent).toBe(67);
    expect(r.reportReminderDays).toBe(30);
    expect(r.attributedVotes).toBe(false);
  });

  it('respects stored values under either method', () => {
    expect(resolveCommunityRules(10, { decisionMethod: 'consent', responseWindowHours: 96 }).responseWindowHours).toBe(96);
    expect(resolveCommunityRules(10, { responseWindowHours: 96 }).responseWindowHours).toBe(96);
    expect(resolveCommunityRules(10, { decisionMethod: 'supermajority' }).decisionMethod).toBe('supermajority');
    expect(resolveCommunityRules(10, { attributedVotes: true }).attributedVotes).toBe(true);
  });

  it('falls back on out-of-range or wrong-type values', () => {
    const r = resolveCommunityRules(10, {
      decisionMethod: 'nonsense' as any,
      responseWindowHours: 4,
      closeWhenAllResponded: 'yes' as any,
      challengeWindowDays: 99,
      electionCountingSingle: 'coin-flip' as any,
    } as CommunityRulebook);
    expect(r.decisionMethod).toBe('classic');
    expect(r.responseWindowHours).toBe(168);
    expect(r.closeWhenAllResponded).toBe(false);
    expect(r.challengeWindowDays).toBe(0);
    expect(r.electionCountingSingle).toBe('ranked');
    expect(r.supermajorityPercent).toBe(67);
    expect(r.consensusRounds).toBe(2);
  });

  it('resolves supermajorityPercent and consensusRounds within their ranges', () => {
    const r = resolveCommunityRules(10, {
      decisionMethod: 'consensus-fallback',
      supermajorityPercent: 75,
      consensusRounds: 3,
    });
    expect(r.supermajorityPercent).toBe(75);
    expect(r.consensusRounds).toBe(3);
    expect(resolveCommunityRules(10, { decisionMethod: 'consensus-fallback', supermajorityPercent: 95 }).supermajorityPercent).toBe(67);
    expect(resolveCommunityRules(10, { decisionMethod: 'consensus-fallback', consensusRounds: 7 }).consensusRounds).toBe(2);
  });

  it('NEW_COMMUNITY_RULES carries the 6.1 new-community defaults', () => {
    expect(NEW_COMMUNITY_RULES.decisionMethod).toBe('consent');
    expect(NEW_COMMUNITY_RULES.agendaBar).toBe('none');
    expect(NEW_COMMUNITY_RULES.responseWindowHours).toBe(72);
    expect(NEW_COMMUNITY_RULES.objectionVoteHours).toBe(72);
    expect(NEW_COMMUNITY_RULES.ruleChangeSeconds).toBe(1);
    expect(NEW_COMMUNITY_RULES.supermajorityPercent).toBe(67);
    expect(NEW_COMMUNITY_RULES.consensusRounds).toBe(2);
    expect(NEW_COMMUNITY_RULES.ruleChangeThresholdPercent).toBe(67);
    expect(NEW_COMMUNITY_RULES.electionCountingSingle).toBe('ranked');
    expect(NEW_COMMUNITY_RULES.electionCountingMulti).toBe('stv');
    expect(NEW_COMMUNITY_RULES.attributedVotes).toBe(false);
  });

  it('RULE_SPECS covers every resolved key with label and help', () => {
    const resolved = resolveCommunityRules(10);
    for (const key of Object.keys(resolved)) {
      const spec = (RULE_SPECS as Record<string, any>)[key];
      if (!spec) throw new Error(`missing spec for ${key}`);
      expect(typeof spec.label).toBe('string');
      expect(typeof spec.help).toBe('string');
    }
  });
});
