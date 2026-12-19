// Gamification authorization + projections — real storage, synthetic session.
import { getServerSession } from 'next-auth';
import { POST as AWARD } from './badges/route';
import { GET as XP } from './xp/route';
import { POST as GOAL, PATCH as GOAL_PROGRESS } from './goals/route';
import hybridStorage from '@/lib/hybrid-storage';
import { badgeAwardStorage } from '@/lib/hybrid-storage-user';
import { BADGE_DEFINITIONS } from '@/lib/gamification/badge.types';

jest.mock('next-auth', () => ({
  __esModule: true,
  default: jest.fn(() => ({})),
  getServerSession: jest.fn(),
}));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));
jest.mock('../../api/auth/[...nextauth]/route', () => ({ authOptions: {} }));
jest.mock('@/lib/gamification', () => ({
  addXP: jest.fn(async () => ({ success: true, xpEarned: 0, levelUp: false })),
}));

const asUser = (user: any | null) =>
  jest.mocked(getServerSession).mockResolvedValue((user ? { user } : null) as any);

const jsonReq = (method: string, body?: any) =>
  new Request('https://t.test/x', {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const badgeId = Object.keys(BADGE_DEFINITIONS)[0];

beforeEach(async () => {
  jest.clearAllMocks();
  await hybridStorage.clear();
});

describe('badge awards', () => {
  it('forbids awarding a badge to another account', async () => {
    asUser({ id: 'attacker' });
    const res = await AWARD(jsonReq('POST', { badgeId, userId: 'victim' }));
    expect(res.status).toBe(403);
    expect(await badgeAwardStorage.getForUserAndBadge('victim', badgeId)).toBeNull();
  });

  it('allows awarding to oneself', async () => {
    asUser({ id: 'me' });
    const res = await AWARD(jsonReq('POST', { badgeId }));
    expect(res.status).toBe(200);
    expect(await badgeAwardStorage.getForUserAndBadge('me', badgeId)).not.toBeNull();
  });
});

describe('xp leaderboard projection', () => {
  it('returns only the public fields the leaderboard renders', async () => {
    await hybridStorage.store({
      type: 'user', id: 'u1', name: 'Top', xp: 500, level: 5,
      email: 'top@example.invalid', privateNote: 'secret', leaderboardOptIn: true,
    } as any);
    await hybridStorage.store({
      type: 'user', id: 'me', name: 'Me', xp: 1, level: 1, leaderboardOptIn: true,
    } as any);

    asUser({ id: 'me' });
    const body = await (await XP()).json();
    const raw = JSON.stringify(body.leaderboard);
    expect(raw).not.toContain('top@example.invalid');
    expect(raw).not.toContain('privateNote');
    expect(body.leaderboard[0]).toMatchObject({ id: 'u1', name: 'Top', xp: 500, level: 5 });
  });
});

describe('goal validation', () => {
  it('rejects impossible targets and negative increments', async () => {
    asUser({ id: 'me' });
    expect((await GOAL(jsonReq('POST', { title: 'G', targetValue: -4 }))).status).toBe(400);
    expect((await GOAL(jsonReq('POST', { title: 'G', targetValue: 'NaN' }))).status).toBe(400);

    expect((await GOAL(jsonReq('POST', { title: 'G', targetValue: 5 }))).status).toBe(200);
    const goals = (await import('@/lib/hybrid-storage-user')).goalStorage;
    const g = (await goals.getForUser('me'))[0];
    expect((await GOAL_PROGRESS(jsonReq('PATCH', { goalId: g.id, incrementBy: -2 }))).status).toBe(400);
    expect((await GOAL_PROGRESS(jsonReq('PATCH', { goalId: g.id, incrementBy: 2 }))).status).toBe(200);
  });
});
