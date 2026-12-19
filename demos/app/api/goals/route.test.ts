import { getServerSession } from 'next-auth/next';
import { POST } from './route';
import { goalStorage } from '@/lib/hybrid-storage-user';
import { goalService } from '@/lib/gamification/goal.service';
jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
beforeEach(() => { (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'goal-user' } }); });
const request = (setValue: unknown) => new Request('http://localhost/api/goals', { method: 'POST', body: JSON.stringify({ goalType: 'COMMENTS_MADE', setValue }) });
test('goal domain type survives storage and service progress writes', async () => {
  await goalStorage.put('goal-regression', { userId: 'goal-user', type: 'COMMENTS_MADE', current: 0, target: 10, completed: false, xpReward: 0 });
  expect((await POST(request(2))).status).toBe(200);
  expect((await goalStorage.getForUser('goal-user')).find((g: any) => g.id === 'goal-regression')).toMatchObject({ type: 'COMMENTS_MADE', current: 2 });
  expect((await POST(request(3))).status).toBe(200);
  expect((await goalStorage.getForUser('goal-user'))[0].current).toBe(3);
});
test.each([-1, '2', null, {}, []])('rejects invalid setValue %p', async value => {
  expect((await POST(request(value))).status).toBe(400);
});
test('service rejects nonfinite progress and negative increments', async () => {
  await expect(goalService.updateGoalProgress({ userId: 'goal-user', goalType: 'COMMENTS_MADE', setValue: NaN } as any)).rejects.toThrow(RangeError);
  await expect(goalService.updateGoalProgress({ userId: 'goal-user', goalType: 'COMMENTS_MADE', increment: -1 } as any)).rejects.toThrow(RangeError);
});
