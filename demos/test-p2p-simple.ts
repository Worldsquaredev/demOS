// Simple test script for CoreP2PService
console.log('=== Starting P2P Test ===');

// Import the CoreP2PService
import { CoreP2PService } from './lib/hybrid/p2p/CoreP2PService';

// Create a simple test function
async function runTest() {
  console.log('Creating P2P service instance...');
  
  // Create a simple configuration
  const config = {
    listenAddresses: ['/ip4/0.0.0.0/tcp/0'],
    bootstrapPeers: [],
    enableDHT: true,
    enableMDNS: true,
    debug: true
  };

  // Create the service
  const p2pService = new CoreP2PService(config);
  
  console.log('Starting P2P service...');
  await p2pService.start();
  
  console.log('P2P Service started successfully!');
  console.log('Peer ID:', p2pService.getPeerId());
  
  // Keep the service running for a while
  await new Promise(resolve => setTimeout(resolve, 10000));
  
  console.log('Stopping P2P service...');
  await p2pService.stop();
  console.log('P2P Service stopped');
}

// Run the test
runTest().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
