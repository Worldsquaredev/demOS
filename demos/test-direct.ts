// Test script that imports directly from TypeScript source
console.log('=== Direct TypeScript Import Test ===');
console.log('Node.js version:', process.version);
console.log('Current directory:', process.cwd());

async function runTest() {
  try {
    console.log('\n=== Importing CoreP2PService from source ===');
    const { CoreP2PService } = await import('./lib/hybrid/p2p/CoreP2PService');
    console.log('✅ Successfully imported CoreP2PService');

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

    console.log('\n=== Creating P2P service ===');
    const p2p = new CoreP2PService(config);
    console.log('✅ P2P service instance created');

    console.log('\n=== Starting P2P service ===');
    await p2p.start();
    console.log('✅ P2P service started');
    console.log('Peer ID:', p2p.getPeerId ? p2p.getPeerId() : 'Not available');

    // Keep running for 10 seconds
    console.log('\n=== Running for 10 seconds ===');
    for (let i = 0; i < 10; i++) {
      process.stdout.write(`\rRunning... ${i + 1}/10 seconds`);
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    console.log('\n✅ Test completed');

  } catch (error) {
    console.error('\n❌ Test failed:', error);
    if (error instanceof Error && error.stack) {
      console.error(error.stack);
    }
    process.exit(1);
  } finally {
    console.log('\n=== Test finished ===');
  }
}

// Run the test
console.log('\n=== Starting test ===');
runTest().catch(err => {
  console.error('Unhandled error:', err);
  process.exit(1);
});
