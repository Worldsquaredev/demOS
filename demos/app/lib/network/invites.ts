/**
 * Group invite links on the desktop (owner, 2026-12-19; core rules in
 * lib/core/records/invite-link.ts, same behaviour as the phone's
 * src/node/invites.ts). Link state and this device's outgoing join requests
 * live in app data (invite-links.json, invite-joins.json).
 */
import fs from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import {
  encodeInviteLink, decodeInviteLink, presentToken, decideRequest, pruneInvites,
  INVITE_TTL_MS, DID_DEMOS, type InviteState, type InviteLink, type RequestAnswer,
} from '../../../lib/core/records/invite-link';
import { torSupportOrigin } from './tor-routes';

const dir = () => process.env.DEMOS_DATA_DIR || '.data';
function read<T>(name: string, fallback: T): T {
  try { return JSON.parse(fs.readFileSync(path.join(dir(), name), 'utf8')) as T; } catch { return fallback; }
}
function write(name: string, value: unknown) {
  fs.mkdirSync(dir(), { recursive: true });
  const file = path.join(dir(), name);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}
const LINKS = 'invite-links.json';
const JOINS = 'invite-joins.json';

/* ------------------------------- inviter -------------------------------- */

export async function createInviteLink(communityId: string, userId: string): Promise<{ link: string; public: boolean }> {
  const { communityStorage } = await import('../hybrid-storage-community');
  const community = await communityStorage.get(communityId);
  if (!community) throw new InviteError('Community not found', 404);
  if (communityId === 'global') throw new InviteError('Everyone is already in Global.', 400);
  if (!(community.memberIds ?? []).includes(userId) && community.createdById !== userId) {
    throw new InviteError('Only members can invite people.', 403);
  }
  const onion = torSupportOrigin();
  if (!onion) throw new InviteError('People reach you through Tor, which has not connected yet. Try again in a minute.', 409);
  const isPublic = community.visibility !== 'private';
  const base: InviteLink = { c: communityId, n: String(community.name ?? '').slice(0, 80), p: isPublic, o: onion };
  if (isPublic) return { link: encodeInviteLink(base), public: true };
  const token = randomBytes(16).toString('hex');
  const now = Date.now();
  const links = pruneInvites(read<InviteState[]>(LINKS, []), now);
  write(LINKS, [...links, { token, communityId, name: base.n, createdAt: now, expiresAt: now + INVITE_TTL_MS }]);
  return { link: encodeInviteLink({ ...base, t: token }), public: false };
}

export function joinRequests(communityId: string): InviteState[] {
  return read<InviteState[]>(LINKS, [])
    .filter((x) => x.communityId === communityId && x.request)
    .sort((a, b) => b.request!.at - a.request!.at);
}

export async function decideJoinRequest(communityId: string, token: string, approve: boolean): Promise<boolean> {
  const inv = read<InviteState[]>(LINKS, []).find((x) => x.token === token && x.communityId === communityId);
  if (!inv?.request || inv.request.status !== 'pending') return false;
  if (approve) {
    const { communityStorage } = await import('../hybrid-storage-community');
    await communityStorage.invite(communityId, inv.request.accountId);
  }
  write(LINKS, decideRequest(read<InviteState[]>(LINKS, []), token, approve));
  return true;
}

/** POST /api/invite/request (peer-authenticated by the route). */
export function handleInviteRequest(body: unknown): { status: RequestAnswer } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.token !== 'string' || typeof b.communityId !== 'string' ||
      typeof b.accountId !== 'string' || !DID_DEMOS.test(b.accountId)) return { status: 'unknown' };
  const now = Date.now();
  const r = presentToken(pruneInvites(read<InviteState[]>(LINKS, []), now), {
    token: b.token, communityId: b.communityId, accountId: b.accountId,
    displayName: typeof b.displayName === 'string' ? b.displayName : '',
  }, now);
  write(LINKS, r.invites);
  return { status: r.answer };
}

/* -------------------------------- joiner -------------------------------- */

export interface JoinAttempt { link: InviteLink; at: number; status: RequestAnswer | 'sending'; error?: string }

export async function redeemInviteLink(
  text: string, me: { accountId: string; displayName: string },
): Promise<{ link: InviteLink; status: JoinAttempt['status']; error?: string } | null> {
  const link = decodeInviteLink(text);
  if (!link) return null;
  if (link.o !== torSupportOrigin()) {
    const { addCandidate } = await import('./discovery');
    addCandidate({ origin: link.o, did: '', source: 'configured' });
  }
  if (link.p) return { link, status: 'approved' };
  const attempt: JoinAttempt = { link, at: Date.now(), status: 'sending' };
  write(JOINS, [...read<JoinAttempt[]>(JOINS, []).filter((j) => j.link.t !== link.t), attempt].slice(-20));
  const next = await sendJoinRequest(attempt, me);
  return { link, status: next.status, error: next.error };
}

async function sendJoinRequest(attempt: JoinAttempt, me: { accountId: string; displayName: string }): Promise<JoinAttempt> {
  const url = `${attempt.link.o}/api/invite/request`;
  let next: JoinAttempt;
  try {
    const { default: hybridStorage } = await import('../hybrid-storage');
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await hybridStorage.peerAuthHeaders(url)) },
      body: JSON.stringify({ token: attempt.link.t, communityId: attempt.link.c, accountId: me.accountId, displayName: me.displayName }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = res.ok ? await res.json().catch(() => null) as { status?: RequestAnswer } | null : null;
    next = body?.status ? { ...attempt, status: body.status, error: undefined }
      : { ...attempt, error: `The inviting device answered HTTP ${res.status}.` };
  } catch {
    next = { ...attempt, error: 'That device can\u2019t be reached right now (it may be off, offline or not supporting the network).' };
  }
  write(JOINS, read<JoinAttempt[]>(JOINS, []).map((j) => (j.link.t === attempt.link.t ? next : j)));
  return next;
}

const lastTry = new Map<string, number>();
/** This device's join requests; unanswered or pending ones are re-sent
 *  (at most once a minute each) whenever the list is read. */
export async function pendingJoins(me: { accountId: string; displayName: string } | null): Promise<JoinAttempt[]> {
  const joins = read<JoinAttempt[]>(JOINS, []);
  if (me) {
    for (const j of joins) {
      if (!j.link.t || (j.status !== 'sending' && j.status !== 'pending')) continue;
      if (Date.now() - (lastTry.get(j.link.t) ?? 0) < 60_000) continue;
      lastTry.set(j.link.t, Date.now());
      await sendJoinRequest(j, me);
    }
  }
  return read<JoinAttempt[]>(JOINS, []);
}

export class InviteError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
