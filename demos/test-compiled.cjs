// Enhanced test script with detailed logging
console.log('=== Enhanced P2P Test (Compiled) ===');
console.log('Node.js version:', process.version);
console.log('Current directory:', process.cwd());

// Log environment variables
console.log('\nEnvironment:');
console.log('- NODE_ENV:', process.env.NODE_ENV || 'not set');

// Log module resolution paths
console.log('\nModule paths:');
console.log(require.resolve.paths('.'));

// Import the compiled CoreP2PService
console.log('\nImporting CoreP2PService...');
let CoreP2PService;
try {
  const modulePath = './dist-test/lib/hybrid/p2p/CoreP2PService';
  console.log('Importing from:', require.resolve(modulePath));
  CoreP2PService = require(modulePath).CoreP2PService;
  console.log('CoreP2PService imported successfully');
} catch (err) {
  console.error('Failed to import CoreP2PService:', err);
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

// Create and start the service
async function run() {
  console.log('\n=== Creating P2P service ===');
  let p2p;
  try {
    console.log('Initializing CoreP2PService...');
    p2p = new CoreP2PService(config);
    console.log('CoreP2PService initialized');
    
    console.log('\n=== Starting P2P service ===');
    await p2p.start();
    console.log('✅ P2P service started successfully');
    
    console.log('\n=== Service Info ===');
    console.log('Peer ID:', p2p.getPeerId ? p2p.getPeerId() : 'Not available');
    
    // Keep running for 20 seconds
    console.log('\n=== Running for 20 seconds ===');
    for (let i = 0; i < 20; i++) {
      process.stdout.write(`\rRunning... ${i + 1}/20 seconds`);
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    console.log('\nTest completed');
    
  } catch (err) {
    console.error('\n❌ Error:', err);
    if (err.stack) {
      console.error(err.stack);
    }
  } finally {
    if (p2p && typeof p2p.stop === 'function') {
      try {
        console.log('\n=== Stopping P2P service ===');
        await p2p.stop();
        console.log('✅ P2P service stopped successfully');
      } catch (stopErr) {
        console.error('Error stopping P2P service:', stopErr);
      }
    }
    console.log('\n=== Test finished ===');
  }
}

// Run the test with error handling
console.log('\n=== Starting test ===');
run().catch(err => {
  console.error('Unhandled error in test:', err);
  process.exit(1);
});
