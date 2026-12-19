// Simple test to run P2P service directly
console.log('=== Simple P2P Test ===');
console.log('Node.js version:', process.version);

// Import the P2P service directly from source
import { CoreP2PService } from './lib/hybrid/p2p/CoreP2PService';

// Configuration
const config = {
  listenAddresses: ['/ip4/0.0.0.0/tcp/0'],
  bootstrapPeers: [],
  enableDHT: true,
  enableMDNS: true,
  debug: true,
  connectionManager: {
    minConnections: 1,
    maxConnections: 10,
    autoDialInterval: 10000
  }
};

async function runTest() {
  console.log('Creating P2P service...');
  const p2p = new CoreP2PService(config);
  
  try {
    console.log('Starting P2P service...');
    await p2p.start();
    console.log('✅ P2P service started');
    
    // Log peer ID
    console.log('Peer ID:', p2p.getPeerId?.() || 'Not available');
    
    // Keep running for 10 seconds
    console.log('\nRunning for 10 seconds...');
    await new Promise(resolve => setTimeout(resolve, 10000));
    
  } catch (error) {
    console.error('❌ Test failed:', error);
    if (error instanceof Error && error.stack) {
      console.error(error.stack);
    }
    process.exit(1);
  } finally {
    console.log('\nStopping P2P service...');
    try {
      await p2p.stop();
      console.log('✅ P2P service stopped');
    } catch (error) {
      console.error('Error stopping P2P service:', error);
    }
  }
}

// Run the test
console.log('Starting test...');
runTest().catch(error => {
  console.error('Unhandled error:', error);
  process.exit(1);
});
