// Simple test script for ReliableMessaging
import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService.js';
import { ReliableMessaging } from '../lib/hybrid/p2p/ReliableMessaging.js';

async function runTest() {
  console.log('Starting simple test for ReliableMessaging...');
  
  // Create two P2P services
  const p2p1 = new CoreP2PService({
    listenAddresses: ['/ip4/0.0.0.0/tcp/0'],
    bootstrapPeers: [],
    enableDHT: false,
    enableMDNS: false,
    debug: true
  });

  const p2p2 = new CoreP2PService({
    listenAddresses: ['/ip4/0.0.0.0/tcp/0'],
    bootstrapPeers: [],
    enableDHT: false,
    enableMDNS: false,
    debug: true
  });

  try {
    console.log('Starting P2P services...');
    await p2p1.start();
    await p2p2.start();

    console.log('P2P services started. Connecting peers...');
    
    // Connect the two nodes
    const addr2 = (await p2p2.getMultiaddrs())[0];
    console.log(`Connecting to ${addr2.toString()}...`);
    await p2p1.connect(addr2.toString());
    console.log('Peers connected successfully!');

    // Create reliable messaging instances
    const rm1 = new ReliableMessaging(p2p1, {
      ackTimeout: 1000,
      maxRetries: 3,
      debug: true
    });

    const rm2 = new ReliableMessaging(p2p2, {
      ackTimeout: 1000,
      maxRetries: 3,
      debug: true
    });

    // Set up message handler on the second peer
    rm2.on('message', (message) => {
      console.log('Peer 2 received message:', message);
      
      // Send an ACK back to the sender
      if (message.ackRequested) {
        console.log('Sending ACK for message:', message.id);
        rm2.sendAck(message.id, message.senderId);
      }
    });

    // Send a test message from the first peer to the second
    const peerId2 = p2p2.getPeerId();
    console.log(`Sending test message to peer ${peerId2}...`);
    
    await rm1.sendReliable('test', { hello: 'world' }, peerId2, {
      retries: 2,
      timeout: 1000
    });
    
    console.log('Message sent successfully!');
    
  } catch (error) {
    console.error('Test failed:', error);
  } finally {
    // Cleanup
    console.log('Cleaning up...');
    await p2p1.stop();
    await p2p2.stop();
    console.log('Test completed.');
  }
}

// Run the test
runTest().catch(console.error);
