import hybridStorage from './hybrid-storage';
import { pickHeads } from './crdt-merge';
import { v4 as uuidv4 } from 'uuid';

// User + activity-log adapters over HybridStorage — the backing store for
// the gamification services. 'user' objects hold profile + gamification
// state (xp, level, streaks, bonus dates); 'activityLog' objects are
// append-only records. Under SIWE the user id is the session DID.
const unwrap = (r: any) => ({
  ...(r.data ?? r),
  cid: r.cid,
  vectorClock: r.vectorClock,
  timestamp: r.timestamp,
});

// Local-node clock key for single-writer sequences. Without a dominating
// vectorClock each rewrite is concurrent with all previous versions and
// pickHeads falls back to timestamp-then-cid — a same-millisecond tie makes
// stale reads nondeterministic (exposed in xp-service tests).
const CLOCK_KEY = 'local';
const nextClock = (vc?: Record<string, number>) => ({
  ...(vc ?? {}),
  [CLOCK_KEY]: (vc?.[CLOCK_KEY] ?? 0) + 1,
});
const heads = async (type: string) =>
  pickHeads(await hybridStorage.query<any>(type)).map(unwrap);

const DEFAULT_USER = {
  xp: 0, level: 0, currentStreak: 0, longestStreak: 0, freezeCount: 0,
  streakFreezes: 0, streakFreezeSlots: 1, totalActivities: 0,
  lastActivityDate: null, lastStreakBonusDate: null,
  lastWeeklyBonusDate: null, lastMonthlyBonusDate: null,
  lastFreezeUsedAt: null, timezone: 'UTC',
};

export const userStorage = {
  async get(id: string) {
    return (await heads('user')).find((u: any) => u.id === id) ?? null;
  },
  /** Get or lazily create the user record with gamification defaults. */
  async ensure(id: string, fields: Record<string, any> = {}) {
    const existing = await this.get(id);
    if (existing) return existing;
    const user = { ...DEFAULT_USER, ...fields, id, type: 'user', createdAt: new Date().toISOString() };
    await this.put(id, user);
    return user;
  },
  /** Merge fields into the user record (prisma `update` semantics).
   *  Carries a dominating vectorClock + previousCid so the new version
   *  always wins over the head it was read from. */
  async update(id: string, fields: Record<string, any>) {
    const existing = (await this.get(id)) ?? { ...DEFAULT_USER, id };
    const updated = { ...existing, ...fields, id, updatedAt: new Date().toISOString() };
    const { cid, vectorClock, timestamp, ...data } = updated;
    await this.put(id, data, cid, nextClock(vectorClock));
    return updated;
  },
  async put(id: string, user: any, previousCid?: string, vectorClock?: Record<string, number>) {
    return hybridStorage.store({ ...user, type: 'user', id }, undefined, undefined, vectorClock, previousCid);
  },
  /** Find a user by email (legacy/OAuth identity mapping). */
  async findByEmail(email: string) {
    return (await heads('user')).find((u: any) => u.email === email) ?? null;
  },
};

/** Content views (pollView/electionView/proposalView) — dedupe windows
 * for view-XP. type is parameterized: 'pollView' etc. */
export const viewLogStorage = {
  make(type: string) {
    return {
      async getForUser(userId: string) {
        return (await heads(type)).filter((v: any) => v.userId === userId);
      },
      async recent(userId: string, targetId: string, windowMs: number) {
        const views = await this.getForUser(userId);
        const cutoff = Date.now() - windowMs;
        return views.find((v: any) =>
          v.targetId === targetId && new Date(v.createdAt).getTime() > cutoff
        ) ?? null;
      },
      async create(userId: string, targetId: string, fields: Record<string, any> = {}) {
        return hybridStorage.store({
          ...fields, type, id: uuidv4(), userId, targetId,
          createdAt: new Date().toISOString(),
        });
      },
      async update(id: string, fields: Record<string, any>) {
        const all = await heads(type);
        const existing = all.find((v: any) => v.id === id);
        if (!existing) return null;
        const { cid, vectorClock, timestamp, ...data } = existing;
        await hybridStorage.store(
          { ...data, ...fields, updatedAt: new Date().toISOString() },
          undefined, undefined, nextClock(vectorClock), cid
        );
        return { ...existing, ...fields };
      },
    };
  },
};

export const goalStorage = {
  async getForUser(userId: string) {
    return (await heads('userGoal')).filter((g: any) => g.userId === userId)
      .map((g: any) => ({ ...g, type: g.goalType ?? g.type }));
  },
  async put(id: string, goal: any) {
    const existing = (await this.getForUser(goal.userId)).find((g: any) => g.id === id);
    const { cid: _cid, vectorClock: _clock, timestamp: _time, ...data } = goal;
    return hybridStorage.store({ ...data, goalType: goal.type === 'userGoal' ? goal.goalType : goal.type,
      type: 'userGoal', id }, undefined, undefined, nextClock(existing?.vectorClock), existing?.cid);
  },
};

export const badgeAwardStorage = {
  async getForUser(userId: string) {
    return (await heads('badgeAward')).filter((b: any) => b.userId === userId);
  },
  async getForUserAndBadge(userId: string, badgeId: string) {
    return (await this.getForUser(userId)).find((b: any) => b.badgeId === badgeId) ?? null;
  },
  async put(id: string, award: any) {
    return hybridStorage.store({ ...award, type: 'badgeAward', id });
  },
};

export const activityLogStorage = {
  async getForUser(userId: string) {
    return (await heads('activityLog'))
      .filter((a: any) => a.userId === userId)
      .sort((a: any, b: any) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());
  },
  async create(entry: { userId: string; activityType: string; xpEarned: number; description: string; metadata?: any }) {
    return hybridStorage.store({
      ...entry,
      type: 'activityLog',
      id: uuidv4(),
      createdAt: new Date().toISOString(),
    });
  },
};
