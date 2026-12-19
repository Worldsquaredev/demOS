// Simple CommonJS test to require the compiled module
console.log('=== Require Test (CommonJS) ===');
console.log('Node.js version:', process.version);

try {
  console.log('Requiring module...');
  const module = require('./dist-p2p/lib/hybrid/p2p/CoreP2PService');
  console.log('✅ Module required successfully');
  console.log('Exports:', Object.keys(module));
} catch (error) {
  console.error('❌ Require failed:', error);
  if (error.stack) {
    console.error(error.stack);
  }
}
