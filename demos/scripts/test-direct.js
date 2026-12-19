// Simple direct test for CoreP2PService and ReliableMessaging
const { CoreP2PService } = require('../lib/hybrid/p2p/CoreP2PService');
const { ReliableMessaging } = require('../lib/hybrid/p2p/ReliableMessaging');

async function runTest() {
  console.log('Starting direct test for ReliableMessaging...');
  
  // Create two P2P services
  const p2p1 = new CoreP2PService({
    listenAddresses: ['/ip4/0.0.0.0/tcp/0'],
    bootstrapPeers: [],
    enableDHT: false,
    enableMDNS: true, // Enable mDNS for local discovery
    debug: true
  });

  const p2p2 = new CoreP2PService({
    listenAddresses: ['/ip4/0.0.0.0/tcp/0'],
    bootstrapPeers: [],
    enableDHT: false,
    enableMDNS: true, // Enable mDNS for local discovery
    debug: true
  });

  try {
    console.log('Starting P2P services...');
    await p2p1.start();
    await p2p2.start();

    console.log('P2P services started. Waiting for peer discovery...');
    
    // Wait a bit for mDNS discovery
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    // Get peer info
    const peerId2 = p2p2.getPeerId();
    console.log(`Peer 1 ID: ${p2p1.getPeerId()}`);
    console.log(`Peer 2 ID: ${peerId2}`);
    
    // Create reliable messaging instances
    console.log('Creating ReliableMessaging instances...');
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
