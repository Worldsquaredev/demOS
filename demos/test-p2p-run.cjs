// Test script to run the compiled P2P module (CommonJS)
console.log('=== P2P Module Test (Compiled) ===');
console.log('Node.js version:', process.version);

// Import the compiled module
console.log('\nImporting compiled P2P module...');
let CoreP2PService;
try {
  const modulePath = './dist-p2p/lib/hybrid/p2p/CoreP2PService';
  console.log('Importing from:', require.resolve(modulePath));
  CoreP2PService = require(modulePath).CoreP2PService;
  console.log('✅ CoreP2PService imported successfully');
} catch (error) {
  console.error('❌ Failed to import CoreP2PService:', error);
  process.exit(1);
}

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

// Run the test
async function runTest() {
  console.log('\n=== Creating P2P service ===');
  const p2p = new CoreP2PService(config);
  
  try {
    console.log('\n=== Starting P2P service ===');
    await p2p.start();
    console.log('✅ P2P service started');
    
    // Log peer ID
    console.log('\n=== Service Info ===');
    console.log('Peer ID:', p2p.getPeerId ? p2p.getPeerId() : 'Not available');
    
    // Keep running for 30 seconds
    console.log('\n=== Running for 30 seconds ===');
    for (let i = 0; i < 30; i++) {
      process.stdout.write(`\rRunning... ${i + 1}/30 seconds`);
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    console.log('\n✅ Test completed');
    
  } catch (error) {
    console.error('\n❌ Test failed:', error);
    if (error.stack) {
      console.error(error.stack);
    }
  } finally {
    if (p2p && typeof p2p.stop === 'function') {
      try {
        console.log('\n=== Stopping P2P service ===');
        await p2p.stop();
        console.log('✅ P2P service stopped');
      } catch (stopError) {
        console.error('Error stopping P2P service:', stopError);
      }
    }
  }
}

// Run the test
console.log('\n=== Starting test ===');
runTest().catch(error => {
  console.error('Unhandled error in test:', error);
  process.exit(1);
});
