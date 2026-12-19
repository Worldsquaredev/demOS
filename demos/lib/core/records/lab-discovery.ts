import { bytesToHex, randomBytes } from '@noble/hashes/utils';
import { keccak256, recoverMessageAddress, stringToHex } from 'viem';
import { peerOrigin } from './peers';

export const DISCOVERY_PATH = '/v1/demos-public-sync';
export const DISCOVERY_CHALLENGE = 'labDiscoveryChallenge';
const MAX_TTL_MS = 60_000;
const DID = /^did:ethr:0x[0-9a-f]{40}$/;

export interface DiscoveryContact {
  origin: string;
  did: string;
  expires: number;
}

/** Disposable lab only: never turn an announcement into an external dial. */
export function labDiscoveryOrigin(value: string): string | null {
  const origin = peerOrigin(value);
  if (!origin || !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) return null;
  const port = Number(new URL(origin).port);
  return port > 1023 && (port < 43179 || port > 43183) ? origin : null;
}

export function discoveryServices(value?: string): string[] {
  return [...new Set((value ?? '').split(',').map(v => labDiscoveryOrigin(v.trim()))
    .filter((v): v is string => v !== null))].slice(0, 4);
}

export function discoveryAnnouncementMessage({ origin, did, expires }: DiscoveryContact): string {
  return JSON.stringify(['demos-lab-discovery-v1', origin, did, expires]);
}

async function signedBy(did: string, message: string, signature: unknown): Promise<boolean> {
  if (typeof signature !== 'string' || !/^0x[0-9a-f]{130}$/i.test(signature)) return false;
  const address = await recoverMessageAddress({ message, signature: signature as `0x${string}` }).catch(() => '');
  return did === `did:ethr:${address.toLowerCase()}`;
}

export async function lookupDiscoveryContacts(
  services: string[],
  request: (url: string) => Promise<{ ok: boolean; text(): Promise<string> }>,
): Promise<DiscoveryContact[]> {
  const lists = await Promise.all(services.map(async service => {
    try {
      const response = await request(service + DISCOVERY_PATH);
      if (!response.ok) return [];
      const raw = await response.text();
      if (raw.length > 16_384) return [];
      const entries = JSON.parse(raw);
      if (!Array.isArray(entries)) return [];
      const out: DiscoveryContact[] = [];
      const now = Date.now();
      for (const entry of entries.slice(0, 8)) {
        const { origin, did, expires, signature } = entry ?? {};
        if (typeof origin !== 'string' || labDiscoveryOrigin(origin) !== origin || services.includes(origin) ||
            typeof did !== 'string' || !DID.test(did) ||
            !Number.isSafeInteger(expires) || expires <= now || expires > now + MAX_TTL_MS) continue;
        const contact = { origin, did, expires };
        if (await signedBy(did, discoveryAnnouncementMessage(contact), signature)) out.push(contact);
      }
      return out;
    } catch {
      return [];
    }
  }));
  return [...new Map(lists.flat().map(p => [`${p.origin}|${p.did}`, p])).values()].slice(0, 3);
}

export function discoveryPageUrl(url: string): string {
  return `${url}&${DISCOVERY_CHALLENGE}=${bytesToHex(randomBytes(16))}`;
}

export function discoveryPageMessage(url: string, page: unknown): string {
  return JSON.stringify(['demos-lab-public-sync-v1', url, keccak256(stringToHex(JSON.stringify(page)))]);
}

export async function verifiedDiscoveryPage(contact: DiscoveryContact, url: string, body: any) {
  if (!Array.isArray(body?.page?.data) ||
      !(await signedBy(contact.did, discoveryPageMessage(url, body.page), body.proof))) {
    throw new Error('Discovery peer did not prove its advertised identity');
  }
  if (Date.now() >= contact.expires) throw new Error('Discovery contact expired');
  return body.page;
}
