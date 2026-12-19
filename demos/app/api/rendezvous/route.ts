import {
  newChallenge, verifySignedResponse, RESPONSE_CHALLENGE_HEADER,
  type DhtNodeRecord,
} from '../../../lib/core/records/dht';
import {
  RENDEZVOUS_MAX_RECORD_BYTES, RENDEZVOUS_MAX_RESULTS, rendezvousOriginAllowed, verifyRendezvousContact,
} from '../../../lib/core/records/rendezvous';
import { dialledUrl } from '../../lib/network/dht';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CHALLENGE_TTL = 30_000;
const MAX_CHALLENGES = 256;
const MAX_LEASES = 256;
const challenges = new Map<string, number>();
const leases = new Map<string, DhtNodeRecord>();
let offset = 0;

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function enabled() {
  return process.env.DEMOS_RENDEZVOUS_NODE === '1';
}

function prune(now: number) {
  for (const [nonce, expires] of challenges) if (expires <= now) challenges.delete(nonce);
  for (const [did, record] of leases) if (record.expires <= now) leases.delete(did);
}

export function GET(request: Request) {
  if (!enabled()) return reply(null, 404);
  const now = Date.now();
  prune(now);
  if (new URL(request.url).searchParams.get('register') === '1') {
    if (challenges.size >= MAX_CHALLENGES) return reply(null, 429);
    const challenge = newChallenge();
    challenges.set(challenge, now + CHALLENGE_TTL);
    return reply({ challenge });
  }
  const contacts = [...leases.values()];
  const page = Array.from({ length: Math.min(contacts.length, RENDEZVOUS_MAX_RESULTS) },
    (_, i) => contacts[(offset + i) % contacts.length]);
  offset = contacts.length ? (offset + page.length) % contacts.length : 0;
  return reply(page);
}

async function readRegistration(request: Request): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Missing registration');
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) return body + decoder.decode();
    bytes += chunk.value.length;
    if (bytes > RENDEZVOUS_MAX_RECORD_BYTES) {
      void reader.cancel();
      throw new Error('Oversized registration');
    }
    body += decoder.decode(chunk.value, { stream: true });
  }
}

export async function POST(request: Request) {
  if (!enabled()) return reply(null, 404);
  prune(Date.now());
  const challenge = request.headers.get(RESPONSE_CHALLENGE_HEADER);
  if (!challenge || !challenges.delete(challenge)) return reply(null, 401);
  try {
    const body = await readRegistration(request);
    const lab = process.env.DEMOS_LAB_RENDEZVOUS_NODE === '1';
    const publicOrigin = process.env.DEMOS_RENDEZVOUS_PUBLIC_ORIGIN;
    if (publicOrigin && !rendezvousOriginAllowed(publicOrigin, lab)) return reply(null, 503);
    const url = dialledUrl(request);
    const signedUrl = publicOrigin ? publicOrigin + url.pathname + url.search : url.href;
    const contact = await verifyRendezvousContact(JSON.parse(body), origin => rendezvousOriginAllowed(origin, lab));
    if (!contact || !(await verifySignedResponse(contact.did, signedUrl, challenge, body, request.headers))) {
      return reply(null, 401);
    }
    const now = Date.now();
    prune(now);
    if (contact.expires <= now) return reply(null, 401);
    const prior = leases.get(contact.did);
    if (prior && prior.issued >= contact.issued) return reply(null, 409);
    if (!prior && leases.size >= MAX_LEASES) return reply(null, 429);
    leases.set(contact.did, contact);
    return reply({ expires: contact.expires }, 201);
  } catch { return reply(null, 400); }
}
