/**
 * Device linking, phone side (M1d). The phone always scans the desktop's
 * QR — plain HTTP on the LAN is fine because every body is MAC'd with a
 * secret that only travels through the QR.
 */
import {
  addDevice,
  comparisonCode,
  linkMac,
  parseLinkUri,
  resolveSigchain,
  verifyLinkMac,
} from '../vendor/core/identity';
import type { LinkUri, SigchainLinkData } from '../vendor/core/identity';
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { generateDeviceKey } from '../vendor/core/identity';
import { privateKeyToAccount } from 'viem/accounts';
import {
  biometricAvailable,
  loadSigchain,
  storeSigchainLink,
  getChainLinks,
  getProfileRecord,
  finalizeLinkedJoin,
  getUnlocked,
  unlock,
} from './account';
import { randomBytes, bytesToHex } from '@noble/hashes/utils';
import { fetchWithDeadline } from './deadlines';

async function post(hosts: string[], path: string, body: unknown, timeoutMs = 3000): Promise<any> {
  let lastErr: unknown = new Error('no-hosts');
  for (const h of hosts) {
    try {
      const res = await fetchWithDeadline(`http://${h}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }, timeoutMs);
      const json = await res.json().catch(() => ({}));
      if (res.ok) return json;
      lastErr = new Error(json.error ?? `http-${res.status}`);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

async function get(hosts: string[], path: string, timeoutMs = 3000): Promise<any> {
  let lastErr: unknown = new Error('no-hosts');
  for (const h of hosts) {
    try {
      const res = await fetchWithDeadline(`http://${h}${path}`, {}, timeoutMs);
      const json = await res.json().catch(() => ({}));
      if (res.ok) return json;
      lastErr = new Error(json.error ?? `http-${res.status}`);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

/** Mode A — this phone joins a desktop's account. Scanned URI → request
 * → returns {code, deviceAddress} so the UI can show the comparison code
 * while polling for approval. */
export async function linkRequestAddPhone(uriText: string, deviceLabel: string) {
  const u = parseLinkUri(uriText);
  if (u.mode !== 'add-phone') throw new Error('This code is for linking a computer, not a phone.');
  const device = generateDeviceKey();
  const nonce = bytesToHex(randomBytes(8));
  const account = privateKeyToAccount(device.privateKey);
  const sig = await account.signMessage({ message: `demos-link-request:${device.address}:${nonce}` });
  const body = { deviceAddress: device.address, label: deviceLabel, platform: 'android', nonce, sig };
  (body as any).mac = linkMac(u.secret, body);
  await post(u.hosts, '/api/link/request', body);
  return { uri: u, device, nonce, code: comparisonCode(u.secret, device.address) };
}

/** Poll the desktop until the phone's device is approved; returns the
 * bundle for finalizeLinkJoin. */
export async function pollApproval(u: LinkUri, nonce: string): Promise<any> {
  const json = await get(u.hosts, `/api/link/status?nonce=${encodeURIComponent(nonce)}`, 3500);
  if (!verifyLinkMac(u.secret, json)) throw new Error('bad-mac');
  if (json.state !== 'approved') return null;
  return json;
}

/** Finish mode A: verify the chain includes this device, store the
 * links + profile, seal the key, unlock. */
export async function finishAddPhone(opts: {
  uri: LinkUri;
  devicePrivateKey: string;
  bundle: { links: SignedObject<SigchainLinkData>[]; profile: SignedObject<unknown> | null; displayName: string };
  deviceLabel: string;
  pin?: string;
}) {
  const state = await resolveSigchain(opts.bundle.links);
  const device = (await import('../vendor/core/identity')).deviceKeyFromPrivate(opts.devicePrivateKey);
  const entry = state.devices[device.address];
  if (!entry || entry.revokedAtSeq !== undefined) throw new Error('not-in-chain');
  const protection = (await biometricAvailable()) ? 'device-credential' : 'pin';
  await finalizeLinkedJoin({
    device,
    deviceLabel: opts.deviceLabel,
    displayName: opts.bundle.displayName,
    accountId: state.accountId,
    links: opts.bundle.links,
    profile: opts.bundle.profile,
    protection,
    pin: opts.pin,
  });
  // ADR 012: the URI's hosts are the desktop's LAN endpoints — merge as
  // candidates and, when no peer exists, adopt the first that answers.
  // Best-effort: the link is already complete, so this never throws.
  // The adopter is registered by node.ts at startup — a registered
  // callback avoids a link.ts → node.ts import (see the sigchain hook).
  try {
    if (peerAdopter) await peerAdopter(opts.uri.hosts, `did:ethr:${opts.uri.desktopAddress}`);
  } catch { /* peer adoption is best-effort */ }
}

// Registered by node.ts — keeps link.ts (like account.ts) free of
// node.ts imports while still letting link completion adopt a peer.
let peerAdopter: ((hosts: string[], did: string) => Promise<unknown>) | null = null;
export function setLinkPeerAdopter(fn: (hosts: string[], did: string) => Promise<unknown>): void {
  peerAdopter = fn;
}

/** Mode B — the desktop scanned this phone's account: the phone asks for
 * the desktop's device entry to show the confirm screen. */
export async function linkRequestJoin(uriText: string) {
  const u = parseLinkUri(uriText);
  if (u.mode !== 'join-from-phone') throw new Error('This code is for linking a phone, not a computer.');
  const body = { mode: 'join-from-phone', nonce: bytesToHex(randomBytes(8)) };
  (body as any).mac = linkMac(u.secret, body);
  const resp = await post(u.hosts, '/api/link/request', body);
  if (!verifyLinkMac(u.secret, resp)) throw new Error('bad-mac');
  return { uri: u, desktop: { deviceAddress: resp.deviceAddress, label: resp.label, platform: resp.platform }, code: comparisonCode(u.secret, resp.deviceAddress) };
}

/** Mode B confirm (after user matches codes): add the desktop device to
 * this account's chain and ship the updated chain + profile back. */
export async function linkConfirmJoin(opts: {
  uri: LinkUri;
  desktop: { deviceAddress: string; label: string };
  pin?: string;
}) {
  const u = getUnlocked();
  if (!u) throw new Error('locked');
  // Deliberate confirmation: re-run the unlock (biometric prompt or PIN).
  await unlock(opts.pin);
  const state = await loadSigchain(u.accountId);
  if (state.devices[opts.desktop.deviceAddress.toLowerCase()]) throw new Error('already-linked');
  const link = await addDevice(state, u.device, {
    address: opts.desktop.deviceAddress.toLowerCase(),
    label: opts.desktop.label,
    platform: 'windows',
  });
  await storeSigchainLink(link);
  const body = {
    links: await getChainLinks(u.accountId),
    profile: await getProfileRecord(u.accountId),
    displayName: u.displayName,
  };
  (body as any).mac = linkMac(opts.uri.secret, body);
  await post(opts.uri.hosts, '/api/link/complete', body);
}
