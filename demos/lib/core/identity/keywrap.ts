import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { scryptAsync } from '@noble/hashes/scrypt';
import { bytesToHex, bytesToUtf8, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils';

export class KeywrapError extends Error {
  readonly code: string;
  constructor(code: 'wrong-pin' | 'corrupt' | 'unsupported' | 'weak-pin' | string) {
    super(code);
    this.name = 'KeywrapError';
    this.code = code;
  }
}

export interface KdfHeader {
  name: 'scrypt';
  N: number;
  r: number;
  p: number;
  dkLen: number;
  /** hex */
  salt: string;
}

export interface CipherHeader {
  name: 'xchacha20poly1305';
  /** hex, 24 bytes */
  nonce: string;
}

const DEFAULT_N = 2 ** 16;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_DKLEN = 32;

export interface SealErrorCtor {
  new (code: string): Error;
}

interface SealHeader {
  format: string;
  v: number;
  kdf: KdfHeader;
  cipher: CipherHeader;
  [key: string]: unknown;
}

/**
 * Shared passphrase-seal internals used by keywrap and backup. All binary
 * fields are hex-encoded via @noble/hashes utils — pure JS, no Buffer.
 *
 * AAD is the UTF-8 of JSON.stringify(header) — every header field (format,
 * version, kdf params, cipher params, plus any caller-added cleartext
 * fields like accountId) is authenticated, so header tampering fails
 * decryption.
 */
export async function sealSecret(
  plaintext: Uint8Array,
  passphrase: string,
  headerBase: Record<string, unknown>,
  opts: { N?: number },
): Promise<Record<string, unknown> & { ciphertext: string }> {
  const kdf: KdfHeader = {
    name: 'scrypt',
    N: opts.N ?? DEFAULT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    dkLen: SCRYPT_DKLEN,
    salt: bytesToHex(randomBytes(16)),
  };
  const cipher: CipherHeader = {
    name: 'xchacha20poly1305',
    nonce: bytesToHex(randomBytes(24)),
  };
  const header = { ...headerBase, kdf, cipher };
  const key = await scryptAsync(passphrase, hexToBytes(kdf.salt), {
    N: kdf.N,
    r: kdf.r,
    p: kdf.p,
    dkLen: kdf.dkLen,
  });
  const aad = utf8ToBytes(JSON.stringify(header));
  const ciphertext = xchacha20poly1305(key, hexToBytes(cipher.nonce), aad).encrypt(plaintext);
  return { ...header, ciphertext: bytesToHex(ciphertext) };
}

/**
 * Open a sealed document. Throws ErrorClass('corrupt') for malformed input,
 * ErrorClass('unsupported') for unknown version/format, and
 * ErrorClass(authFailCode) for wrong passphrase or tampered header/body.
 */
export async function openSealed(
  text: string,
  passphrase: string,
  expectedFormat: string,
  ErrorClass: SealErrorCtor,
  authFailCode: string,
): Promise<{ header: SealHeader; plaintext: Uint8Array }> {
  let doc: Record<string, unknown>;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new ErrorClass('corrupt');
  }
  if (typeof doc !== 'object' || doc === null) throw new ErrorClass('corrupt');
  const { ciphertext, ...header } = doc as SealHeader & { ciphertext: unknown };
  const { kdf, cipher } = header;
  const HEX = /^[0-9a-fA-F]+$/;
  if (
    typeof ciphertext !== 'string' ||
    ciphertext.length === 0 ||
    ciphertext.length % 2 !== 0 ||
    !HEX.test(ciphertext) ||
    typeof header.format !== 'string' ||
    typeof kdf !== 'object' ||
    kdf === null ||
    (kdf as KdfHeader).name !== 'scrypt' ||
    typeof (kdf as KdfHeader).salt !== 'string' ||
    // salt: hex of >= 16 bytes
    (kdf as KdfHeader).salt.length < 32 ||
    (kdf as KdfHeader).salt.length % 2 !== 0 ||
    !HEX.test((kdf as KdfHeader).salt) ||
    // scrypt params pinned to what sealSecret writes; bounds stop a
    // hostile file from demanding unbounded work before the AAD check.
    !Number.isInteger((kdf as KdfHeader).N) ||
    ((kdf as KdfHeader).N & ((kdf as KdfHeader).N - 1)) !== 0 ||
    (kdf as KdfHeader).N < 2 ** 10 ||
    (kdf as KdfHeader).N > 2 ** 20 ||
    (kdf as KdfHeader).r !== SCRYPT_R ||
    (kdf as KdfHeader).p !== SCRYPT_P ||
    (kdf as KdfHeader).dkLen !== SCRYPT_DKLEN ||
    typeof cipher !== 'object' ||
    cipher === null ||
    (cipher as CipherHeader).name !== 'xchacha20poly1305' ||
    typeof (cipher as CipherHeader).nonce !== 'string' ||
    // xchacha20 nonce: hex of exactly 24 bytes
    (cipher as CipherHeader).nonce.length !== 48 ||
    !HEX.test((cipher as CipherHeader).nonce)
  ) {
    throw new ErrorClass('corrupt');
  }
  if (doc.v !== 1 || header.format !== expectedFormat) throw new ErrorClass('unsupported');
  let key: Uint8Array;
  let nonce: Uint8Array;
  try {
    key = await scryptAsync(passphrase, hexToBytes(kdf.salt), {
      N: kdf.N,
      r: kdf.r,
      p: kdf.p,
      dkLen: kdf.dkLen,
    });
    nonce = hexToBytes(cipher.nonce);
  } catch {
    throw new ErrorClass('corrupt');
  }
  const aad = utf8ToBytes(JSON.stringify(header));
  let plaintext: Uint8Array;
  try {
    plaintext = xchacha20poly1305(key, nonce, aad).decrypt(hexToBytes(ciphertext));
  } catch {
    throw new ErrorClass(authFailCode);
  }
  return { header, plaintext };
}

export function checkPin(pin: string): boolean {
  return typeof pin === 'string' && pin.length >= 6;
}

/**
 * Wrap a hex secret under a PIN. Output is a JSON document:
 * {format:'demos-keywrap',v:1,kdf:{name:'scrypt',N,r,p,dkLen,salt},
 *  cipher:{name:'xchacha20poly1305',nonce},ciphertext} — all binary fields
 * hex-encoded (no Buffer, Hermes-safe).
 */
export async function wrapSecret(secretHex: string, pin: string, opts?: { N?: number }): Promise<string> {
  if (!checkPin(pin)) throw new KeywrapError('weak-pin');
  const hex = secretHex.startsWith('0x') ? secretHex.slice(2) : secretHex;
  const sealed = await sealSecret(hexToBytes(hex), pin, { format: 'demos-keywrap', v: 1 }, opts ?? {});
  return JSON.stringify(sealed);
}

export async function unwrapSecret(wrapped: string, pin: string): Promise<string> {
  const { plaintext } = await openSealed(wrapped, pin, 'demos-keywrap', KeywrapError, 'wrong-pin');
  return bytesToHex(plaintext);
}

// Exported for tests/backups that need the decoded payload directly.
export function _decodePlaintext(bytes: Uint8Array): string {
  return bytesToUtf8(bytes);
}
