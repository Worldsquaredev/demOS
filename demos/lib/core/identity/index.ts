export type {
  Platform,
  DeviceKey,
  DeviceEntry,
  SigchainOp,
  SigchainLinkData,
  DeviceState,
  SigchainState,
  AuthorshipResult,
} from './types';
export { generateDeviceKey, deviceKeyFromPrivate } from './keys';
export {
  SigchainError,
  deriveAccountId,
  createAccount,
  addDevice,
  revokeDevice,
  setRecovery,
  recoverAccount,
  resolveSigchain,
  isDeviceAuthorized,
  validateAuthorship,
} from './sigchain';
export { KeywrapError, checkPin, wrapSecret, unwrapSecret } from './keywrap';
export type { KdfHeader, CipherHeader } from './keywrap';
export { BackupError, checkBackupPassphrase, createBackup, openBackup } from './backup';
export type { BackupPayload } from './backup';
export {
  newLinkSecret,
  buildLinkUri,
  parseLinkUri,
  canonicalJson,
  linkMac,
  verifyLinkMac,
  comparisonCode,
  base64UrlEncode,
  base64UrlDecode,
} from './link';
export type { LinkMode, LinkUri } from './link';
