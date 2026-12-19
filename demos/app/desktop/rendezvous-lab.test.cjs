const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLab } = require('./dht-lab-harness.cjs');

test('rendezvous first contact with no starters: reject an impostor and sync a peer only known to the introduction',
  { timeout: 240_000 }, async () => {
    const lab = await createLab({ noStarters: true });
    try {
      assert.deepEqual(lab.starters, []);
      const r = await lab.start('R', { rendezvousNode: true });
      const options = { rendezvousOrigin: r.origin };
      const off = await lab.start('off', { ...options, rendezvousOff: true });
      const b = await lab.start('B');
      assert.deepEqual(await (await fetch(r.origin + '/api/rendezvous')).json(), []);
      assert.deepEqual((await lab.status(off)).candidates, []);
      assert.equal(lab.events.filter(e => e.node === 'R').length, 1, 'disabled client made no lookup or registration');
      const f = await lab.start('F', { ...options, forge: true });
      const list = () => fetch(r.origin + '/api/rendezvous').then(res => res.json());
      await lab.until(list, page => page.some(p => p.did === f.did), 20_000, 'impostor registered a signed record');
      const a = await lab.start('A', { ...options, sharingOff: true });
      assert.deepEqual((await lab.status(a)).candidates, []);
      await lab.until(() => lab.events, events => events.some(e => e.node === 'F' && e.from === a.did &&
        e.path === '/api/storage/dht' && e.status === 200), 20_000, 'fresh client received impostor response');
      const rejected = await lab.status(a);
      assert.notEqual(rejected.sync.connectivity, 'connected');
      assert.ok(!rejected.candidates.includes(f.did));
      assert.ok((await list()).every(p => p.did !== a.did), 'contact-sharing opt-out prevented registration');
      const seed = await lab.start('seed', { ...options, noSync: true });
      seed.child.send({ learn: b.record });
      await lab.until(list, page => page.some(p => p.did === seed.did), 20_000, 'signed seed registered');
      assert.ok((await list()).every(p => p.did !== b.did), 'B is not listed in rendezvous');
      const connected = await lab.until(() => lab.status(a),
        s => s.sync.connectivity === 'connected' && s.sync.peerDid === b.did && s.held.includes('lab-B'),
        35_000, 'fresh client proved B and synced B’s unique record');
      assert.ok(!connected.held.includes('lab-F'));
      assert.ok(!connected.candidates.includes(f.did));
      const path = (node, pathname) => lab.events.findIndex(e => e.from === a.did && e.node === node &&
        e.path === pathname && e.status === 200 && e.proven);
      assert.ok(path('seed', '/api/storage/dht') >= 0);
      assert.ok(path('B', '/api/storage/dht') > path('seed', '/api/storage/dht'));
      assert.ok(path('B', '/api/storage/sync') > path('B', '/api/storage/dht'));
    } finally { await lab.close(); }
  });
