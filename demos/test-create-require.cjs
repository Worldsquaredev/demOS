// Test using createRequire to import the module
const { createRequire } = require('module');
const path = require('path');

console.log('=== Create Require Test ===');
console.log('Node.js version:', process.version);

// Create a require function that uses the current module's context
const requireModule = createRequire(__filename);

// Resolve the path to the module
const modulePath = path.resolve(__dirname, 'dist-p2p/lib/hybrid/p2p/CoreP2PService.js');
console.log(`Requiring: ${modulePath}`);

try {
  console.log('Importing module...');
  const module = requireModule(modulePath);
  console.log('✅ Module imported successfully');
  console.log('Exports:', Object.keys(module));
  
  if (module.CoreP2PService) {
    console.log('✅ CoreP2PService export found');
  } else {
    console.log('❌ CoreP2PService export not found');
  }
} catch (error) {
  console.error('❌ Import failed:', error);
  if (error.stack) {
    console.error(error.stack);
  }
}
