// Minimal test script to import and log CoreP2PService
console.log('=== Minimal P2P Test ===');
console.log('Node.js version:', process.version);

async function test() {
  try {
    console.log('Importing CoreP2PService...');
    const { CoreP2PService } = await import('./lib/hybrid/p2p/CoreP2PService');
    console.log('✅ CoreP2PService imported successfully');
    
    console.log('Creating instance...');
    const p2p = new CoreP2PService({
      listenAddresses: ['/ip4/0.0.0.0/tcp/0'],
      bootstrapPeers: [],
      debug: true
    });
    
    console.log('✅ P2P service instance created');
    
    console.log('Starting service...');
    await p2p.start();
    console.log('✅ P2P service started');
    
    console.log('Peer ID:', p2p.getPeerId?.() || 'Not available');
    
    // Keep running for 10 seconds
    console.log('\nRunning for 10 seconds...');
    await new Promise(resolve => setTimeout(resolve, 10000));
    
    console.log('\nStopping service...');
    await p2p.stop();
    console.log('✅ P2P service stopped');
    
  } catch (error) {
    console.error('❌ Test failed:', error);
    if (error instanceof Error && error.stack) {
      console.error(error.stack);
    }
    process.exit(1);
  }
}

test().catch(console.error);
