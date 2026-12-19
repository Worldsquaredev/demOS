jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
}));
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => false,
  isEnrolledAsync: async () => false,
}));

import { isUnrecoverableUnlockError, UnlockError } from '../node/account';

it('classifies keystore-invalidated and corrupt secrets as unrecoverable', () => {
  expect(isUnrecoverableUnlockError(new UnlockError('key-invalidated'))).toBe(true);
  expect(isUnrecoverableUnlockError(new UnlockError('corrupt'))).toBe(true);
});

it('keeps wrong-pin, locked and cancelled on the retry path', () => {
  expect(isUnrecoverableUnlockError(new UnlockError('wrong-pin'))).toBe(false);
  expect(isUnrecoverableUnlockError(new UnlockError('locked'))).toBe(false);
  expect(isUnrecoverableUnlockError(new UnlockError('cancelled'))).toBe(false);
  expect(isUnrecoverableUnlockError(new Error('network'))).toBe(false);
});
