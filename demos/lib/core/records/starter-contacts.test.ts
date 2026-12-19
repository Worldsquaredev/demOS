import { mergeExchangedCandidate, withStarterContacts, type PeerCandidate } from './peers';

test('a blank install can start with distinct configured HTTPS origins, without an invitation', () => {
  const saved: PeerCandidate = { origin: 'https://known.example.test', did: '', source: 'link', lastSeen: 12 };
  const first = 'https://one.example.test';
  const second = 'https://two.example.test';
  const config = [first, first + '/', second, saved.origin, 'https://bad.example.test/records',
    'https://user:secret@bad.example.test', 'http://insecure.example.test', 'nothing'].join(',');
  expect(withStarterContacts([], undefined, 20)).toEqual([]);
  expect(withStarterContacts([], config, 20).map(p => p.origin)).toEqual([first, second, saved.origin]);
  expect(withStarterContacts([saved], config, 20)).toEqual([
    saved, { origin: first, did: '', source: 'bootstrap', lastSeen: 20 },
    { origin: second, did: '', source: 'bootstrap', lastSeen: 20 },
  ]);
});

test('a volunteered contact remains tagged when learned, but does not refresh known peers', () => {
  const did = 'did:ethr:0x' + 'af'.repeat(20);
  const hint = { origin: 'https://volunteer.example.test', did, contact: true as const };
  expect(mergeExchangedCandidate([], { ...hint, origin: 'http://volunteer.example.test' })).toEqual([]);
  expect(mergeExchangedCandidate([], { ...hint, did: '' })).toEqual([]);
  const peers = mergeExchangedCandidate([], hint, 1_800_000);
  expect(peers).toEqual([{ ...hint, source: 'exchange', lastSeen: 600_000 }]);
  expect(mergeExchangedCandidate(peers, hint, 2_000_000)).toBe(peers);
});

test('a fresh exchange hint revives a stale exchange-sourced candidate but not a directly known one', () => {
  const did = 'did:ethr:0x' + 'be'.repeat(20);
  const origin = 'http://peer.example.test';
  const stale: PeerCandidate = { origin, did, source: 'exchange', lastSeen: 100, failures: 3, lastAttempt: 90 };
  const revived = mergeExchangedCandidate([stale], { origin, did, lastSeen: 5_000 }, 10_000);
  expect(revived).toEqual([{ ...stale, lastSeen: 5_000 }]);
  // An older report never regresses the stamp.
  const regressed = mergeExchangedCandidate([stale], { origin, did, lastSeen: 50 }, 10_000);
  expect(regressed).toEqual([stale]);
  // Reports from the future cap at now.
  expect(mergeExchangedCandidate([stale], { origin, did, lastSeen: 99_000 }, 10_000)[0].lastSeen).toBe(10_000);
  // A directly measured entry keeps its own liveness proof.
  const lan: PeerCandidate = { origin, did, source: 'lan', lastSeen: 100 };
  expect(mergeExchangedCandidate([lan], { origin, did, lastSeen: 5_000 }, 10_000)).toEqual([lan]);
});
