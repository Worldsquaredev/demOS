/** restoreBackgroundSync: POST_NOTIFICATIONS is requested once per install. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PermissionsAndroid } from 'react-native';

const mockSetEnabled = jest.fn(async () => {});
const mockIsEnabled = jest.fn(async () => true);
jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: () => ({ isEnabled: mockIsEnabled, setEnabled: mockSetEnabled }),
}));
jest.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 34 },
  PermissionsAndroid: {
    PERMISSIONS: { POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
    RESULTS: { GRANTED: 'granted', DENIED: 'denied' },
    check: jest.fn(async () => false),
    request: jest.fn(async () => 'granted'),
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(async () => {}), removeItem: jest.fn(async () => {}),
    getAllKeys: jest.fn(async () => []), multiRemove: jest.fn(async () => {}) },
}));

describe('restoreBackgroundSync', () => {
  const mod = () => require('../node/background') as typeof import('../node/background');
  const check = () => PermissionsAndroid.check as jest.Mock;
  const request = () => PermissionsAndroid.request as jest.Mock;
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsEnabled.mockResolvedValue(true);
    mockSetEnabled.mockResolvedValue(undefined);
    check().mockResolvedValue(false);
    request().mockResolvedValue('granted');
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  });
  it('requests once, enables on grant', async () => {
    await mod().restoreBackgroundSync();
    expect(request()).toHaveBeenCalledWith('android.permission.POST_NOTIFICATIONS');
    expect(AsyncStorage.setItem).toHaveBeenCalled();
    expect(mockSetEnabled).toHaveBeenCalledWith(true);
  });
  it('does not re-ask once the asked flag is set, and syncs without the permission', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue('1');
    request().mockResolvedValue('denied');
    await mod().restoreBackgroundSync();
    expect(request()).not.toHaveBeenCalled();
    expect(mockSetEnabled).toHaveBeenCalledWith(true);
  });
});
