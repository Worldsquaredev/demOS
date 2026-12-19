import {
  isChallenge, signNodeRecord, signResponse, verifyNodeRecord,
  RESPONSE_CHALLENGE_HEADER, RESPONSE_DID_HEADER, RESPONSE_PROOF_HEADER,
  type DhtNodeRecord, type OriginPolicy,
} from './dht';
import { labDiscoveryOrigin } from './lab-discovery';
import { contactOrigin } from './peers';

export const RENDEZVOUS_PATH = '/api/rendezvous';
export const RENDEZVOUS_LEASE_MS = 5 * 60_000;
export const RENDEZVOUS_MAX_RESULTS = 8;
export const RENDEZVOUS_MAX_RECORD_BYTES = 1024;
// Add the steward's verified desktop HTTPS origin here when it is ready.
export const SHIPPED_RENDEZVOUS_NODES: readonly string[] = [];
export const DEFAULT_RENDEZVOUS_NODES = SHIPPED_RENDEZVOUS_NODES.join(',');

export interface RendezvousConfig {
  services: string[];
  acceptsPeer: OriginPolicy;
}

export function rendezvousOriginAllowed(origin: string, lab: boolean): boolean {
  if (lab) return labDiscoveryOrigin(origin) === origin;
  if (contactOrigin(origin) !== origin) return false;
  const host = new URL(origin).hostname.toLowerCase().replace(/\.$/, '');
  return host.includes('.') && !/^[\d.]+$/.test(host) && !host.includes(':') &&
    !host.endsWith('.localhost') && !host.endsWith('.local');
}

export function rendezvousConfig(configured = DEFAULT_RENDEZVOUS_NODES, lab?: string): RendezvousConfig {
  const isLab = lab !== undefined;
  const acceptsPeer = (origin: string) => rendezvousOriginAllowed(origin, isLab);
  const services = [...new Set((lab ?? configured).split(',').map(origin => origin.trim())
    .filter(acceptsPeer))].slice(0, 4);
  return { services, acceptsPeer };
}

type Request = (url: string, init: RequestInit) => Promise<{ ok: boolean; text(): Promise<string> }>;
type Active = () => boolean | Promise<boolean>;

export async function lookupRendezvous(
  config: RendezvousConfig, active: Active, request: Request,
): Promise<DhtNodeRecord[]> {
  const lists = await Promise.all(config.services.map(async service => {
    try {
      if (!(await active())) return [];
      const response = await request(service + RENDEZVOUS_PATH, { redirect: 'error' });
      if (!response.ok || !(await active())) return [];
      const raw = await response.text();
      if (raw.length > RENDEZVOUS_MAX_RECORD_BYTES * RENDEZVOUS_MAX_RESULTS) return [];
      const records: unknown = JSON.parse(raw);
      if (!Array.isArray(records) || !(await active())) return [];
      const verified = await Promise.all(records.slice(0, RENDEZVOUS_MAX_RESULTS).map(record =>
        verifyRendezvousContact(record, origin => config.acceptsPeer(origin) && !config.services.includes(origin))));
      return verified.filter((record): record is DhtNodeRecord => record !== null);
    } catch { return []; }
  }));
  const contacts = new Map<string, DhtNodeRecord>();
  for (const contact of lists.flat()) {
    const prior = contacts.get(contact.did);
    if (!prior || prior.issued < contact.issued) contacts.set(contact.did, contact);
  }
  return await active() ? [...contacts.values()] : [];
}

export async function verifyRendezvousContact(record: unknown, acceptsPeer: OriginPolicy, now = Date.now()) {
  const contact = await verifyNodeRecord(record, acceptsPeer, now);
  return contact && contact.expires > contact.issued &&
    contact.expires - contact.issued <= RENDEZVOUS_LEASE_MS ? contact : null;
}

export async function registerRendezvousContact(
  config: RendezvousConfig, origin: string, privateKey: string,
  active: Active, request: Request,
): Promise<void> {
  if (!config.acceptsPeer(origin) || config.services.includes(origin)) return;
  await Promise.all(config.services.map(async service => {
    try {
      if (!(await active())) return;
      const url = service + RENDEZVOUS_PATH;
      const response = await request(url + '?register=1', { redirect: 'error' });
      if (!response.ok) return;
      const raw = await response.text();
      if (raw.length > RENDEZVOUS_MAX_RECORD_BYTES) return;
      const { challenge } = JSON.parse(raw);
      if (!isChallenge(challenge)) return;
      const body = JSON.stringify(await signNodeRecord(privateKey, origin, Date.now(), RENDEZVOUS_LEASE_MS));
      const { did, proof } = await signResponse(privateKey, url, challenge, body);
      if (!(await active())) return;
      await request(url, {
        method: 'POST', redirect: 'error', body,
        headers: {
          'Content-Type': 'application/json', [RESPONSE_CHALLENGE_HEADER]: challenge,
          [RESPONSE_DID_HEADER]: did, [RESPONSE_PROOF_HEADER]: proof,
        },
      });
    } catch { /* Registration is advisory; the next lease refresh retries. */ }
  }));
}
