// Two-node gossipsub smoke test — verifies the transport stack wired into
// app/lib/p2p/P2PService.ts actually moves messages between real libp2p
// instances on this machine (same deps, same wiring as createNode()).
// Run: node test-p2p-gossipsub.mjs
// NOTE: gossipsub@14 requires libp2p@2.x — libp2p@3.x streams dropped the
// {source,sink} duplex API it-pipe relies on.
import { createLibp2p } from 'libp2p';
import { webSockets } from '@libp2p/websockets';
import { noise } from '@chainsafe/libp2p-noise';
import { yamux } from '@chainsafe/libp2p-yamux';
import { gossipsub } from '@chainsafe/libp2p-gossipsub';
import { identify } from '@libp2p/identify';

const TOPIC = 'proposal/test/collaboration';
const wait = ms => new Promise(r => setTimeout(r, ms));

async function makeNode(listen = []) {
  return createLibp2p({
    addresses: { listen },
    transports: [webSockets()],
    connectionEncrypters: [noise()],
    streamMuxers: [yamux()],
    services: { pubsub: gossipsub(), identify: identify() },
  });
}

let nodeA, nodeB;
try {
  nodeA = await makeNode(['/ip4/127.0.0.1/tcp/0/ws']);
  nodeB = await makeNode();
  await nodeA.start();
  await nodeB.start();
  console.log('A:', nodeA.peerId.toString());
  console.log('B:', nodeB.peerId.toString());

  // B dials A over websockets
  const addrA = nodeA.getMultiaddrs()[0]; // already includes /p2p/<peerId>
  console.log('B dialing', addrA.toString());
  await nodeB.dial(addrA);

  // Subscribe on both sides
  const pubA = nodeA.services.pubsub;
  const pubB = nodeB.services.pubsub;
  let received = null;
  const done = new Promise(resolve => {
    pubB.addEventListener('message', evt => {
      if (evt.detail.topic === TOPIC) {
        received = new TextDecoder().decode(evt.detail.data);
        resolve();
      }
    });
  });
  await pubA.subscribe(TOPIC);
  await pubB.subscribe(TOPIC);

  // Wait for gossipsub mesh formation (heartbeat-driven)
  for (let i = 0; i < 20; i++) {
    if ((pubA.getMeshPeers?.(TOPIC) ?? []).length > 0) break;
    await wait(500);
  }
  console.log('A mesh peers on topic:', pubA.getMeshPeers?.(TOPIC)?.length ?? 'n/a');
  console.log('B mesh peers on topic:', pubB.getMeshPeers?.(TOPIC)?.length ?? 'n/a');

  const payload = new TextEncoder().encode(JSON.stringify({ hello: 'from A', ts: Date.now() }));
  await pubA.publish(TOPIC, payload);

  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout waiting for message')), 15000));
  await Promise.race([done, timeout]);

  console.log('B received:', received);
  if (received == null) throw new Error('no message received');
  console.log('PASS: gossipsub message delivered A -> B');
} catch (err) {
  console.error('FAIL:', err);
  process.exitCode = 1;
} finally {
  await nodeA?.stop();
  await nodeB?.stop();
}
