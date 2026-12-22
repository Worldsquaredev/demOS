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
  encodeInviteLink, decodeInviteLink, presentToken, decideRequest, pruneInvites, inviteWebLink, inviteShareMessage,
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

/** The link to share (a demos.us.com/join web address, owner 2026-12-21),
 *  a message that explains it, and whether the group is public. */
export async function createInviteLink(communityId: string, userId: string): Promise<{ link: string; message: string; public: boolean }> {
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
  const made = (link: InviteLink) => ({ link: inviteWebLink(link), message: inviteShareMessage(link, inviteWebLink(link)), public: link.p });
  if (isPublic) return made(base);
  const token = randomBytes(16).toString('hex');
  const now = Date.now();
  const links = pruneInvites(read<InviteState[]>(LINKS, []), now);
  write(LINKS, [...links, { token, communityId, name: base.n, createdAt: now, expiresAt: now + INVITE_TTL_MS }]);
  return made({ ...base, t: token });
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

/** 'joined': this device wrote the membership itself once the request was
 *  approved and the group's invite reached it (owner, 2026-12-21: no button
 *  press). `notified` is set once the person has been told. */
export interface JoinAttempt { link: InviteLink; at: number; status: RequestAnswer | 'sending' | 'joined'; error?: string; joinedAt?: number; notified?: boolean }

export async function redeemInviteLink(
  text: string, me: { accountId: string; displayName: string },
): Promise<{ link: InviteLink; status: JoinAttempt['status']; error?: string } | null> {
  const link = decodeInviteLink(text);
  if (!link) return null;
  if (link.o !== torSupportOrigin()) {
    const { addCandidate } = await import('./discovery');
    addCandidate({ origin: link.o, did: '', source: 'configured' });
  }
  if (link.p) {
    // A public link joins as soon as the group reaches this device.
    write(JOINS, [...read<JoinAttempt[]>(JOINS, []).filter((j) => j.link.t || j.link.c !== link.c), { link, at: Date.now(), status: 'approved' as const }].slice(-20));
    return { link, status: 'approved' };
  }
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
  if (me) await completeApprovedJoins(me.accountId);
  return read<JoinAttempt[]>(JOINS, []);
}

/** Approved requests (and public links) become memberships here, without a
 *  button press: the ordinary `membership` record, under the shared rules.
 *  A private group can only be joined once its `invite` for this account has
 *  arrived, so until then the attempt simply stays approved and is retried. */
export async function completeApprovedJoins(accountId: string): Promise<void> {
  const joins = read<JoinAttempt[]>(JOINS, []);
  if (!joins.some((j) => j.status === 'approved')) return;
  const { communityStorage } = await import('../hybrid-storage-community');
  let changed = false;
  const next: JoinAttempt[] = [];
  for (const j of joins) {
    if (j.status !== 'approved') { next.push(j); continue; }
    const community = await communityStorage.get(j.link.c).catch(() => null);
    if (!community) { next.push(j); continue; }
    if ((community.memberIds ?? []).includes(accountId)) { next.push({ ...j, status: 'joined', joinedAt: Date.now() }); changed = true; continue; }
    try {
      const joined = await communityStorage.join(j.link.c, accountId);
      const ok = !!joined && (joined.memberIds ?? []).includes(accountId);
      next.push(ok ? { ...j, status: 'joined', joinedAt: Date.now() } : j);
      changed ||= ok;
    } catch { next.push(j); }
  }
  if (changed) write(JOINS, next);
}

/** Groups joined since the person was last told (each reported once). */
export function takeNewlyJoined(): Array<{ communityId: string; name: string }> {
  const joins = read<JoinAttempt[]>(JOINS, []);
  const fresh = joins.filter((j) => j.status === 'joined' && !j.notified);
  if (!fresh.length) return [];
  write(JOINS, joins.map((j) => (fresh.includes(j) ? { ...j, notified: true } : j)));
  return fresh.map((j) => ({ communityId: j.link.c, name: j.link.n }));
}

export class InviteError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
