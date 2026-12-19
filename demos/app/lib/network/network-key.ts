/**
 * ADR 085: this device's network key. A random secp256k1 key that belongs
 * to no account and appears in no sigchain. Everything this device does over
 * Tor (peer-auth on requests to .onion addresses, response proofs, relay
 * keys and peer exchange for requests that arrived through its onion
 * address) is signed with it, so a Tor address says nothing about who runs
 * the device. Stored in app data (0600), created on first use.
 */
import fs from 'fs';
import path from 'path';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { externalUrl } from './external-url';

export interface NetworkSigner { privateKey: string; did: string; address: string }

const ONION_HOST = /^[a-z2-7]{56}\.onion$/;
const state: { key?: NetworkSigner; dir?: string } = (globalThis as any).__demosNetworkKey ??= {};

function file() {
  return path.join(process.env.DEMOS_DATA_DIR || '.data', 'network-key.json');
}

export function networkSigner(): NetworkSigner {
  const target = file();
  if (state.key && state.dir === target) return state.key;
  let privateKey: string | undefined;
  try {
    const saved = JSON.parse(fs.readFileSync(target, 'utf8'));
    if (typeof saved?.privateKey === 'string' && /^0x[0-9a-f]{64}$/i.test(saved.privateKey)) privateKey = saved.privateKey;
  } catch { /* first use */ }
  if (!privateKey) {
    privateKey = generatePrivateKey();
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ privateKey }), { mode: 0o600 });
    fs.renameSync(tmp, target);
  }
  const address = privateKeyToAccount(privateKey as `0x${string}`).address.toLowerCase();
  state.dir = target;
  return state.key = { privateKey, address, did: `did:ethr:${address}` };
}

export function isOnionUrl(url: string): boolean {
  try { return ONION_HOST.test(new URL(url).hostname.toLowerCase()); } catch { return false; }
}

/** True when a request reached this node through its onion address. */
export function cameThroughTor(request: Request): boolean {
  try { return ONION_HOST.test(externalUrl(request).hostname.toLowerCase()); } catch { return false; }
}

/** The identity to answer a request with: the network key over Tor, else the given one. */
export function identityFor<T extends { privateKey: string; did: string }>(
  request: Request, otherwise: T | null,
): { privateKey: string; did: string } | null {
  return cameThroughTor(request) ? networkSigner() : otherwise;
}
