/**
 * Group invite links on the phone (owner, 2026-12-19; core rules in
 * vendor/core/records/invite-link.ts).
 *
 * Inviter: "Invite people" in a group's Rules & settings makes a link (and
 * QR). A private group's link works once: the first account to use it sends
 * a join request to this phone over Tor; a member approves or declines here,
 * and approval writes the ordinary invite record. Link state stays on this
 * phone.
 *
 * Joiner: pasting or scanning a link connects to the inviting device (its
 * onion address) and, for a private group, sends the join request, retried
 * on every sync pass until that device answers.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  encodeInviteLink, decodeInviteLink, presentToken, decideRequest, pruneInvites,
  INVITE_TTL_MS, DID_DEMOS, type InviteState, type InviteLink, type RequestAnswer,
} from '../vendor/core/records/invite-link';
import { getUnlocked } from './account';
import { addConnectionLink, notifyChange, onSyncPass, peerAuthHeaders } from './node';

const LINKS_KEY = 'demos.invites.links.v1';
const JOINS_KEY = 'demos.invites.joining.v1';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const torModule = () => require('./tor') as typeof import('./tor');

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try { const v = await AsyncStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; }
}

/* ------------------------------- inviter -------------------------------- */

let linksLock: Promise<unknown> = Promise.resolve();
/** Serialized read-modify-write of this phone's links. */
function withLinks<T>(fn: (links: InviteState[]) => Promise<{ links: InviteState[]; result: T }>): Promise<T> {
  const run = linksLock.then(async () => {
    const { links, result } = await fn(pruneInvites(await readJson<InviteState[]>(LINKS_KEY, []), Date.now()));
    await AsyncStorage.setItem(LINKS_KEY, JSON.stringify(links));
    return result;
  });
  linksLock = run.catch(() => undefined);
  return run;
}

function randomToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A new invite link for a group this account belongs to. */
export async function createInviteLink(communityId: string): Promise<{ link: string; public: boolean }> {
  if (!getUnlocked()) throw new Error('Unlock demOS first.');
  const { getCommunity } = require('./api/communities') as typeof import('./api/communities');
  const community = await getCommunity(communityId);
  if (community.myRole !== 'member' && community.myRole !== 'owner') throw new Error('Only members can invite people.');
  const tor = await torModule().torStatus().catch(() => null);
  if (!tor?.onion) {
    throw new Error('People reach you through Tor: turn on Support the network (Settings) and wait until Tor is connected, then try again.');
  }
  const base: InviteLink = { c: communityId, n: community.name.slice(0, 80), p: community.public, o: tor.onion };
  if (community.public) return { link: encodeInviteLink(base), public: true };
  const token = randomToken();
  const now = Date.now();
  await withLinks(async (links) => ({
    links: [...links, { token, communityId, name: community.name, createdAt: now, expiresAt: now + INVITE_TTL_MS }],
    result: undefined,
  }));
  return { link: encodeInviteLink({ ...base, t: token }), public: false };
}

/** This phone's links for a group that someone has used. */
export async function joinRequests(communityId: string): Promise<InviteState[]> {
  return (await readJson<InviteState[]>(LINKS_KEY, []))
    .filter((x) => x.communityId === communityId && x.request)
    .sort((a, b) => (b.request!.at - a.request!.at));
}

/** A member approves (writes the invite record) or declines a request. */
export async function decideJoinRequest(token: string, approve: boolean): Promise<void> {
  const links = await readJson<InviteState[]>(LINKS_KEY, []);
  const inv = links.find((x) => x.token === token);
  if (!inv?.request || inv.request.status !== 'pending') return;
  if (approve) {
    const { setCommunityInvite } = require('./api/workspace') as typeof import('./api/workspace');
    await setCommunityInvite(inv.communityId, inv.request.accountId, true);
  }
  await withLinks(async (current) => ({ links: decideRequest(current, token, approve), result: undefined }));
  notifyChange();
}

/** POST /api/invite/request on this phone (peer-authenticated by the
 *  relay server before this runs). */
export async function handleInviteRequest(body: unknown): Promise<{ status: RequestAnswer }> {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.token !== 'string' || typeof b.communityId !== 'string' ||
      typeof b.accountId !== 'string' || !DID_DEMOS.test(b.accountId)) return { status: 'unknown' };
  const req = { token: b.token, communityId: b.communityId, accountId: b.accountId,
    displayName: typeof b.displayName === 'string' ? b.displayName : '' };
  const answer = await withLinks(async (links) => {
    const r = presentToken(links, req, Date.now());
    return { links: r.invites, result: r.answer };
  });
  if (answer === 'pending') notifyChange();
  return { status: answer };
}

/* -------------------------------- joiner -------------------------------- */

export interface JoinAttempt {
  link: InviteLink;
  at: number;
  status: RequestAnswer | 'sending';
  error?: string;
}

/** Use a pasted or scanned invite: connect to the inviting device and, for
 *  a private group, send the join request. */
export async function redeemInviteLink(text: string): Promise<{ link: InviteLink; status: JoinAttempt['status']; error?: string } | null> {
  const link = decodeInviteLink(text);
  if (!link) return null;
  await addConnectionLink(link.o);
  if (link.p) return { link, status: 'approved' };
  const joins = (await readJson<JoinAttempt[]>(JOINS_KEY, [])).filter((j) => j.link.t !== link.t);
  const attempt: JoinAttempt = { link, at: Date.now(), status: 'sending' };
  await AsyncStorage.setItem(JOINS_KEY, JSON.stringify([...joins, attempt].slice(-20)));
  const sent = await sendJoinRequest(attempt);
  return { link, status: sent.status, error: sent.error };
}

export async function pendingJoins(): Promise<JoinAttempt[]> {
  return readJson<JoinAttempt[]>(JOINS_KEY, []);
}

async function sendJoinRequest(attempt: JoinAttempt): Promise<JoinAttempt> {
  const u = getUnlocked();
  if (!u || !attempt.link.t) return attempt;
  const url = `${attempt.link.o}/api/invite/request`;
  let next: JoinAttempt;
  try {
    const headers = await peerAuthHeaders(url);
    const res = await torModule().torRequest(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ token: attempt.link.t, communityId: attempt.link.c, accountId: u.accountId, displayName: u.displayName }),
    }, 30_000);
    const body = res.ok ? await res.json().catch(() => null) as { status?: RequestAnswer } | null : null;
    next = body?.status ? { ...attempt, status: body.status, error: undefined }
      : { ...attempt, error: `The inviting device answered HTTP ${res.status}.` };
  } catch (e) {
    next = { ...attempt, error: e instanceof Error ? e.message : String(e) };
  }
  const joins = await readJson<JoinAttempt[]>(JOINS_KEY, []);
  await AsyncStorage.setItem(JOINS_KEY, JSON.stringify(joins.map((j) => (j.link.t === attempt.link.t ? next : j))));
  return next;
}

/** Re-send unanswered or pending requests (each sync pass, at most once a
 *  minute each), until approved, declined, used or expired. */
const lastTry = new Map<string, number>();
export async function retryJoinRequests(): Promise<void> {
  const joins = await readJson<JoinAttempt[]>(JOINS_KEY, []);
  for (const j of joins) {
    if (!j.link.t || (j.status !== 'sending' && j.status !== 'pending')) continue;
    if (Date.now() - (lastTry.get(j.link.t) ?? 0) < 60_000) continue;
    lastTry.set(j.link.t, Date.now());
    const next = await sendJoinRequest(j);
    if (next.status !== j.status) notifyChange();
  }
}

// Re-send unanswered join requests after every sync pass.
onSyncPass(retryJoinRequests);
