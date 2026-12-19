/**
 * Device-linking protocol (M1d): QR payload format, request MACs and the
 * human comparison code. Shared between the desktop server and Android
 * (vendored via sync-vendor.cjs) — pure TS, no Node or DOM APIs.
 *
 * Every LAN request body is JSON with `mac` = hex HMAC-SHA256(secret,
 * canonical JSON of the body minus `mac`). The secret only ever travels
 * through the QR image, so plain HTTP on the LAN is acceptable — the
 * payloads are public data (sigchain links, profile, device addresses).
 */
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils';

export type LinkMode = 'add-phone' | 'join-from-phone';

export interface LinkUri {
  mode: LinkMode;
  /** 32-byte secret, base64url in the URI. */
  secret: string;
  /** comma-separated ip:port list, max 3. */
  hosts: string[];
  /** desktop device address (lowercase 0x). */
  desktopAddress: string;
  /** account DID when the desktop already has one (mode A). */
  accountId: string;
}

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_ALPHABET[a >> 2]
      + B64_ALPHABET[((a & 3) << 4) | (b >> 4)]
      + (i + 1 < bytes.length ? B64_ALPHABET[((b & 15) << 2) | (c >> 6)] : '=')
      + (i + 2 < bytes.length ? B64_ALPHABET[c & 63] : '=');
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let acc = 0;
  let o = 0;
  for (const ch of clean) {
    const v = B64_ALPHABET.indexOf(ch);
    if (v < 0) throw new Error('invalid base64');
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
    }
  }
  return out;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(b64u: string): Uint8Array {
  return base64ToBytes(b64u.replace(/-/g, '+').replace(/_/g, '/'));
}

export function newLinkSecret(): string {
  return base64UrlEncode(randomBytes(32));
}

export function buildLinkUri(u: LinkUri): string {
  const params = new URLSearchParams();
  params.set('m', u.mode);
  params.set('s', u.secret);
  params.set('h', u.hosts.join(','));
  params.set('d', u.desktopAddress);
  params.set('a', u.accountId);
  return `demos-link:1?${params.toString()}`;
}

export function parseLinkUri(uri: string): LinkUri {
  const trimmed = uri.trim();
  if (!trimmed.startsWith('demos-link:1?')) throw new Error('not-a-link-uri');
  // Accept ';' as a param separator too — Android `input text` can't
  // emit '&', so the dev paste path and any hand-typed link use ';'.
  const params = new URLSearchParams(trimmed.slice('demos-link:1?'.length).replace(/;/g, '&'));
  const mode = params.get('m');
  if (mode !== 'add-phone' && mode !== 'join-from-phone') throw new Error('bad-mode');
  const secret = params.get('s') ?? '';
  const secretBytes = base64UrlDecode(secret);
  if (secretBytes.length !== 32) throw new Error('bad-secret');
  const hosts = (params.get('h') ?? '').split(',').filter(Boolean).slice(0, 3);
  if (!hosts.length || !hosts.every((h) => /^[\d.a-zA-Z-]+:\d+$/.test(h))) throw new Error('bad-hosts');
  const desktopAddress = (params.get('d') ?? '').toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(desktopAddress)) throw new Error('bad-desktop-address');
  const accountId = params.get('a') ?? '';
  if (accountId && !accountId.startsWith('did:demos:')) throw new Error('bad-account');
  return { mode, secret, hosts, desktopAddress, accountId };
}

/** Canonical JSON: sorted keys, no whitespace, JSON.stringify-compatible
 * semantics (undefined object values skipped, undefined array elements
 * become null) so MACs survive a JSON round trip. */
export function canonicalJson(value: unknown): string {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.keys(value as Record<string, unknown>)
    .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`);
  return `{${entries.join(',')}}`;
}

export function linkMac(secret: string, body: Record<string, unknown>): string {
  const { mac: _drop, ...rest } = body;
  return bytesToHex(hmac(sha256, base64UrlDecode(secret), utf8ToBytes(canonicalJson(rest))));
}

export function verifyLinkMac(secret: string, body: Record<string, unknown>): boolean {
  const mac = body.mac;
  if (typeof mac !== 'string' || !/^[0-9a-f]{64}$/i.test(mac)) return false;
  const expected = linkMac(secret, body);
  // Constant-time-ish compare for our threat model (LAN, 5-min secret).
  return expected.toLowerCase() === mac.toLowerCase();
}

/** 6-digit code both screens show for the user to compare. */
export function comparisonCode(secret: string, deviceAddress: string): string {
  const digest = sha256(new Uint8Array([...base64UrlDecode(secret), ...utf8ToBytes(deviceAddress.toLowerCase())]));
  const n = ((digest[0] << 16) | (digest[1] << 8) | digest[2]) % 1_000_000;
  return n.toString().padStart(6, '0');
}

export { hexToBytes, bytesToHex };
