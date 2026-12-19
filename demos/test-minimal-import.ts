// Minimal test to import and log CoreP2PService
console.log('=== Minimal Import Test ===');

async function testImport() {
  try {
    console.log('Importing CoreP2PService...');
    const module = await import('./lib/hybrid/p2p/CoreP2PService');
    console.log('✅ Module imported successfully');
    console.log('Exports:', Object.keys(module));
    
    if (module.CoreP2PService) {
      console.log('✅ CoreP2PService found in exports');
    } else {
      console.log('❌ CoreP2PService not found in exports');
    }
  } catch (error) {
    console.error('❌ Import failed:', error);
    if (error instanceof Error && error.stack) {
      console.error(error.stack);
    }
  }
}

testImport().catch(console.error);
