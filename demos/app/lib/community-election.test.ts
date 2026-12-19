import {
  effectiveElectionStatus,
  isElectionVotingOpen,
  validateElectionBallot,
  ElectionBallotError,
} from './community-election';

const DAY = 86_400_000;
const base = { electionType: 'FIRST_PAST_THE_POST', candidates: [{ id: 'c1', approved: true }, { id: 'c2', approved: true }] };

describe('effectiveElectionStatus', () => {
  const future = { startDate: new Date(Date.now() + DAY).toISOString(), endDate: new Date(Date.now() + 2 * DAY).toISOString() };
  const open = { startDate: new Date(Date.now() - DAY).toISOString(), endDate: new Date(Date.now() + DAY).toISOString() };
  const past = { startDate: new Date(Date.now() - 2 * DAY).toISOString(), endDate: new Date(Date.now() - DAY).toISOString() };

  it('derives window status and preserves terminal states', () => {
    expect(effectiveElectionStatus({ ...future, status: 'SCHEDULED' })).toBe('SCHEDULED');
    expect(effectiveElectionStatus({ ...open, status: 'SCHEDULED' })).toBe('IN_PROGRESS');
    expect(effectiveElectionStatus({ ...open, status: 'IN_PROGRESS' })).toBe('IN_PROGRESS');
    expect(effectiveElectionStatus({ ...past, status: 'IN_PROGRESS' })).toBe('COMPLETED');
    expect(effectiveElectionStatus({ ...open, status: 'CANCELLED' })).toBe('CANCELLED');
    expect(effectiveElectionStatus({ ...open, status: 'DRAFT' })).toBe('DRAFT');
    expect(effectiveElectionStatus({ ...past, status: 'COMPLETED' })).toBe('COMPLETED');
  });

  it('isElectionVotingOpen only inside the window', () => {
    expect(isElectionVotingOpen({ ...open, status: 'SCHEDULED' })).toBe(true);
    expect(isElectionVotingOpen({ ...future, status: 'SCHEDULED' })).toBe(false);
  });
});

describe('validateElectionBallot', () => {
  it('FPTP/MAJORITY need exactly one snapshotted candidate', () => {
    const e = { ...base, candidateSnapshotIds: ['c1', 'c2'] };
    expect(validateElectionBallot(e, { candidateIds: ['c1'] }).candidateIds).toEqual(['c1']);
    expect(() => validateElectionBallot(e, { candidateIds: ['c1', 'c2'] })).toThrow(ElectionBallotError);
    expect(() => validateElectionBallot(e, { candidateIds: [] })).toThrow(ElectionBallotError);
    expect(() => validateElectionBallot(e, { candidateIds: ['zzz'] })).toThrow(ElectionBallotError);
  });

  it('falls back to approved candidates when no snapshot exists', () => {
    expect(() => validateElectionBallot(base, { candidateIds: ['cx'] })).toThrow(ElectionBallotError);
    expect(validateElectionBallot(base, { candidateIds: ['c2'] }).candidateIds).toEqual(['c2']);
  });

  it('ranked ballots need unique contiguous ranks on ballot candidates', () => {
    const e = { ...base, electionType: 'RANKED_CHOICE', candidateSnapshotIds: ['c1', 'c2', 'c3'] };
    const ok = validateElectionBallot(e, { rankedChoices: [{ candidateId: 'c2', rank: 1 }, { candidateId: 'c1', rank: 2 }] });
    expect(ok.rankedChoices).toHaveLength(2);
    // duplicate candidate
    expect(() => validateElectionBallot(e, { rankedChoices: [{ candidateId: 'c1', rank: 1 }, { candidateId: 'c1', rank: 2 }] })).toThrow(ElectionBallotError);
    // gapped ranks
    expect(() => validateElectionBallot(e, { rankedChoices: [{ candidateId: 'c1', rank: 2 }] })).toThrow(ElectionBallotError);
    // duplicate rank
    expect(() => validateElectionBallot(e, { rankedChoices: [{ candidateId: 'c1', rank: 1 }, { candidateId: 'c2', rank: 1 }] })).toThrow(ElectionBallotError);
    // foreign candidate
    expect(() => validateElectionBallot(e, { rankedChoices: [{ candidateId: 'nope', rank: 1 }] })).toThrow(ElectionBallotError);
    // empty
    expect(() => validateElectionBallot(e, { rankedChoices: [] })).toThrow(ElectionBallotError);
  });

  it('rejects unsupported methods', () => {
    expect(() => validateElectionBallot({ electionType: 'PROPORTIONAL_REPRESENTATION' }, { candidateIds: ['c1'] })).toThrow(ElectionBallotError);
  });
});
