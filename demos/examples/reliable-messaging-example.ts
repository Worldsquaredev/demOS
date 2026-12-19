import { createLibp2p } from 'libp2p';
import { webSockets } from '@libp2p/websockets';
import { noise } from '@chainsafe/libp2p-noise';
import { mplex } from '@libp2p/mplex';
import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService';
import { createReliableMessaging } from '../lib/hybrid/p2p/ReliableMessaging';

// 1. Create a libp2p node
async function createNode() {
  const node = await createLibp2p({
    addresses: {
      listen: ['/ip4/0.0.0.0/tcp/0/ws'] // Listen on WebSockets
    },
    transports: [webSockets()],
    connectionEncryption: [noise()],
    streamMuxers: [mplex()]
  });

  return node;
}

// 2. Main example function
async function runExample() {
  try {
    console.log('Starting nodes...');
    
    // Create two nodes that will communicate with each other
    const node1 = await createNode();
    const node2 = await createNode();

    // Create CoreP2PService instances
    const p2pService1 = new CoreP2PService({
      // Configuration options
      listenAddresses: ['/ip4/0.0.0.0/tcp/0/ws'],
      bootstrapPeers: [],
      debug: true
    });

    const p2pService2 = new CoreP2PService({
      listenAddresses: ['/ip4/0.0.0.0/tcp/0/ws'],
      bootstrapPeers: [],
      debug: true
    });

    // Start the P2P services
    await p2pService1.start();
    await p2pService2.start();

    // Create ReliableMessaging instances
    const messaging1 = createReliableMessaging(p2pService1, {
      debug: true,
      ackTimeout: 5000, // 5 seconds
      maxRetries: 3
    });

    const messaging2 = createReliableMessaging(p2pService2, {
      debug: true,
      ackTimeout: 5000,
      maxRetries: 3
    });

    // Set up message handler on node 2
    messaging2.on('message', (msg) => {
      console.log(`\n📨 Node 2 received message:`, msg);
      
      // Echo the message back to the sender
      if (msg.sender) {
        console.log(`🔄 Echoing back to ${msg.sender}`);
        messaging2.sendReliable('echo', { 
          original: msg.data,
          timestamp: Date.now() 
        }, msg.sender);
      }
    });

    // Set up message handler on node 1
    messaging1.on('message', (msg) => {
      console.log(`\n📨 Node 1 received message:`, msg);
    });

    // Connect the nodes
    const node2Addr = node2.getMultiaddrs()[0];
    console.log(`\n🔗 Connecting to ${node2Addr}`);
    await node1.dial(node2Addr);

    console.log('\n🚀 Nodes connected and ready!');
    console.log('Node 1 ID:', p2pService1.getPeerId());
    console.log('Node 2 ID:', p2pService2.getPeerId());

    // Send a message from node 1 to node 2
    console.log('\n💌 Sending message from Node 1 to Node 2...');
    await messaging1.sendReliable('greeting', {
      text: 'Hello from Node 1!',
      timestamp: Date.now()
    }, p2pService2.getPeerId());

    // Example of broadcasting a message to all connected peers
    setTimeout(async () => {
      console.log('\n📢 Broadcasting message from Node 1...');
      await messaging1.sendReliable('broadcast', {
        text: 'Broadcast message from Node 1!',
        timestamp: Date.now()
      });
    }, 2000);

    // Clean up after 10 seconds
    setTimeout(async () => {
      console.log('\n🧹 Cleaning up...');
      await messaging1.stop();
      await messaging2.stop();
      await p2pService1.stop();
      await p2pService2.stop();
      process.exit(0);
    }, 10000);

  } catch (error) {
    console.error('Error in example:', error);
    process.exit(1);
  }
}

// Run the example
runExample().catch(console.error);
