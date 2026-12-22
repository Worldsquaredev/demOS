/** @jest-environment node */
import {
  encodeInviteLink, decodeInviteLink, presentToken, decideRequest, pruneInvites, INVITE_TTL_MS, type InviteState,
  inviteWebLink, inviteShareMessage,
} from './invite-link';

const O = `http://${'b'.repeat(56)}.onion`;
const T = 'ab'.repeat(16);

describe('invite links', () => {
  it('round-trip, including a non-ASCII group name, and are found inside surrounding text', () => {
    const priv = encodeInviteLink({ c: 'g1', n: 'Café crew ☕', p: false, t: T, o: O });
    expect(decodeInviteLink(`Join us: ${priv} see you`)).toEqual({ c: 'g1', n: 'Café crew ☕', p: false, t: T, o: O });
    const pub = encodeInviteLink({ c: 'g2', n: 'Open', p: true, o: O });
    expect(decodeInviteLink(pub)).toEqual({ c: 'g2', n: 'Open', p: true, o: O });
  });

  it('refuse a private link without a token, a non-onion address, or junk', () => {
    expect(decodeInviteLink(encodeInviteLink({ c: 'g', n: '', p: false, o: O }))).toBeNull();
    expect(decodeInviteLink(encodeInviteLink({ c: 'g', n: '', p: true, o: 'http://192.168.0.26:43180' }))).toBeNull();
    expect(decodeInviteLink('demos-invite:not-base64-json-at-all!!')).toBeNull();
    expect(decodeInviteLink('hello')).toBeNull();
  });
});

describe('single-use private links', () => {
  const now = 1_800_000_000_000;
  const base: InviteState[] = [{ token: T, communityId: 'g1', name: 'Crew', createdAt: now, expiresAt: now + INVITE_TTL_MS }];
  const ask = (s: InviteState[], accountId: string, at = now + 1000) =>
    presentToken(s, { token: T, communityId: 'g1', accountId, displayName: 'Ann' }, at);

  it('the first account takes the link; asking again shows its status; anyone else hears used', () => {
    const a = ask(base, 'did:demos:a');
    expect(a.answer).toBe('pending');
    expect(ask(a.invites, 'did:demos:a').answer).toBe('pending');
    expect(ask(a.invites, 'did:demos:b').answer).toBe('used');
    const approved = decideRequest(a.invites, T, true);
    expect(ask(approved, 'did:demos:a').answer).toBe('approved');
    expect(ask(approved, 'did:demos:b').answer).toBe('used');
    expect(ask(decideRequest(a.invites, T, false), 'did:demos:a').answer).toBe('declined');
  });

  it('an expired, unknown or other-group token is refused', () => {
    expect(ask(base, 'did:demos:a', now + INVITE_TTL_MS + 1).answer).toBe('expired');
    expect(presentToken(base, { token: 'cd'.repeat(16), communityId: 'g1', accountId: 'did:demos:a', displayName: '' }, now).answer).toBe('unknown');
    expect(presentToken(base, { token: T, communityId: 'g2', accountId: 'did:demos:a', displayName: '' }, now).answer).toBe('unknown');
  });

  it('a decision applies only to a pending request; old links are pruned', () => {
    expect(decideRequest(base, T, true)).toEqual(base);
    expect(pruneInvites(base, now + INVITE_TTL_MS + 1)).toEqual([]);
    const taken = ask(base, 'did:demos:a').invites;
    expect(pruneInvites(taken, now + INVITE_TTL_MS + 1)).toHaveLength(1);
  });
});

describe('web invite links (owner, 2026-12-21)', () => {
  const link = { c: 'g1', n: 'Crew', p: false, t: T, o: O };
  it('are https://demos.us.com/join# links that both apps read, as do the 0.1.7 apps', () => {
    const url = inviteWebLink(link);
    expect(url.startsWith('https://demos.us.com/join#demos-invite:')).toBe(true);
    expect(decodeInviteLink(url)).toEqual(link);
    // 0.1.7 apps search for the old code anywhere in the text: the new link carries it unchanged.
    expect(url.endsWith(encodeInviteLink(link))).toBe(true);
  });
  it('survive a messaging app that percent-encodes the colon, and the demos:// form', () => {
    const code = encodeInviteLink(link);
    expect(decodeInviteLink(`https://demos.us.com/join#${code.replace(':', '%3A')}`)).toEqual(link);
    expect(decodeInviteLink(`demos://join#${code}`)).toEqual(link);
  });
  it('the share message explains both ways to join, in plain words', () => {
    const msg = inviteShareMessage(link, inviteWebLink(link));
    expect(msg).toContain('"Crew"');
    expect(msg).toContain('https://demos.us.com/download/');
    expect(msg).toContain(inviteWebLink(link));
    expect(msg).toMatch(/Join with an invite/);
    expect(msg).toMatch(/works once/);
    expect(inviteShareMessage({ ...link, p: true, t: undefined }, 'x')).not.toMatch(/works once/);
  });
});
