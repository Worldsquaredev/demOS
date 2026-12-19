import { electionGamificationService as service } from './election-gamification.service';
import { xpService } from './xp-service';
import { badgeService } from './badge.service';
import { impactScoreService } from './impact-score.service';
import { ActivityType } from './gamification.types';
import hybridStorage from '../hybrid-storage';

jest.mock('../hybrid-storage', () => ({ __esModule: true, default: { query: jest.fn() } }));
jest.mock('../hybrid-storage-user', () => ({
  viewLogStorage: { make: () => ({ recent: jest.fn().mockResolvedValue(null), create: jest.fn(), update: jest.fn() }) },
}));
jest.mock('./xp-service', () => ({ xpService: { awardXP: jest.fn() } }));
jest.mock('./badge.service', () => ({ badgeService: { checkForNewBadges: jest.fn() } }));
jest.mock('./impact-score.service', () => ({ impactScoreService: { updateElectionImpactScore: jest.fn() } }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(hybridStorage.query).mockResolvedValue([]);
  jest.mocked(xpService.awardXP).mockResolvedValue({ user: {}, xpEarned: 25, bonuses: [], levelUp: false });
});

describe('election gamification contracts', () => {
  it.each([[5000, 'minimal'], [30000, 'medium'], [120000, 'deep']] as const)(
    'returns numeric XP for a %i ms view', async (duration, engagementLevel) => {
      expect(await service.trackElectionView('user', 'election', duration)).toEqual({ xpAwarded: 25, engagementLevel });
    },
  );

  it('returns numeric vote XP and passes counts to badge checks', async () => {
    expect(await service.trackElectionVote('user', 'election', 'candidate', true)).toBe(25);
    expect(badgeService.checkForNewBadges).toHaveBeenCalledWith('user', 'ELECTION_VOTE', 1);
    expect(badgeService.checkForNewBadges).toHaveBeenCalledWith('user', 'RANKED_VOTE', 1);
    expect(impactScoreService.updateElectionImpactScore).toHaveBeenCalledWith('election', 'VOTE_CAST', expect.objectContaining({ xpAwarded: 25 }));
  });

  it('does not award XP during the existing vote cooldown', async () => {
    jest.mocked(hybridStorage.query).mockResolvedValue([{ data: { voterId: 'user', electionId: 'election', createdAt: new Date().toISOString() } }] as any);
    expect(await service.trackElectionVote('user', 'election', 'candidate')).toBe(0);
    expect(xpService.awardXP).not.toHaveBeenCalled();
  });

  it('returns numeric creation XP and supplies the creation count', async () => {
    expect(await service.trackElectionCreation('user', 'election')).toBe(25);
    expect(badgeService.checkForNewBadges).toHaveBeenCalledWith('user', 'ELECTION_CREATE', 1);
  });

  it.each([false, true])('uses the defined nomination activity (self=%s)', async isSelfNomination => {
    expect(await service.trackCandidateNomination('user', 'election', isSelfNomination)).toBe(25);
    expect(xpService.awardXP).toHaveBeenCalledWith('user', ActivityType.NOMINATED_CANDIDATE, expect.objectContaining({ isSelfNomination }));
    expect(badgeService.checkForNewBadges).toHaveBeenCalledWith('user', 'BECAME_CANDIDATE', 1);
  });

  it('uses the defined election winner activity and numeric win count', async () => {
    expect(await service.trackElectionWin('user', 'election', 3, 5)).toBe(25);
    expect(xpService.awardXP).toHaveBeenCalledWith('user', ActivityType.ELECTION_WINNER, expect.any(Object));
    expect(badgeService.checkForNewBadges).toHaveBeenCalledWith('user', 'WON_ELECTION', 1);
  });

  it('passes numeric participation counts and the full-participation threshold', async () => {
    jest.mocked(hybridStorage.query).mockImplementation(async options => (options as { type: string }).type === 'election'
      ? [{ data: { createdBy: 'user', candidates: [{ userId: 'user' }] } }] as any
      : [{ data: { voterId: 'user' } }] as any);
    expect(await service.trackElectionParticipation('user', 'election', 'VOTED')).toBe(25);
    expect(badgeService.checkForNewBadges).toHaveBeenCalledWith('user', 'ELECTION_VOTE', 2);
    expect(badgeService.checkForNewBadges).toHaveBeenCalledWith('user', 'FULL_PARTICIPATION', 1);
  });
});
