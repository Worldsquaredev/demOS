import { networkInterfaces } from 'node:os';
import {
  ipv4Number, isPrivateIpv4, makePresenceReply, verifyPresenceProbe, PRESENCE_WINDOW_MS,
} from '../../../lib/core/records/paired-presence';

export function supportsPairedPresence() {
  return process.platform === 'win32' && process.env.DEMOS_DESKTOP === '1' &&
    process.env.DEMOS_LAN_DISCOVERY !== '0';
}

export function samePrivateSubnet(remote: string, local: string, netmask: string): boolean {
  if (!isPrivateIpv4(remote) || !isPrivateIpv4(local) || remote === local) return false;
  const mask = ipv4Number(netmask);
  if (!mask || mask >= 0xfffffffe) return false;
  const a = ipv4Number(remote)!;
  const b = ipv4Number(local)!;
  const host = (a & ~mask) >>> 0;
  return host !== 0 && host !== (~mask >>> 0) && (a & mask) === (b & mask);
}

export function localPrivateAddresses() {
  return Object.values(networkInterfaces()).flatMap(interfaces => interfaces ?? [])
    .filter(address => address.family === 'IPv4' && !address.internal && isPrivateIpv4(address.address));
}

export function makePresenceResponder<P extends { key: string }>(deps: {
  read(): Promise<P | null>;
  isLocked(): boolean;
  isCurrent(pairing: P): Promise<boolean>;
  now?(): number;
}) {
  const now = deps.now ?? Date.now;
  const seen = new Map<string, number>();
  let busy = false;
  return async (probe: unknown) => {
    if (busy || !deps.isLocked()) return null;
    busy = true;
    try {
      const pairing = await deps.read();
      const ts = now();
      if (!pairing || !verifyPresenceProbe(pairing.key, probe, ts)) return null;
      for (const [id, expires] of seen) if (expires < ts) seen.delete(id);
      if (seen.has(probe.nonce) || seen.size >= 64 || !(await deps.isCurrent(pairing))) return null;
      const current = await deps.read();
      if (!current || current.key !== pairing.key || !deps.isLocked() ||
          !verifyPresenceProbe(pairing.key, probe, now())) return null;
      seen.set(probe.nonce, probe.ts + PRESENCE_WINDOW_MS);
      return makePresenceReply(pairing.key, probe, now());
    } finally { busy = false; }
  };
}
