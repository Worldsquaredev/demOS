// Minimal test to just import and log the module
console.log('=== Import Test ===');
console.log('Node.js version:', process.version);

async function testImport() {
  try {
    console.log('Importing module...');
    const module = await import('./lib/hybrid/p2p/CoreP2PService');
    console.log('✅ Module imported successfully');
    console.log('Exports:', Object.keys(module));
  } catch (error) {
    console.error('❌ Import failed:', error);
    if (error instanceof Error && error.stack) {
      console.error(error.stack);
    }
  }
}

testImport().catch(console.error);
