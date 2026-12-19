/**
 * Loopback-only multi-node lab for starter-free discovery (desktop).
 * A fresh install with every starter offline may only show "Connected"
 * after a peer answered with a valid signed proof for the DID it was
 * found under. Harness and boundaries: dht-lab-harness.cjs.
 *
 * Run: cd demos/app && node --test desktop/dht-lab.test.cjs
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { RESERVED, createLab } = require('./dht-lab-harness.cjs');

test('fresh install, every starter offline: DHT discovery connects only after an authenticated answer',
  { timeout: 240_000 }, async () => {
  const lab = await createLab();
  const { events, log } = lab;
  const shown = s => s.sync.connectivity === 'connected' ? 'Connected' : s.sync.connectivity;
  const ofA = (a, pred) => events.filter(ev => ev.from === a.did && pred(ev));
  try {
    assert.ok(lab.starters.every(p => !RESERVED(p)));
    const { c, d, e } = await lab.network();

    // Phase 1 — fresh install A, all starters offline, nobody nearby.
    const a = await lab.start('A', { beacon: true });
    let s = await lab.until(() => lab.status(a), x => (x.sync.dht?.queried ?? 0) >= 3, 60_000, 'A walked its starter hints');
    await delay(6_000);
    s = await lab.status(a);
    log(`A with every starter offline: ${shown(s)} (DHT queried ${s.sync.dht?.queried}, authenticated ${s.sync.dht?.authenticated})`);
    assert.notEqual(s.sync.connectivity, 'connected');
    assert.equal(s.sync.dht.authenticated, 0);
    assert.equal(ofA(a, () => true).length, 0);

    // Phase 2 — an impostor beacons a valid signed announcement but cannot
    // sign answers with the announced key. A must not report Connected.
    const f = await lab.start('F', { beacon: true, forge: true });
    await lab.until(() => lab.status(a), x => x.candidates.includes(f.did), 30_000,
      'A accepted the impostor’s signed beacon');
    await lab.until(() => ofA(a, ev => ev.node === 'F' && ev.path === '/api/storage/dht' && ev.status === 200),
      x => x.length > 0, 30_000, 'A received the impostor’s FIND_NODE response');
    await delay(6_000);
    s = await lab.status(a);
    log(`A after the impostor answered: ${shown(s)} (authenticated ${s.sync.dht?.authenticated})`);
    assert.notEqual(s.sync.connectivity, 'connected');
    assert.equal(s.sync.peer, null);
    assert.deepEqual(s.held, ['lab-A']);
    await lab.stop(f);

    // Phase 3 — B appears next to A and knows only C. A walks the DHT
    // from B to C, D and E, which it never heard of.
    const b = await lab.start('B', { beacon: true });
    b.child.send({ learn: c.record });
    const firstSeen = events.length;
    s = await lab.until(() => lab.status(a), x => x.sync.connectivity === 'connected' && x.nodes.length >= 2, 90_000,
      'A connected and walked from B');
    const byOrigin = new Map([...lab.children.values()].map(n => [n.origin, n]));
    const peerName = byOrigin.get(s.sync.peer)?.name;
    assert.equal(byOrigin.get(s.sync.peer)?.did, s.sync.peerDid, 'Connected names the DID that proved itself');
    // Before A reported Connected, that peer answered A with a signed proof.
    assert.ok(events.slice(firstSeen).some(ev => ev.node === peerName && ev.from === a.did &&
      ev.path === '/api/storage/sync' && ev.status === 200 && ev.proven), 'authenticated answer came first');
    assert.ok(!events.some(ev => ev.node === 'F' && ev.proven));
    log(`A: ${shown(s)} to ${peerName} (${s.sync.peer}), proven DID ${s.sync.peerDid.slice(0, 18)}…, DHT authenticated ${s.sync.dht?.authenticated}`);

    // Phase 4 — B goes away. A keeps connecting to peers it found itself.
    await lab.stop(b);
    const others = new Set([c.origin, d.origin, e.origin]);
    s = await lab.until(() => lab.status(a), x => x.sync.connectivity === 'connected' && others.has(x.sync.peer) &&
      x.held.includes('lab-E'), 120_000, 'A connected to a DHT-found peer and holds E\'s record');
    const reached = ['C', 'D', 'E'].filter(name =>
      ofA(a, ev => ev.node === name && ev.path === '/api/storage/dht' && ev.status === 200).length);
    log(`A after B left: ${shown(s)} to ${byOrigin.get(s.sync.peer).name}; DHT answers from ${reached.join(', ')}; holds ${s.held.sort().join(', ')}`);
    assert.deepEqual(reached, ['C', 'D', 'E']);
    assert.ok(s.nodes.length >= 3, 'A keeps the nodes it found for its next start');
    for (const name of ['A', 'C', 'D', 'E']) assert.ok(!fs.existsSync(path.join(lab.dir, name, 'peer-url.txt')));
  } finally {
    await lab.close();
  }
});
