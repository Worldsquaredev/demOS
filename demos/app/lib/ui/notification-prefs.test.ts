import { getNotificationPreferences, setNotificationPreferences, notificationEnabled, getMutedCommunities, setCommunityMuted, onMutesChanged } from './local-prefs';

beforeEach(() => localStorage.clear());
it('defaults to enabled and tolerates corrupt or wrongly typed preferences', () => {
  expect(getNotificationPreferences()).toEqual({ proposalUpdates: true, votesClosing: true, moderation: true });
  localStorage.setItem('demos.notification-types', '{bad');
  expect(getNotificationPreferences().moderation).toBe(true);
  localStorage.setItem('demos.notification-types', '{"moderation":"false","proposalUpdates":false}');
  expect(getNotificationPreferences()).toEqual({ proposalUpdates: false, votesClosing: true, moderation: true });
});
it('persists each independent filter and signals active subscribers', () => {
  const listener = jest.fn(); const stop = onMutesChanged(listener);
  const prefs = { proposalUpdates: false, votesClosing: false, moderation: false };
  setNotificationPreferences(prefs);
  expect(getNotificationPreferences()).toEqual(prefs);
  for (const kind of ['seconded', 'comment', 'vote-closing', 'flagged']) expect(notificationEnabled(kind, prefs)).toBe(false);
  expect(notificationEnabled('vote-opened', prefs)).toBe(false);
  expect(notificationEnabled('future-kind', prefs)).toBe(true);
  expect(notificationEnabled('flagged', { ...prefs, moderation: true })).toBe(true);
  expect(listener).toHaveBeenCalled(); stop();
});
it('unmutes only the chosen community', () => {
  setCommunityMuted('a', true); setCommunityMuted('b', true); setCommunityMuted('a', false);
  expect(getMutedCommunities()).toEqual(['b']);
});
