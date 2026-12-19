import { pollGamificationService as service } from './poll-gamification.service';
import { xpService } from './xp-service';
import { badgeService } from './badge.service';
import { impactScoreService } from './impact-score.service';
import { ActivityType } from './gamification.types';
import { XPCalculator } from './xp-calculator';
import hybridStorage from '../hybrid-storage';

jest.mock('../hybrid-storage', () => ({ __esModule: true, default: { query: jest.fn() } }));
jest.mock('../hybrid-storage-user', () => ({
  viewLogStorage: { make: () => ({ recent: jest.fn().mockResolvedValue(null), create: jest.fn(), update: jest.fn() }) },
}));
jest.mock('./xp-service', () => ({ xpService: { awardXP: jest.fn() } }));
jest.mock('./badge.service', () => ({ badgeService: { checkForNewBadges: jest.fn() } }));
jest.mock('./impact-score.service', () => ({ impactScoreService: { updatePollImpactScore: jest.fn() } }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(hybridStorage.query).mockResolvedValue([]);
  jest.mocked(xpService.awardXP).mockResolvedValue({ user: {}, xpEarned: 25, bonuses: [], levelUp: false });
});

describe('poll gamification contracts', () => {
  it.each([[5000, 'minimal'], [30000, 'medium'], [120000, 'deep']] as const)(
    'returns numeric XP and records impact for a %i ms view', async (duration, engagementLevel) => {
      expect(await service.trackPollView('user', 'poll', duration)).toEqual({ xpAwarded: 25, engagementLevel });
      expect(impactScoreService.updatePollImpactScore).toHaveBeenCalledWith('poll', 'POLL_VIEWED', { userId: 'user', duration, xpAwarded: 25 });
    },
  );

  it('does not award XP below the minimum viewing duration', async () => {
    expect(await service.trackPollView('user', 'poll', 4999)).toEqual({ xpAwarded: 0, engagementLevel: 'minimal' });
    expect(xpService.awardXP).not.toHaveBeenCalled();
    expect(impactScoreService.updatePollImpactScore).not.toHaveBeenCalled();
  });

  it('returns numeric vote XP and passes counts to badge checks', async () => {
    expect(await service.trackPollVote('user', 'poll', 'option')).toBe(25);
    expect(badgeService.checkForNewBadges).toHaveBeenCalledWith('user', 'POLL_VOTE', 1);
    expect(badgeService.checkForNewBadges).toHaveBeenCalledWith('user', 'FIRST_VOTE', 1);
  });

  it('preserves the vote cooldown', async () => {
    jest.mocked(hybridStorage.query).mockResolvedValue([{ data: { userId: 'user', pollId: 'poll', createdAt: new Date().toISOString() } }] as any);
    expect(await service.trackPollVote('user', 'poll', 'option')).toBe(0);
    expect(xpService.awardXP).not.toHaveBeenCalled();
  });

  it('sums numeric creation awards and uses the existing creation activity', async () => {
    expect(await service.trackPollCreation('user', 'poll', 4, true)).toBe(75);
    expect(xpService.awardXP).toHaveBeenCalledWith('user', ActivityType.CREATED_POLL, expect.any(Object));
    expect(xpService.awardXP).toHaveBeenCalledTimes(3);
    expect(badgeService.checkForNewBadges).toHaveBeenCalledWith('user', 'POLL_CREATE', 1);
    expect(impactScoreService.updatePollImpactScore).toHaveBeenCalledWith('poll', 'POLL_CREATED', expect.objectContaining({ xpAwarded: 75 }));
  });

  it('preserves the creation cooldown', async () => {
    jest.mocked(hybridStorage.query).mockResolvedValue([{ data: { authorId: 'user', createdAt: new Date().toISOString() } }] as any);
    expect(await service.trackPollCreation('user', 'poll')).toBe(0);
    expect(xpService.awardXP).not.toHaveBeenCalled();
  });

  it.each([
    ['COMMENT', 'POLL_COMMENT_RECEIVED'],
    ['LIKE', 'POLL_LIKE_RECEIVED'],
    ['SHARE', 'POLL_SHARED'],
  ] as const)('keeps the legacy creator event for %s without inventing a base reward', async (engagement, activity) => {
    jest.mocked(hybridStorage.query).mockImplementation(async options => (options as { type: string }).type === 'poll'
      ? [{ data: { id: 'poll', authorId: 'creator' } }] as any : []);
    expect(await service.trackPollEngagement('poll', engagement, 'user')).toBe(25);
    expect(xpService.awardXP).toHaveBeenCalledWith('creator', activity, expect.any(Object));
    expect(XPCalculator.calculateXP(activity as ActivityType)).toBe(0);
  });

  it('does not reward self-engagement', async () => {
    jest.mocked(hybridStorage.query).mockResolvedValue([{ data: { id: 'poll', authorId: 'user' } }] as any);
    expect(await service.trackPollEngagement('poll', 'COMMENT', 'user')).toBe(0);
    expect(xpService.awardXP).not.toHaveBeenCalled();
  });

  it('passes numeric engagement and popularity counts to badge checks', async () => {
    jest.mocked(hybridStorage.query).mockImplementation(async options => {
      const type = (options as { type: string }).type;
      if (type === 'poll') return [{ data: { id: 'poll', authorId: 'creator' } }] as any;
      return type === 'vote' ? Array.from({ length: 100 }, () => ({ data: { pollId: 'poll' } })) as any : [];
    });
    expect(await service.trackPollEngagement('poll', 'COMMENT', 'user')).toBe(25);
    expect(badgeService.checkForNewBadges).toHaveBeenCalledWith('creator', 'POLL_ENGAGEMENT', 100);
    expect(badgeService.checkForNewBadges).toHaveBeenCalledWith('creator', 'POLL_VOTES', 100);
  });
});
