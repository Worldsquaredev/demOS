import AsyncStorage from '@react-native-async-storage/async-storage';
import { PermissionsAndroid } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { restoreBackgroundSync, setBackgroundEnabled } from '../node/background';
import { activityFeed } from '../node/api/activity';

jest.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 35 },
  PermissionsAndroid: {
    PERMISSIONS: { POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
    RESULTS: { GRANTED: 'granted' },
    check: jest.fn(async () => true),
    request: jest.fn(async () => 'granted'),
  },
}));
jest.mock('expo-modules-core', () => {
  const native = { isEnabled: jest.fn(async () => true), setEnabled: jest.fn(async () => undefined) };
  return { requireOptionalNativeModule: () => native };
});
jest.mock('../node/api/common', () => ({
  me: () => 'me',
  view: () => ({ heads: async (type: string) => {
    if (type === 'poll') return [{ data: { id: 'p', title: 'Budget', authorId: 'me', communityId: 'c', status: 'PUBLISHED', endDate: new Date(Date.now() + 3600000).toISOString() } }];
    if (type === 'comment') return [{ data: { targetId: 'p', authorId: 'other', body: 'Hello' } }];
    if (type === 'report') return [{ data: { targetId: 'p', targetType: 'poll', category: 'spam' } }];
    return [];
  } }),
}));
import { getNotificationPreferences, setNotificationPreferences, notificationEnabled, getMutedCommunities, setCommunityMuted } from '../node/api/mutes';

jest.mock('@react-native-async-storage/async-storage', () => {
  const data = new Map<string, string>();
  return { __esModule: true, default: {
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => { data.set(key, value); },
    clear: async () => data.clear(),
  } };
});
beforeEach(async () => { await AsyncStorage.clear(); });
it('defaults on, round trips local preferences and safely handles corrupt data', async () => {
  expect(await getNotificationPreferences()).toEqual({ proposalUpdates: true, votesClosing: true, moderation: true });
  const prefs = { proposalUpdates: false, votesClosing: false, moderation: true };
  await setNotificationPreferences(prefs);
  expect(await getNotificationPreferences()).toEqual(prefs);
  expect(notificationEnabled('comment', prefs)).toBe(false);
  expect(notificationEnabled('seconded', prefs)).toBe(false);
  expect(notificationEnabled('vote-closing', prefs)).toBe(false);
  expect(notificationEnabled('flagged', prefs)).toBe(true);
  expect(notificationEnabled('vote-opened', prefs)).toBe(false);
  await AsyncStorage.setItem('demos.notification-types', '{bad');
  expect((await getNotificationPreferences()).moderation).toBe(true);
});
it('applies type toggles and community mutes to the computed mobile feed', async () => {
  expect((await activityFeed()).map(i => i.kind).sort()).toEqual(['comment', 'flagged', 'vote-closing']);
  await setNotificationPreferences({ proposalUpdates: false, votesClosing: false, moderation: true });
  expect((await activityFeed()).map(i => i.kind)).toEqual(['flagged']);
  await setCommunityMuted('c', true);
  expect(await activityFeed()).toEqual([]);
});
it('unmutes only one community locally', async () => {
  await setCommunityMuted('a', true); await setCommunityMuted('b', true);
  await setCommunityMuted('a', false);
  expect(await getMutedCommunities()).toEqual(['b']);
});

describe('background notification permission', () => {
  const native = requireOptionalNativeModule('DemosBackgroundSync') as {
    isEnabled: jest.Mock; setEnabled: jest.Mock;
  };
  const check = PermissionsAndroid.check as jest.Mock;
  const request = PermissionsAndroid.request as jest.Mock;
  beforeEach(() => {
    jest.clearAllMocks();
    native.isEnabled.mockResolvedValue(true);
    check.mockResolvedValue(true);
    request.mockResolvedValue('granted');
  });
  it('asks via the system dialog once (for update and decision reminders) and syncs either way', async () => {
    check.mockResolvedValue(false);
    request.mockResolvedValue('denied');
    // First restoration with no permission: the dialog IS shown once, and
    // background sync starts even when it is refused (no visible notice).
    await restoreBackgroundSync();
    expect(request).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    expect(native.setEnabled).toHaveBeenCalledWith(true);
    // Asked flag now persisted: no second prompt, sync still restored.
    await AsyncStorage.setItem('demos.background.notifAsked', '1');
    jest.clearAllMocks();
    check.mockResolvedValue(false);
    await restoreBackgroundSync();
    expect(request).not.toHaveBeenCalled();
    expect(native.setEnabled).toHaveBeenCalledWith(true);
  });
  it('restores an enabled preference silently when permission was already granted', async () => {
    await restoreBackgroundSync();
    expect(check).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    expect(request).not.toHaveBeenCalled();
    expect(native.setEnabled).toHaveBeenCalledWith(true);
  });
  it('does not restore or request permission when the preference is off', async () => {
    native.isEnabled.mockResolvedValue(false);
    await restoreBackgroundSync();
    expect(check).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(native.setEnabled).not.toHaveBeenCalled();
  });
  it('turns background sync on without needing notification permission', async () => {
    check.mockResolvedValue(false);
    request.mockResolvedValue('denied');
    await setBackgroundEnabled(true);
    expect(request).not.toHaveBeenCalled();
    expect(native.setEnabled).toHaveBeenCalledWith(true);
  });
  it('allows turning off without requesting notification permission', async () => {
    await setBackgroundEnabled(false);
    expect(request).not.toHaveBeenCalled();
    expect(native.setEnabled).toHaveBeenCalledWith(false);
  });
});
