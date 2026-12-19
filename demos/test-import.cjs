console.log('=== Testing module import with require ===');

// Try to import the module using require
console.log('Attempting to require module...');
try {
  const { IndexedDBAdapter } = require('./lib/hybrid/storage/indexedDBAdapter');
  console.log('Successfully required module');
} catch (error) {
  console.error('Error requiring module:', error);
  throw error;
}

console.log('Successfully required IndexedDBAdapter:', IndexedDBAdapter);

// If we get here, the require was successful
console.log('Test passed!');
