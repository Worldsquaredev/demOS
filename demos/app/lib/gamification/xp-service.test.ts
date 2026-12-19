import { xpService } from './xp-service';
import { userStorage, activityLogStorage } from '../hybrid-storage-user';

describe('xpService on hybrid storage', () => {
  it('lazily creates the user and awards XP', async () => {
    const res = await xpService.awardXP('did:ethr:0xuser1', 'VOTED_IN_POLL' as any);
    expect(res.xpEarned).toBeGreaterThan(0);
    const user = await userStorage.get('did:ethr:0xuser1');
    expect(user).not.toBeNull();
    expect(user.xp).toBe(res.xpEarned);
    expect(user.totalActivities).toBe(1);
    expect(user.currentStreak).toBe(1);
  });

  it('accumulates XP across activities and logs them', async () => {
    await xpService.awardXP('did:ethr:0xuser1', 'VIEWED_POLL' as any);
    const user = await userStorage.get('did:ethr:0xuser1');
    expect(user.xp).toBeGreaterThan(0);
    expect(user.totalActivities).toBe(2);
    const logs = await activityLogStorage.getForUser('did:ethr:0xuser1');
    // Base activities plus first-activity weekly/monthly bonus entries
    expect(logs.length).toBeGreaterThanOrEqual(2);
    expect(logs.map((l: any) => l.activityType)).toContain('VIEWED_POLL');
  });

  it('does not double-count same-day streak', async () => {
    const before = await userStorage.get('did:ethr:0xuser1');
    await xpService.awardXP('did:ethr:0xuser1', 'DAILY_VISIT' as any);
    const after = await userStorage.get('did:ethr:0xuser1');
    expect(after.currentStreak).toBe(before.currentStreak);
  });
});
