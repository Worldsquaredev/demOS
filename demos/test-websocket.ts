import { createLibp2p } from 'libp2p';
import { webSockets } from '@libp2p/websockets';
import { noise } from '@chainsafe/libp2p-noise';
import { mplex } from '@libp2p/mplex';
import { identifyService } from 'libp2p/identify';
import { createEd25519PeerId } from '@libp2p/peer-id-factory';
import { multiaddr } from '@multiformats/multiaddr';
import { bootstrap } from '@libp2p/bootstrap';
import { kadDHT } from '@libp2p/kad-dht';
import { gossipsub } from '@chainsafe/libp2p-gossipsub';

async function runTest() {
  console.log('🚀 Starting WebSocket test...');

  try {
    console.log('🔄 Creating libp2p node...');
    
    // Create a peer ID if one doesn't exist
    const peerId = await createEd25519PeerId();
    console.log('📌 Generated Peer ID:', peerId.toString());
    
    // Create a simple libp2p node with WebSockets
    const node = await createLibp2p({
      peerId,
      addresses: {
        listen: ['/ip4/0.0.0.0/tcp/0/ws']
      },
      transports: [webSockets()],
      connectionEncryption: [noise()],
      streamMuxers: [mplex()],
      peerDiscovery: [
        bootstrap({
          list: [
            '/dns4/bootstrap.libp2p.io/p2p/QmNnooDu7bfjPFoTZYxMNLWUQJyrVwtbZg5gBMjTezGAJN',
            '/dns4/bootstrap.libp2p.io/p2p/QmQCU2EcMqAqQPR2i9bChDtGNJchTbq5TbXJJ16u19uLTa'
          ]
        })
      ],
      services: {
        identify: identifyService(),
        pubsub: gossipsub(),
        dht: kadDHT()
      }
    });

    console.log('✅ Created libp2p node with WebSockets');
    console.log('📌 Peer ID:', node.peerId.toString());
    
    // Log when the node starts listening
    node.addEventListener('self:peer:update', ({ detail: { peer } }) => {
      console.log('🔊 Node is now listening on addresses:', peer.addresses.map(addr => addr.multiaddr.toString()));
    });

    // Log peer connections
    node.addEventListener('peer:connect', (evt) => {
      console.log('🔗 Connected to peer:', evt.detail.toString());
    });

    // Log peer disconnections
    node.addEventListener('peer:disconnect', (evt) => {
      console.log('🚫 Disconnected from peer:', evt.detail.toString());
    });

    // Log listening addresses
    console.log('🔊 Listening on addresses:');
    const addrs = node.getMultiaddrs();
    if (addrs.length === 0) {
      console.log('⚠️  No listening addresses found');
    } else {
      addrs.forEach(addr => {
        console.log(`  - ${addr.toString()}/p2p/${node.peerId.toString()}`);
      });
    }

    // Add a small delay to ensure we can see the listening addresses
    await new Promise(resolve => setTimeout(resolve, 2000));

    console.log('\n🛑 Stopping node...');
    await node.stop();
    console.log('✅ Node stopped successfully');
  } catch (error) {
    console.error('❌ Test failed:');
    if (error instanceof Error) {
      console.error('Error name:', error.name);
      console.error('Error message:', error.message);
      if (error.stack) {
        console.error('Stack trace:', error.stack);
      }
    } else {
      console.error('Unknown error:', error);
    }
    process.exit(1);
  }
}

runTest();
