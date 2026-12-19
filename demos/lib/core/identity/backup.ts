import { utf8ToBytes, bytesToUtf8 } from '@noble/hashes/utils';
import type { SignedObject } from '../../hybrid/storage/types';
import type { SigchainLinkData } from './types';
import { peerOrigin } from '../records/peers';
import { openSealed, sealSecret } from './keywrap';

export class BackupError extends Error {
  readonly code: string;
  constructor(code: 'wrong-passphrase' | 'corrupt' | 'unsupported' | 'weak-passphrase' | string) {
    super(code);
    this.name = 'BackupError';
    this.code = code;
  }
}

export interface BackupPayload {
  accountId: string;
  recoveryPrivateKey: string;
  links: SignedObject<SigchainLinkData>[];
  displayName: string;
  createdAt?: string;
  /** Optional sync origins carried inside the encrypted plaintext so a
   * restored device has somewhere to pull from. Transport hints only. */
  peers?: string[];
  /** Optional per-person poll secret (ADR 046, 32-byte hex) — carried so
   * a restored device keeps the person's single answer per poll. */
  pollSecret?: string;
}

export function checkBackupPassphrase(passphrase: string): boolean {
  return typeof passphrase === 'string' && passphrase.length >= 12;
}

/**
 * Encrypt a recovery backup under a passphrase. Output is JSON:
 * {format:'demos-backup',v:1,accountId,createdAt,kdf,cipher,ciphertext}.
 * accountId/createdAt stay in cleartext for display but are part of the
 * AEAD-authenticated header, so tampering fails decryption.
 */
export async function createBackup(
  payload: BackupPayload,
  passphrase: string,
  opts?: { N?: number },
): Promise<string> {
  if (!checkBackupPassphrase(passphrase)) throw new BackupError('weak-passphrase');
  const createdAt = payload.createdAt ?? new Date().toISOString();
  const plaintext = utf8ToBytes(
    JSON.stringify({
      accountId: payload.accountId,
      recoveryPrivateKey: payload.recoveryPrivateKey,
      links: payload.links,
      displayName: payload.displayName,
      createdAt,
      ...(Array.isArray(payload.peers) && payload.peers.length ? { peers: payload.peers } : {}),
      ...(typeof payload.pollSecret === 'string' && payload.pollSecret.length
        ? { pollSecret: payload.pollSecret } : {}),
    }),
  );
  const sealed = await sealSecret(
    plaintext,
    passphrase,
    { format: 'demos-backup', v: 1, accountId: payload.accountId, createdAt },
    opts ?? {},
  );
  return JSON.stringify(sealed);
}

export async function openBackup(text: string, passphrase: string): Promise<BackupPayload> {
  const { plaintext } = await openSealed(
    text,
    passphrase,
    'demos-backup',
    BackupError,
    'wrong-passphrase',
  );
  let payload: BackupPayload;
  try {
    payload = JSON.parse(bytesToUtf8(plaintext));
  } catch {
    throw new BackupError('corrupt');
  }
  if (
    typeof payload !== 'object' ||
    payload === null ||
    typeof payload.accountId !== 'string' ||
    typeof payload.recoveryPrivateKey !== 'string' ||
    !Array.isArray(payload.links) ||
    typeof payload.displayName !== 'string'
  ) {
    throw new BackupError('corrupt');
  }
  // peers is additive: absent in older backups, and untrusted here — keep
  // only entries that are well-formed http(s) origins, capped at five.
  if (Array.isArray(payload.peers)) {
    payload.peers = payload.peers
      .filter((p): p is string => typeof p === 'string' && peerOrigin(p) !== null)
      .slice(0, 5);
    if (!payload.peers.length) delete payload.peers;
  } else {
    delete payload.peers;
  }
  // pollSecret is additive: a malformed value is dropped, never fatal.
  if (typeof payload.pollSecret !== 'string' || !/^[0-9a-fA-F]{64}$/.test(payload.pollSecret)) {
    delete payload.pollSecret;
  }
  return payload;
}
