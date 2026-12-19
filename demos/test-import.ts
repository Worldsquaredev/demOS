console.log('=== Testing module import ===');

// Try to import the module
import { IndexedDBAdapter } from './lib/hybrid/storage/indexedDBAdapter';

console.log('Successfully imported IndexedDBAdapter:', IndexedDBAdapter);

// If we get here, the import was successful
console.log('Test passed!');
