// Test script to run the compiled P2P module using index.js
console.log('=== P2P Module Test (via index) ===');
console.log('Node.js version:', process.version);

// Import the compiled module
console.log('\nImporting compiled P2P module...');
let CoreP2PService;
try {
  const modulePath = './dist-p2p/lib/hybrid/p2p';
  console.log('Importing from:', require.resolve(modulePath));
  CoreP2PService = require(modulePath).CoreP2PService;
  console.log('✅ CoreP2PService imported successfully');
  console.log('CoreP2PService:', typeof CoreP2PService);
} catch (error) {
  console.error('❌ Failed to import CoreP2PService:', error);
  if (error.stack) {
    console.error(error.stack);
  }
  process.exit(1);
}

// If we got here, the import was successful
console.log('\n✅ Test completed successfully');
