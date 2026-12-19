import { userStorage, activityLogStorage } from './hybrid-storage-user';
import hybridStorage from './hybrid-storage';
import { pickHeads } from './crdt-merge';

// XP required for each level (0 = level 1, 100 = level 2, etc.)
const XP_PER_LEVEL = 1000;
const XP_FOR_ACTIVITY: Record<string, number> = {
  SIGNED_PROPOSAL: 10,
  CREATED_PROPOSAL: 50,
  COMMENTED: 15,
  DAILY_VISIT: 5,
  COMPLETED_GOAL: 25,
  ACHIEVED_STREAK: 10,
  INVITED_FRIEND: 30,
  SHARED_PROPOSAL: 5,
  VERIFIED_IDENTITY: 20,
  COMPLETED_PROFILE: 10,
};

export async function addXP(
  userId: string,
  activityType: string,
  metadata: Record<string, any> = {}
) {
  const xpEarned = XP_FOR_ACTIVITY[activityType] || 0;

  if (xpEarned <= 0) return { success: false, xpEarned: 0 };

  // Log the activity
  await activityLogStorage.create({
    userId,
    activityType,
    xpEarned,
    description: metadata.description ?? `Activity: ${activityType}`,
    metadata,
  });

  // Update user's XP and check for level up
  const current = await userStorage.ensure(userId);
  const user = await userStorage.update(userId, {
    xp: (current.xp ?? 0) + xpEarned,
    totalActivities: (current.totalActivities ?? 0) + 1,
    lastActivityDate: new Date().toISOString(),
  });

  // Check for level up
  const newLevel = Math.floor((user?.xp ?? 0) / XP_PER_LEVEL) + 1;
  let levelUp = false;

  if (newLevel > (user?.level ?? 1)) {
    await userStorage.update(userId, { level: newLevel });
    levelUp = true;
  }

  // Update streak
  await updateStreak(userId);

  return { success: true, xpEarned, levelUp, newLevel };
}

async function updateStreak(userId: string) {
  const user = await userStorage.get(userId);
  if (!user) return;

  const now = new Date();
  const lastActivity = user.lastActivityDate ? new Date(user.lastActivityDate) : now;
  const daysSinceLastActivity = Math.floor(
    (now.getTime() - lastActivity.getTime()) / (1000 * 60 * 60 * 24)
  );

  let newStreak = 1;
  if (daysSinceLastActivity === 1) {
    // Consecutive day
    newStreak = (user.currentStreak || 0) + 1;
  } else if (daysSinceLastActivity > 1) {
    // Streak broken, start over
    newStreak = 1;
  } else {
    // Same day, don't update
    return;
  }

  await userStorage.update(userId, {
    currentStreak: newStreak,
    longestStreak: Math.max(user.longestStreak || 0, newStreak),
  });
}

export async function getLeaderboard(limit = 100) {
  const users = pickHeads(await hybridStorage.query<any>({ type: 'user' }) as any)
    .map((o: any) => o.data ?? o)
    .filter((u: any) => u.leaderboardOptIn !== false)
    .sort((a: any, b: any) => (b.xp ?? 0) - (a.xp ?? 0))
    .slice(0, limit);
  return users.map((u: any) => ({
    id: u.id,
    name: u.name,
    image: u.image,
    xp: u.xp,
    level: u.level,
    currentStreak: u.currentStreak,
  }));
}

export async function getUserRank(userId: string) {
  const users = pickHeads(await hybridStorage.query<any>({ type: 'user' }) as any)
    .map((o: any) => o.data ?? o)
    .filter((u: any) => u.leaderboardOptIn !== false)
    .sort((a: any, b: any) => (b.xp ?? 0) - (a.xp ?? 0));

  const userIndex = users.findIndex((u: any) => u.id === userId);
  return userIndex === -1 ? null : userIndex + 1;
}

export async function getRecentActivities(userId: string, limit = 10) {
  return (await activityLogStorage.getForUser(userId)).slice(0, limit);
}
