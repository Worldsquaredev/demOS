/**
 * Group invite links (owner, 2026-12-19). A link carries the group and how
 * to reach the device that made it (its onion address, under its
 * account-free network key, ADR 085). Public group: the link only points
 * to the group, anyone may join. Private group: the link also carries a
 * one-time token; the first account to present it sends a join request to
 * the device that made the link, and a member there approves or declines.
 * Approval writes the ordinary `invite` record, so the shared rules are
 * unchanged. Link state lives only on the device that made it.
 *
 * No platform APIs: both apps use this file (the phone a vendored copy).
 */

export const INVITE_PREFIX = 'demos-invite:';
/** A private-group link expires after seven days. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ONION = /^http:\/\/[a-z2-7]{56}\.onion$/;
const TOKEN = /^[0-9a-f]{32}$/;

export interface InviteLink {
  /** community id */
  c: string;
  /** group name, for the joiner's screen */
  n: string;
  /** public group (no token, anyone may join) */
  p: boolean;
  /** one-time token (private groups) */
  t?: string;
  /** onion origin of the device that made the link */
  o: string;
}

// JSON with every non-ASCII character escaped (\uXXXX) is plain ASCII, so
// btoa/atob (or Buffer) round-trip it on every platform; JSON.parse undoes
// the escapes.
const ascii = (s: string): string =>
  s.replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const b64url = (s: string): string => {
  const b = typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'latin1').toString('base64');
  return b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s: string): string => {
  const b = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  return typeof atob === 'function' ? atob(b) : Buffer.from(b, 'base64').toString('latin1');
};

export function encodeInviteLink(link: InviteLink): string {
  return INVITE_PREFIX + b64url(ascii(JSON.stringify({ v: 1, ...link })));
}

/**
 * The link people share (owner, 2026-12-21): a web address, so a phone's
 * camera, messaging apps and email open it. The invite code sits after the
 * "#", which browsers never send to the website. With demOS installed,
 * Android opens the app straight from it; otherwise demos.us.com/join
 * explains what to do. 0.1.7 apps read it too (they find the code anywhere
 * in the text).
 */
export const INVITE_WEB_BASE = 'https://demos.us.com/join';
export const inviteWebLink = (link: InviteLink): string => `${INVITE_WEB_BASE}#${encodeInviteLink(link)}`;
/** The same invite for the Windows app's own link type (demos://). */
export const inviteAppLink = (code: string): string => `demos://join#${code.slice(code.indexOf(INVITE_PREFIX))}`;

/** A message that explains itself to someone who has never used demOS. */
export function inviteShareMessage(link: InviteLink, url: string): string {
  return [
    `You're invited to join "${link.n || 'a group'}" in demOS.`,
    '',
    '1. If you don’t have demOS yet, install it: https://demos.us.com/download/',
    `2. Open this link on the phone or computer where demOS is installed: ${url}`,
    '',
    'If the link doesn’t open demOS, open demOS yourself, go to Groups (Communities on a phone), choose "Join with an invite" and paste the link.',
    ...(link.p ? [] : ['', 'This link works once, for you, and expires after 7 days. A member approves your request.']),
  ].join('\n');
}

/** The invite in a pasted or scanned text, or null when there is none. */
export function decodeInviteLink(text: string): InviteLink | null {
  const m = new RegExp(`demos-invite(?::|%3A)([A-Za-z0-9_-]{20,2000})`, 'i').exec(text ?? '');
  if (!m) return null;
  let d: any;
  try { d = JSON.parse(unb64url(m[1])); } catch { return null; }
  if (!d || d.v !== 1 || typeof d.c !== 'string' || !d.c || d.c.length > 200 ||
      typeof d.o !== 'string' || !ONION.test(d.o) || typeof d.p !== 'boolean') return null;
  if (!d.p && (typeof d.t !== 'string' || !TOKEN.test(d.t))) return null;
  const n = typeof d.n === 'string' ? d.n.slice(0, 80) : '';
  return { c: d.c, n, p: d.p, o: d.o, ...(d.p ? {} : { t: d.t }) };
}

/* ------------------------- link state (inviter) ------------------------- */

export type RequestStatus = 'pending' | 'approved' | 'declined';

export interface InviteState {
  token: string;
  communityId: string;
  name: string;
  createdAt: number;
  expiresAt: number;
  /** the one request this single-use link accepted */
  request?: { accountId: string; displayName: string; at: number; status: RequestStatus };
}

export type RequestAnswer = RequestStatus | 'unknown' | 'expired' | 'used';

/** A join request presented to the device that made the link. The first
 *  account to present a valid token takes the link; the same account asking
 *  again hears its request's status; anyone else hears 'used'. */
export function presentToken(
  invites: InviteState[], req: { token: string; communityId: string; accountId: string; displayName: string }, now: number,
): { invites: InviteState[]; answer: RequestAnswer } {
  const i = invites.findIndex((x) => x.token === req.token && x.communityId === req.communityId);
  if (i < 0) return { invites, answer: 'unknown' };
  const inv = invites[i];
  if (inv.request) {
    return { invites, answer: inv.request.accountId === req.accountId ? inv.request.status : 'used' };
  }
  if (now > inv.expiresAt) return { invites, answer: 'expired' };
  const name = String(req.displayName ?? '').trim().slice(0, 100);
  const next = { ...inv, request: { accountId: req.accountId, displayName: name, at: now, status: 'pending' as const } };
  return { invites: invites.map((x, j) => (j === i ? next : x)), answer: 'pending' };
}

/** A member's decision on a pending request. */
export function decideRequest(invites: InviteState[], token: string, approve: boolean): InviteState[] {
  return invites.map((x) => (x.token === token && x.request?.status === 'pending'
    ? { ...x, request: { ...x.request, status: approve ? 'approved' : 'declined' } } : x));
}

/** Links worth keeping: unexpired unused ones, and decided or pending
 *  requests from the last 30 days. */
export function pruneInvites(invites: InviteState[], now: number): InviteState[] {
  const MONTH = 30 * 24 * 60 * 60 * 1000;
  return invites.filter((x) => (x.request ? now - x.request.at < MONTH : now <= x.expiresAt)).slice(-200);
}

export const DID_DEMOS = /^did:demos:[0-9a-f]{64}$/;
