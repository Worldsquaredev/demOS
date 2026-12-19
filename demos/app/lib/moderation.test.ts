import { moderationStatus } from './moderation';

describe('moderationStatus', () => {
  it('is clean with no reports', () => {
    expect(moderationStatus([])).toEqual({ status: 'clean', categories: [] });
  });

  it('soft-hides on a single non-serious flag', () => {
    const r = moderationStatus([{ category: 'spam', userId: 'u1' }]);
    expect(r.status).toBe('flagged');
    expect(r.categories).toContain('spam');
  });

  it('hard-hides illegal content on the first flag', () => {
    const r = moderationStatus([{ category: 'illegal', userId: 'u1' }]);
    expect(r.status).toBe('hidden');
  });

  it('hard-hides hate/violence only at 3 distinct reporters', () => {
    const two = moderationStatus([
      { category: 'hate', userId: 'u1' },
      { category: 'hate', userId: 'u2' },
    ]);
    expect(two.status).toBe('flagged');
    const three = moderationStatus([
      { category: 'hate', userId: 'u1' },
      { category: 'hate', userId: 'u2' },
      { category: 'violence', userId: 'u3' },
    ]);
    expect(three.status).toBe('hidden');
  });

  it('counts distinct reporters, not report count', () => {
    const r = moderationStatus([
      { category: 'hate', userId: 'u1' },
      { category: 'hate', userId: 'u1' },
      { category: 'hate', userId: 'u1' },
    ]);
    expect(r.status).toBe('flagged'); // one person brigading ≠ consensus
  });

  it('removed wins over everything once a vote passes', () => {
    const r = moderationStatus([{ category: 'illegal', userId: 'u1' }], true);
    expect(r.status).toBe('removed');
  });

  it('community-rule flags can never hard-hide', () => {
    const r = moderationStatus(
      Array.from({ length: 5 }, (_, i) => ({ category: 'community-rule', userId: `u${i}` }))
    );
    expect(r.status).toBe('flagged');
  });
});
