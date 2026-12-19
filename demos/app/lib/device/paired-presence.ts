import { randomBytes } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hashMessage, recoverPublicKey } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { dpapiProtect, dpapiUnprotect } from './dpapi';
import { getUnlocked, loadSigchain } from './keystore';
import { localPrivateAddresses, makePresenceResponder, supportsPairedPresence } from '../network/paired-presence';
import {
  makePresenceCode, presenceContext, presenceOfferMessage, presencePhoneMessage, readPresenceRequest,
  PRESENCE_KEY, type PresencePairing,
} from '../../../lib/core/records/paired-presence';
import { pubKeyToAddress, wrapContentKey } from '../../../lib/core/records/sealed';
import { createKeyedLock } from '../../../lib/core/records/keyed-lock';

const file = () => path.join(process.env.DEMOS_DATA_DIR || '.data', 'paired-presence.dpapi');
const configLock = createKeyedLock();
let cached: { blob: string; pairing: PresencePairing } | null = null;

export async function readPresencePairing(): Promise<PresencePairing | null> {
  if (!supportsPairedPresence()) return null;
  try {
    const blob = await readFile(file(), 'utf8');
    if (cached?.blob === blob) return cached.pairing;
    const raw = await dpapiUnprotect(blob);
    const pairing = JSON.parse(Buffer.from(raw, 'base64').toString()) as PresencePairing;
    if (!PRESENCE_KEY.test(pairing.key)) return null;
    cached = { blob, pairing };
    return pairing;
  } catch {
    cached = null;
    return null;
  }
}

async function isCurrent({ accountId, desktop, phone }: PresencePairing) {
  const { devices } = await loadSigchain(accountId);
  const pc = devices[desktop];
  const mobile = devices[phone];
  return pc?.entry.platform === 'windows' && pc.revokedAtSeq === undefined &&
    mobile?.entry.platform === 'android' && mobile.revokedAtSeq === undefined;
}

export async function enablePairedPresence(phone: string, request: string): Promise<string | null> {
  const u = getUnlocked();
  if (!u || !supportsPairedPresence() || !/^0x[a-f0-9]{40}$/.test(phone)) return null;
  const desktop = u.device.address.toLowerCase();
  if (desktop === phone) return null;
  const pairing = { key: randomBytes(32).toString('hex'), accountId: u.accountId, desktop, phone };
  const hosts = [...new Set(localPrivateAddresses().map(a => a.address))].slice(0, 3);
  const proof = readPresenceRequest(request);
  if (!hosts.length || !proof) return null;
  return configLock.run(file(), async () => {
    if (getUnlocked() !== u || !await isCurrent(pairing)) return null;
    const hash = hashMessage(presencePhoneMessage(u.accountId, phone, proof.expires));
    const pub = await recoverPublicKey({ hash, signature: proof.signature }).catch(() => null);
    if (!pub || pubKeyToAddress(pub) !== phone || getUnlocked() !== u || proof.expires < Date.now()) return null;
    const offer = { accountId: u.accountId, desktop, phone, hosts, expires: proof.expires };
    const { ephPub, wrapNonce, wrappedKey } = wrapContentKey(presenceContext(offer), pub, pairing.key);
    const wrap = { ephPub, wrapNonce, wrappedKey };
    const signature = await privateKeyToAccount(u.device.privateKey).signMessage({
      message: presenceOfferMessage({ ...offer, wrap }),
    });
    const blob = await dpapiProtect(Buffer.from(JSON.stringify(pairing)).toString('base64'));
    if (getUnlocked() !== u || offer.expires < Date.now()) return null;
    const tmp = `${file()}.${randomBytes(8).toString('hex')}.tmp`;
    await writeFile(tmp, blob, { mode: 0o600, flag: 'wx' });
    try {
      if (getUnlocked() !== u) return null;
      await rename(tmp, file());
      cached = { blob, pairing };
    } finally { await rm(tmp, { force: true }); }
    return makePresenceCode({ ...offer, wrap, signature });
  });
}

export async function disablePairedPresence() {
  const u = getUnlocked();
  if (!u || !supportsPairedPresence()) return false;
  return configLock.run(file(), async () => {
    if (getUnlocked() !== u) return false;
    await rm(file(), { force: true });
    cached = null;
    return true;
  });
}

export const respondToPairedPresence = makePresenceResponder({
  read: readPresencePairing,
  isLocked: () => supportsPairedPresence() && !getUnlocked(),
  isCurrent,
});
