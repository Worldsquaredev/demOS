import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  signAnnouncement, verifyAnnouncement, lanAnnounceMessage, type LanAnnouncement,
} from './lan-announce';
import { mergePeerCandidates, attemptDue, recordCandidateAttempt, type PeerCandidate } from './peers';

const key = () => generatePrivateKey();

describe('lan-announce', () => {
  it('signs and verifies the legacy (roleless) form', async () => {
    const a = await signAnnouncement(key(), 43180);
    await expect(verifyAnnouncement(a)).resolves.toBe(true);
  });

  it('signs and verifies the relay-role form', async () => {
    const a = await signAnnouncement(key(), 43183, ['relay']);
    expect(a.roles).toEqual(['relay']);
    await expect(verifyAnnouncement(a)).resolves.toBe(true);
  });

  it('rejects tampered roles, port, timestamp and signature', async () => {
    const a = await signAnnouncement(key(), 43183, ['relay']);
    await expect(verifyAnnouncement({ ...a, roles: undefined })).resolves.toBe(false);
    await expect(verifyAnnouncement({ ...a, roles: [] })).resolves.toBe(false);
    await expect(verifyAnnouncement({ ...a, httpPort: 1 })).resolves.toBe(false);
    await expect(verifyAnnouncement({ ...a, ts: a.ts + 61_000 })).resolves.toBe(false);
    const other = await signAnnouncement(key(), 43183, ['relay']);
    await expect(verifyAnnouncement({ ...a, signature: other.signature })).resolves.toBe(false);
  });

  it('relay suffix is inside the signed message', async () => {
    const a = await signAnnouncement(key(), 43183, ['relay']);
    expect(lanAnnounceMessage(a)).toContain(':relay');
    const noRoles = { ...a, roles: undefined };
    expect(lanAnnounceMessage(noRoles)).not.toContain(':relay');
  });
});

describe('PeerCandidate.relayOnly merge', () => {
  const base = { origin: 'http://192.168.0.15:43183', did: 'did:ethr:0x0000000000000000000000000000000000000001', source: 'lan' as const, lastSeen: 1 };
  it('carries relayOnly and clears it on a non-relay announce', () => {
    let peers = mergePeerCandidates([], { ...base, relayOnly: true });
    expect(peers[0].relayOnly).toBe(true);
    peers = mergePeerCandidates(peers, { ...base, lastSeen: 2 });
    expect(peers[0].relayOnly).toBeUndefined();
  });
});

describe('candidate attempt backoff', () => {
  const cand = (over: Partial<PeerCandidate> = {}): PeerCandidate => ({
    origin: 'http://192.168.0.99:43183',
    did: `did:ethr:0x${'9'.repeat(40)}`,
    source: 'exchange', lastSeen: 1, ...over,
  });
  const t0 = 1_000_000;

  it('is due under 3 failures; at 3 needs 60 s; doubles; capped at 15 min', () => {
    expect(attemptDue(cand(), t0)).toBe(true);               // no attempts yet
    expect(attemptDue(cand({ failures: 2, lastAttempt: t0 }), t0)).toBe(true);
    expect(attemptDue(cand({ failures: 3, lastAttempt: t0 }), t0 + 59_999)).toBe(false);
    expect(attemptDue(cand({ failures: 3, lastAttempt: t0 }), t0 + 60_000)).toBe(true);
    expect(attemptDue(cand({ failures: 4, lastAttempt: t0 }), t0 + 119_999)).toBe(false);
    expect(attemptDue(cand({ failures: 4, lastAttempt: t0 }), t0 + 120_000)).toBe(true);
    // f=10 would ask for 128 min without the cap — capped at 15 min.
    expect(attemptDue(cand({ failures: 10, lastAttempt: t0 }), t0 + 899_999)).toBe(false);
    expect(attemptDue(cand({ failures: 10, lastAttempt: t0 }), t0 + 900_000)).toBe(true);
  });

  it('recordCandidateAttempt: failure bumps, success resets + refreshes lastSeen, unknown origin untouched', () => {
    const list = [cand({ failures: 1 })];
    const failed = recordCandidateAttempt(list, cand().origin, false, t0);
    expect(failed[0]).toMatchObject({ failures: 2, lastAttempt: t0, lastSeen: 1 });
    const ok = recordCandidateAttempt(failed, cand().origin, true, t0 + 5);
    expect(ok[0]).toMatchObject({ failures: 0, lastAttempt: t0 + 5, lastSeen: t0 + 5 });
    const same = recordCandidateAttempt(ok, 'http://nobody.test', false, t0 + 9);
    expect(same).toBe(ok);
  });

  it('a fresh lan announce clears backoff; non-lan merges keep it', () => {
    const stale = [cand({ failures: 7, lastAttempt: t0, source: 'lan' })];
    const merged = mergePeerCandidates(stale,
      { ...cand(), source: 'lan', lastSeen: t0 + 1 });
    expect(merged[0].failures).toBeUndefined();
    expect(merged[0].lastAttempt).toBeUndefined();
    const exchanged = mergePeerCandidates(stale,
      { ...cand(), source: 'exchange', lastSeen: t0 + 1 });
    expect(exchanged[0].failures).toBe(7);
    expect(exchanged[0].lastAttempt).toBe(t0);
  });
});
