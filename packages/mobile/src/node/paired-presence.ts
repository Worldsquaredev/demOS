import { requireOptionalNativeModule } from 'expo-modules-core';
import * as SecureStore from 'expo-secure-store';
import { recoverMessageAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { getUnlocked, loadSigchain } from './account';
import {
  isPrivateIpv4, makePresenceProbe, PRESENCE_KEY, readPresenceCode, verifyPresenceReply,
  presenceContext, presenceOfferMessage, presencePhoneMessage, PRESENCE_CODE_MS, type PresencePairing,
} from '../vendor/core/records/paired-presence';
import { unwrapContentKey } from '../vendor/core/records/sealed';

type SavedPairing = PresencePairing & { hosts: string[] };
const STORE_KEY = 'demos.pairedPresence';
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const native = requireOptionalNativeModule<{
  checkPairedPresence?(host: string, message: string): Promise<string | null>;
}>('DemosBackgroundSync');
export const pairedPresenceAvailable = typeof native?.checkPairedPresence === 'function';

async function readPairing(): Promise<SavedPairing | null> {
  try {
    const raw = await SecureStore.getItemAsync(STORE_KEY, options);
    if (!raw) return null;
    const p = JSON.parse(raw) as SavedPairing;
    if (typeof p.key !== 'string' || !PRESENCE_KEY.test(p.key) || !Array.isArray(p.hosts) || !p.hosts.length || p.hosts.length > 3 ||
        !p.hosts.every(host => typeof host === 'string' && isPrivateIpv4(host))) return null;
    return p;
  } catch { return null; }
}

async function isCurrent(pairing: Omit<PresencePairing, 'key'>) {
  const u = getUnlocked();
  if (!u || u.accountId !== pairing.accountId || u.device.address.toLowerCase() !== pairing.phone) return false;
  const { devices } = await loadSigchain(u.accountId);
  const desktop = devices[pairing.desktop];
  const phone = devices[pairing.phone];
  return getUnlocked() === u && desktop?.entry.platform === 'windows' && desktop.revokedAtSeq === undefined &&
    phone?.entry.platform === 'android' && phone.revokedAtSeq === undefined;
}

export async function hasPairedPresence() {
  const pairing = await readPairing();
  return !!pairing && await isCurrent(pairing);
}

export async function createPairedPresenceRequest() {
  const u = getUnlocked();
  if (!pairedPresenceAvailable || !u) throw new Error('unavailable');
  const expires = Date.now() + PRESENCE_CODE_MS;
  const signature = await privateKeyToAccount(u.device.privateKey).signMessage({
    message: presencePhoneMessage(u.accountId, u.device.address.toLowerCase(), expires),
  });
  if (getUnlocked() !== u) throw new Error('locked');
  return `${expires}.${signature}`;
}

export async function savePairedPresence(text: string) {
  const code = readPresenceCode(text);
  const u = getUnlocked();
  if (!pairedPresenceAvailable || !u || !code || !await isCurrent(code)) throw new Error('invalid-pairing');
  const signer = await recoverMessageAddress({
    message: presenceOfferMessage(code), signature: code.signature,
  }).catch(() => null);
  if (signer?.toLowerCase() !== code.desktop ||
      getUnlocked() !== u || Date.now() > code.expires) throw new Error('invalid-pairing');
  const context = presenceContext(code);
  const key = unwrapContentKey(u.device.privateKey, context, { ...code.wrap, accountId: context });
  if (!key || !PRESENCE_KEY.test(key)) throw new Error('invalid-pairing');
  const { accountId, desktop, phone, hosts } = code;
  const pairing = { key, accountId, desktop, phone, hosts };
  revision += 1;
  await SecureStore.setItemAsync(STORE_KEY, JSON.stringify(pairing), options);
}

let revision = 0;
export async function forgetPairedPresence() {
  revision += 1;
  await SecureStore.deleteItemAsync(STORE_KEY, options);
}

export async function checkPairedPresence() {
  const u = getUnlocked();
  const start = revision;
  if (!u || !native?.checkPairedPresence) return false;
  const pairing = await readPairing();
  if (!pairing || !await isCurrent(pairing)) return false;
  for (const host of pairing.hosts) {
    if (getUnlocked() !== u || revision !== start) return false;
    const probe = makePresenceProbe(pairing.key);
    const raw = await native.checkPairedPresence(host, JSON.stringify(probe)).catch(() => null);
    if (!raw || raw.length > 256) continue;
    try {
      if (verifyPresenceReply(pairing.key, probe, JSON.parse(raw)) && await isCurrent(pairing) &&
          getUnlocked() === u && revision === start) return true;
    } catch { /* An unverified reply is not evidence of presence. */ }
  }
  return false;
}
