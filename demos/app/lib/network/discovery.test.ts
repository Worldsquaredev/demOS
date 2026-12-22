/** @jest-environment node */
import fs from 'fs';
import path from 'path';
import { generatePrivateKey } from 'viem/accounts';
import { addCandidate, addExchangedCandidate, labBeaconPort, listCandidates, pruneStale, recordAttempt, signAnnouncement, verifyAnnouncement } from './discovery';
import { EXCHANGE_STALE_MS, attemptDue } from '../../../lib/core/records/peers';
import { peerAllowlist } from '../peer-auth';

const did = `did:ethr:0x${'1'.repeat(40)}`;
beforeEach(() => { pruneStale(Date.now() + 8 * 86400000); });
test('LAN envelope verifies and binds port, nonce and timestamp', async () => {
  const announcement = await signAnnouncement(generatePrivateKey(), 3150);
  expect(await verifyAnnouncement(announcement)).toBe(true);
  expect(await verifyAnnouncement({ ...announcement, httpPort: 3151 })).toBe(false);
  expect(await verifyAnnouncement({ ...announcement, nonce: '0'.repeat(32) })).toBe(false);
  expect(await verifyAnnouncement({ ...announcement, ts: Date.now() - 61000 })).toBe(false);
});
test('dedupes by DID across origins without granting trust', () => {
  const trusted = peerAllowlist();
  addCandidate({ did, origin: 'http://127.0.0.1:3150', source: 'lan' });
  addCandidate({ did, origin: 'http://127.0.0.1:3151', source: 'exchange' });
  expect(listCandidates()).toHaveLength(1);
  expect(listCandidates()[0].origin).toBe('http://127.0.0.1:3151');
  expect(peerAllowlist()).toEqual(trusted);
});
test('exchange hearsay never rewrites an entry direct contact learned', () => {
  const lanDid = `did:ethr:0x${'a'.repeat(40)}`;
  addCandidate({ did: lanDid, origin: 'http://192.168.0.15:43183', source: 'lan', relayOnly: true });
  recordAttempt('http://192.168.0.15:43183', false);
  addExchangedCandidate({ did: lanDid, origin: 'http://192.168.0.15:43183' });
  const entry = listCandidates().find(p => p.did === lanDid)!;
  expect(entry.source).toBe('lan');
  expect(entry.relayOnly).toBe(true);
  expect(entry.failures).toBe(1);
  expect(listCandidates()).toHaveLength(1);
});
test('new exchange entries take payload lastSeen or a stale-but-pullable placeholder', () => {
  const payloadDid = `did:ethr:0x${'b'.repeat(40)}`;
  const ghostDid = `did:ethr:0x${'c'.repeat(40)}`;
  const relayDid = `did:ethr:0x${'d'.repeat(40)}`;
  const fresh = Date.now() - 60_000;
  addExchangedCandidate({ did: payloadDid, origin: 'http://127.0.0.1:3151', lastSeen: fresh });
  expect(listCandidates().find(p => p.did === payloadDid)!.lastSeen).toBe(fresh);
  const before = Date.now();
  addExchangedCandidate({ did: ghostDid, origin: 'http://127.0.0.1:3152' });
  const after = Date.now();
  const ghost = listCandidates().find(p => p.did === ghostDid)!;
  // The placeholder is stamped during the call, so compare with the time after it.
  expect(ghost.lastSeen).toBeLessThanOrEqual(after - EXCHANGE_STALE_MS);
  expect(ghost.lastSeen).toBeGreaterThan(before - 7 * 86400000);
  expect(ghost.source).toBe('exchange');
  expect(ghost.relayOnly).toBeUndefined();
  // relayOnly carries through on new entries and survives later hints;
  // a fresher reported lastSeen DOES refresh an exchange-sourced entry
  // (7367cc0 — otherwise a hint ages past the pull window for good).
  addExchangedCandidate({ did: relayDid, origin: 'http://127.0.0.1:43183', relayOnly: true });
  const relay = listCandidates().find(p => p.did === relayDid)!;
  expect(relay.relayOnly).toBe(true);
  const seenAt = relay.lastSeen;
  const fresher = Date.now();
  addExchangedCandidate({ did: relayDid, origin: 'http://127.0.0.1:43183', lastSeen: fresher });
  const updated = listCandidates().find(p => p.did === relayDid)!;
  expect(updated.lastSeen).toBeGreaterThan(seenAt);
  expect(updated.lastSeen).toBeLessThanOrEqual(fresher);
  expect(updated.relayOnly).toBe(true);
  // A staler hint never moves lastSeen backwards.
  addExchangedCandidate({ did: relayDid, origin: 'http://127.0.0.1:43183', lastSeen: seenAt - 1000 });
  expect(listCandidates().find(p => p.did === relayDid)!.lastSeen).toBe(updated.lastSeen);
});
test('flushes bootstrap-loaded candidates to peers.json at startup', async () => {
  // Discovery state lives on globalThis — reset it so load() re-runs
  // with DEMOS_BOOTSTRAP_PEERS set, then verify the disk flush.
  jest.resetModules();
  delete (globalThis as any).__demosDiscovery;
  process.env.DEMOS_BOOTSTRAP_PEERS = 'http://boot-a.test, http://boot-b.test';
  try {
    const disc = await import('./discovery');
    const origins = disc.listCandidates().map(p => p.origin);
    expect(origins).toEqual(expect.arrayContaining(['http://boot-a.test', 'http://boot-b.test']));
    const file = path.join(process.env.DEMOS_DATA_DIR!, 'peers.json');
    const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(disk.map((p: any) => p.origin)).toEqual(
      expect.arrayContaining(['http://boot-a.test', 'http://boot-b.test']));
  } finally {
    delete process.env.DEMOS_BOOTSTRAP_PEERS;
  }
});
test('a `relay:` bootstrap prefix marks the peer relayOnly', async () => {
  // Relay-only bootstrap entries (a phone seeded by env, say) may be
  // onion hops but never the final hop — they have no sync surface.
  jest.resetModules();
  delete (globalThis as any).__demosDiscovery;
  process.env.DEMOS_BOOTSTRAP_PEERS = 'relay:http://boot-phone.test, http://boot-peer.test';
  try {
    const disc = await import('./discovery');
    const peers = disc.listCandidates();
    expect(peers.find(p => p.origin === 'http://boot-phone.test')?.relayOnly).toBe(true);
    expect(peers.find(p => p.origin === 'http://boot-peer.test')?.relayOnly).toBeUndefined();
  } finally {
    delete process.env.DEMOS_BOOTSTRAP_PEERS;
  }
});
test('persists complete JSON atomically, tracks health and prunes stale hints', () => {
  addCandidate({ did, origin: 'http://127.0.0.1:3150', source: 'lan' });
  recordAttempt('http://127.0.0.1:3150', false);
  const file = path.join(process.env.DEMOS_DATA_DIR!, 'peers.json');
  expect(JSON.parse(fs.readFileSync(file, 'utf8'))[0].failures).toBe(1);
  expect(fs.readdirSync(path.dirname(file)).some(name => name.startsWith('peers.json.') && name.endsWith('.tmp'))).toBe(false);
  pruneStale(Date.now() + 8 * 86400000);
  expect(listCandidates()).toEqual([]);
});
test('recordAttempt backs off dead candidates and a success clears it', () => {
  const origin = 'http://192.168.0.99:43183';
  addCandidate({ did: `did:ethr:0x${'9'.repeat(40)}`, origin, source: 'exchange' });
  for (let i = 0; i < 3; i++) recordAttempt(origin, false);
  let entry = listCandidates().find(p => p.origin === origin)!;
  expect(entry.failures).toBe(3);
  const seenBefore = entry.lastSeen;
  expect(attemptDue(entry)).toBe(false); // in backoff — pull selection skips it
  recordAttempt(origin, true);
  entry = listCandidates().find(p => p.origin === origin)!;
  expect(entry.failures).toBe(0);
  expect(entry.lastSeen).toBeGreaterThanOrEqual(seenBefore);
  expect(attemptDue(entry)).toBe(true);
});
test('the lab beacon only takes unreserved loopback lab ports', () => {
  expect(labBeaconPort('47011')).toBe(47011);
  for (const port of ['43179', '43181', '43183', '80', '70000', '', 'x']) expect(labBeaconPort(port)).toBeNull();
});
