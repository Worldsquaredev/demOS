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
 * on every sync pass until that device answers. Once approved (or straight
 * away for a public link), this phone joins by itself as soon as the group
 * and its invite have arrived, and says so with a notification (owner,
 * 2026-12-21).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  decodeInviteLink, presentToken, decideRequest, pruneInvites, inviteWebLink, inviteShareMessage,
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

const notifyModule = (() => {
  try {
    // Lazy require: Jest and early init never load expo-modules-core.
    const { requireOptionalNativeModule } = require('expo-modules-core') as typeof import('expo-modules-core');
    return requireOptionalNativeModule<{ showNotification?(title: string, body: string, id: number): Promise<boolean> }>('DemosBackgroundSync');
  } catch { return null; }
})();

/** A new invite link for a group this account belongs to: the
 *  demos.us.com/join web link, and a message that explains it. */
export async function createInviteLink(communityId: string): Promise<{ link: string; message: string; public: boolean }> {
  if (!getUnlocked()) throw new Error('Unlock demOS first.');
  const { getCommunity } = require('./api/communities') as typeof import('./api/communities');
  const community = await getCommunity(communityId);
  if (community.myRole !== 'member' && community.myRole !== 'owner') throw new Error('Only members can invite people.');
  const tor = await torModule().torStatus().catch(() => null);
  if (!tor?.onion) {
    throw new Error('People reach you through Tor: turn on Support the network (Settings) and wait until Tor is connected, then try again.');
  }
  const base: InviteLink = { c: communityId, n: community.name.slice(0, 80), p: community.public, o: tor.onion };
  const made = (link: InviteLink) => ({ link: inviteWebLink(link), message: inviteShareMessage(link, inviteWebLink(link)), public: link.p });
  if (community.public) return made(base);
  const token = randomToken();
  const now = Date.now();
  await withLinks(async (links) => ({
    links: [...links, { token, communityId, name: community.name, createdAt: now, expiresAt: now + INVITE_TTL_MS }],
    result: undefined,
  }));
  return made({ ...base, t: token });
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

/** An invite link that opened the app from outside (camera, message, email;
 *  https://demos.us.com/join#... or demos://join#...). Kept until the
 *  Communities screen uses it, so it survives the unlock screen. */
let incomingInvite = '';
const incomingListeners = new Set<(link: string) => void>();
export function receiveInviteLink(url: string | null | undefined): boolean {
  if (!url || !decodeInviteLink(url)) return false;
  incomingInvite = url;
  for (const fn of incomingListeners) fn(url);
  return true;
}
export function incomingInviteLink(): string { return incomingInvite; }
export function clearIncomingInvite(link: string): void { if (incomingInvite === link) incomingInvite = ''; }
export function onIncomingInvite(fn: (link: string) => void): () => void {
  incomingListeners.add(fn);
  return () => { incomingListeners.delete(fn); };
}

export interface JoinAttempt {
  link: InviteLink;
  at: number;
  /** 'joined': this phone wrote the membership itself after approval. */
  status: RequestAnswer | 'sending' | 'joined';
  error?: string;
  joinedAt?: number;
}

/** Use a pasted or scanned invite: connect to the inviting device and, for
 *  a private group, send the join request. */
export async function redeemInviteLink(text: string): Promise<{ link: InviteLink; status: JoinAttempt['status']; error?: string } | null> {
  const link = decodeInviteLink(text);
  if (!link) return null;
  await addConnectionLink(link.o);
  if (link.p) {
    // A public link joins as soon as the group reaches this phone.
    const joins = (await readJson<JoinAttempt[]>(JOINS_KEY, [])).filter((j) => j.link.t || j.link.c !== link.c);
    await AsyncStorage.setItem(JOINS_KEY, JSON.stringify([...joins, { link, at: Date.now(), status: 'approved' }].slice(-20)));
    void completeApprovedJoins();
    return { link, status: 'approved' };
  }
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
  await completeApprovedJoins();
}

let completing: Promise<void> | null = null;
/** Approved requests (and public links) become memberships here without a
 *  button press: the ordinary `membership` record under the shared rules. A
 *  private group can only be joined once its `invite` for this account has
 *  arrived (role "invited"); until then the attempt waits for the next pass. */
export function completeApprovedJoins(): Promise<void> {
  completing ??= (async () => {
    if (!getUnlocked()) return;
    const joins = await readJson<JoinAttempt[]>(JOINS_KEY, []);
    if (!joins.some((j) => j.status === 'approved')) return;
    const { getCommunity, joinCommunity } = require('./api/communities') as typeof import('./api/communities');
    const joined: JoinAttempt[] = [];
    for (const j of joins) {
      if (j.status !== 'approved') continue;
      const c = await getCommunity(j.link.c).catch(() => null);
      if (!c) continue;
      const already = c.myRole === 'member' || c.myRole === 'owner';
      if (!already && !(j.link.p ? c.public : c.myRole === 'invited')) continue;
      if (!already) {
        const ok = await joinCommunity(j.link.c).then((d) => d.myRole === 'member' || d.myRole === 'owner').catch(() => false);
        if (!ok) continue;
      }
      joined.push(j);
    }
    if (!joined.length) return;
    const now = Date.now();
    const latest = await readJson<JoinAttempt[]>(JOINS_KEY, []);
    await AsyncStorage.setItem(JOINS_KEY, JSON.stringify(latest.map((j) => (joined.some((x) => x.link.c === j.link.c && x.link.t === j.link.t)
      ? { ...j, status: 'joined' as const, joinedAt: now, error: undefined } : j))));
    for (const j of joined) {
      void notifyModule?.showNotification?.(
        `You're now a member of ${j.link.n || 'a new group'}`,
        'Your invitation was approved. Open demOS to see the group.',
        44100 + (Math.abs([...j.link.c].reduce((h, ch) => ((h * 31 + ch.charCodeAt(0)) | 0), 0)) % 1000),
      ).catch(() => {});
    }
    notifyChange();
  })().finally(() => { completing = null; });
  return completing;
}

// Re-send unanswered join requests after every sync pass.
onSyncPass(retryJoinRequests);
