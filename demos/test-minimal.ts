// Minimal test to check libp2p imports
console.log('🔄 Starting minimal test...');

// Import only what we need from libp2p
import { createLibp2p } from 'libp2p';
import { webSockets } from '@libp2p/websockets';
import { noise } from '@chainsafe/libp2p-noise';
import { mplex } from '@libp2p/mplex';

console.log('✅ Successfully imported libp2p modules');

async function runTest() {
  console.log('🚀 Creating libp2p node...');
  
  try {
    // Create a simple libp2p node
    const node = await createLibp2p({
      addresses: {
        listen: ['/ip4/0.0.0.0/tcp/0/ws']
      },
      transports: [webSockets()],
      connectionEncryption: [noise()],
      streamMuxers: [mplex()]
    });
    
    console.log('✅ Created libp2p node with ID:', node.peerId.toString());
    
    // Start the node
    await node.start();
    console.log('✅ Node started successfully');
    
    // Log when we get new connections
    node.addEventListener('peer:connect', (evt) => {
      console.log(`🔗 Connected to peer: ${evt.detail.toString()}`);
    });
    
    console.log('🔄 Node is running. Press Ctrl+C to stop...');
    
    // Keep the process running
    await new Promise(() => {});
    
  } catch (error) {
    console.error('❌ Error creating libp2p node:', error);
  }
}

// Run the test
runTest().catch(console.error);
