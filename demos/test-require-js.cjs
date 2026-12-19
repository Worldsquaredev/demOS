// Simple CommonJS test to require the compiled .js file directly
console.log('=== Direct Require Test (CommonJS) ===');
console.log('Node.js version:', process.version);

// Try to require the .js file directly
const path = require('path');
const filePath = path.resolve(__dirname, 'dist-p2p/lib/hybrid/p2p/CoreP2PService.js');

console.log(`Requiring file: ${filePath}`);

try {
  console.log('Requiring module...');
  const module = require(filePath);
  console.log('✅ Module required successfully');
  console.log('Exports:', Object.keys(module));
  
  if (module.CoreP2PService) {
    console.log('✅ CoreP2PService export found');
  } else {
    console.log('❌ CoreP2PService export not found');
  }
} catch (error) {
  console.error('❌ Require failed:', error);
  if (error.stack) {
    console.error(error.stack);
  }
}
