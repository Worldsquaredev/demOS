import { chromeMode, communityIdFromPath, isActive } from './nav-config';
import { hasUnseenActivity } from '@/lib/ui/local-prefs';

describe('isActive', () => {
  it('matches a section and its nested routes', () => {
    expect(isActive('/communities', '/communities')).toBe(true);
    expect(isActive('/communities/abc', '/communities')).toBe(true);
    expect(isActive('/communities-old', '/communities')).toBe(false);
  });

  it('treats home as exact and ignores hash anchors', () => {
    expect(isActive('/', '/')).toBe(true);
    expect(isActive('/dashboard', '/')).toBe(false);
    expect(isActive('/', '/#explore')).toBe(true);
  });
});

describe('chromeMode', () => {
  it('uses the workspace chrome for every non-auth route', () => {
    expect(chromeMode('/')).toBe('app');
    expect(chromeMode('/charter')).toBe('app');
    expect(chromeMode('/communities/abc')).toBe('app');
    expect(chromeMode('/dashboard')).toBe('app');
    expect(chromeMode('/communities')).toBe('app');
    expect(chromeMode('/polls/xyz')).toBe('app');
  });

  it('uses the focused auth chrome for sign-in flows', () => {
    expect(chromeMode('/login')).toBe('auth');
    expect(chromeMode('/welcome')).toBe('auth');
    expect(chromeMode('/auth/email-verified')).toBe('auth');
  });
});

describe('communityIdFromPath', () => {
  it('reads the community a route is about', () => {
    expect(communityIdFromPath('/communities/abc-123')).toBe('abc-123');
    expect(communityIdFromPath('/communities/abc-123/settings')).toBe('abc-123');
    expect(communityIdFromPath('/communities')).toBeNull();
    expect(communityIdFromPath('/proposals/1')).toBeNull();
  });
});

describe('hasUnseenActivity', () => {
  const at = (iso: string) => new Date(iso).getTime();

  it('is true only when an item is newer than the last visit', () => {
    const items = [{ createdAt: '2026-01-02T00:00:00Z' }, { createdAt: '2026-01-01T00:00:00Z' }];
    expect(hasUnseenActivity(items, at('2026-01-01T12:00:00Z'))).toBe(true);
    expect(hasUnseenActivity(items, at('2026-01-03T00:00:00Z'))).toBe(false);
  });

  it('ignores items without a timestamp', () => {
    expect(hasUnseenActivity([{}], 0)).toBe(false);
  });
});
