import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import type { KeyWrap } from './sealed';

const PROBE = 'demos-presence-probe:1';
const REPLY = 'demos-presence-reply:1';
export const PRESENCE_WINDOW_MS = 30_000;
export const PRESENCE_KEY = /^[a-f0-9]{64}$/;
const ADDRESS = /^0x[a-f0-9]{40}$/;

type PresencePacket = { kind: typeof PROBE | typeof REPLY; nonce: string; ts: number; mac: string };

function macFor(key: string, { kind, nonce, ts }: Omit<PresencePacket, 'mac'>): string {
  return bytesToHex(hmac(sha256, hexToBytes(key), utf8ToBytes(`${kind}:${nonce}:${ts}`)));
}

function packet(kind: PresencePacket['kind'], key: string, nonce: string, ts: number): PresencePacket {
  const body = { kind, nonce, ts };
  return { ...body, mac: macFor(key, body) };
}

export function isPresenceProbe(value: unknown): value is PresencePacket {
  return !!value && typeof value === 'object' && (value as PresencePacket).kind === PROBE;
}

function verify(key: string, kind: PresencePacket['kind'], value: unknown, now: number): value is PresencePacket {
  if (!value || typeof value !== 'object') return false;
  const p = value as PresencePacket;
  if (p.kind !== kind || typeof p.nonce !== 'string' || !/^[a-f0-9]{32}$/.test(p.nonce) ||
      typeof p.mac !== 'string' || !PRESENCE_KEY.test(p.mac) || !Number.isSafeInteger(p.ts) ||
      Math.abs(now - p.ts) > PRESENCE_WINDOW_MS || !PRESENCE_KEY.test(key) || Object.keys(p).length !== 4) return false;
  const expected = macFor(key, p);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ p.mac.charCodeAt(i);
  return diff === 0;
}

export const makePresenceProbe = (key: string, now = Date.now()) =>
  packet(PROBE, key, bytesToHex(randomBytes(16)), now);
export function verifyPresenceProbe(key: string, probe: unknown, now = Date.now()): probe is PresencePacket {
  return verify(key, PROBE, probe, now);
}
export const makePresenceReply = (key: string, probe: PresencePacket, now = Date.now()) =>
  packet(REPLY, key, probe.nonce, now);
export const verifyPresenceReply = (key: string, probe: PresencePacket, reply: unknown, now = Date.now()) =>
  Math.abs(now - probe.ts) <= PRESENCE_WINDOW_MS &&
  verify(key, REPLY, reply, now) && probe.nonce === reply.nonce;

export function ipv4Number(ip: string): number | null {
  if (!/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(ip)) return null;
  const parts = ip.split('.').map(Number);
  return parts.some(part => part > 255) ? null : parts.reduce((n, part) => (n << 8) | part, 0) >>> 0;
}

export function isPrivateIpv4(ip: string): boolean {
  const n = ipv4Number(ip);
  return n !== null && (n >>> 24 === 10 || n >>> 20 === 0xac1 || n >>> 16 === 0xc0a8);
}

export type PresencePairing = { key: string; accountId: string; desktop: string; phone: string };
type PresenceOffer = Omit<PresencePairing, 'key'> & { hosts: string[]; expires: number };
type PresenceWrap = Omit<KeyWrap, 'accountId'>;
type PresenceCode = PresenceOffer & { wrap: PresenceWrap; signature: `0x${string}` };
const PREFIX = 'demos-presence:1:';
const SIGNATURE = /^0x[a-f0-9]{130}$/i;
export const PRESENCE_CODE_MS = 5 * 60_000;
const validExpiry = (expires: number, now: number) =>
  Number.isSafeInteger(expires) && expires >= now && expires <= now + PRESENCE_CODE_MS + PRESENCE_WINDOW_MS;

export const presencePhoneMessage = (accountId: string, phone: string, expires: number) =>
  `demos-presence-enroll-phone:1:${JSON.stringify([accountId, phone, expires])}`;

export function readPresenceRequest(text: string, now = Date.now()) {
  const parts = text.trim().split('.');
  const expires = Number(parts[0]);
  const signature = parts[1] as `0x${string}`;
  return parts.length === 2 && validExpiry(expires, now) && SIGNATURE.test(signature) ? { expires, signature } : null;
}

export const presenceContext = (o: PresenceOffer) =>
  `demos-presence-enroll-pc:1:${JSON.stringify([o.accountId, o.desktop, o.phone, o.hosts, o.expires])}`;

export const presenceOfferMessage = (o: PresenceOffer & { wrap: PresenceWrap }) =>
  `${presenceContext(o)}:${JSON.stringify([o.wrap.ephPub, o.wrap.wrapNonce, o.wrap.wrappedKey])}`;

export const makePresenceCode = (code: PresenceCode) => PREFIX + JSON.stringify(code);

export function readPresenceCode(text: string, now = Date.now()): PresenceCode | null {
  if (text.length > 1024 || !text.startsWith(PREFIX)) return null;
  try {
    const p = JSON.parse(text.slice(PREFIX.length)) as PresenceCode;
    if (typeof p.accountId !== 'string' || !p.accountId.startsWith('did:demos:') ||
        typeof p.desktop !== 'string' || !ADDRESS.test(p.desktop) ||
        typeof p.phone !== 'string' || !ADDRESS.test(p.phone) || p.phone === p.desktop ||
        !validExpiry(p.expires, now) ||
        !Array.isArray(p.hosts) || !p.hosts.length || p.hosts.length > 3 ||
        p.hosts.some(host => typeof host !== 'string' || !isPrivateIpv4(host)) ||
        typeof p.signature !== 'string' || !SIGNATURE.test(p.signature) ||
        typeof p.wrap?.ephPub !== 'string' || !/^04[a-f0-9]{128}$/.test(p.wrap.ephPub) ||
        typeof p.wrap.wrapNonce !== 'string' || !/^[a-f0-9]{48}$/.test(p.wrap.wrapNonce) ||
        typeof p.wrap.wrappedKey !== 'string' || !/^[a-f0-9]{96}$/.test(p.wrap.wrappedKey)) return null;
    return p;
  } catch { return null; }
}
