// Simple test for IndexedDBAdapter
console.log('1. Starting simple test...');

// Import the adapter
console.log('2. Importing IndexedDBAdapter...');
import { IndexedDBAdapter } from './lib/hybrid/storage/indexedDBAdapter';
console.log('3. IndexedDBAdapter imported');

// Create instance
console.log('4. Creating instance...');
const adapter = new IndexedDBAdapter();
console.log('5. Instance created');

// Simple test data
const testData = {
  cid: 'test-cid-123',
  data: {
    type: 'test',
    title: 'Test Item',
    content: 'This is a test',
    authorId: 'user-123'
  },
  signature: 'test-signature',
  publicKey: 'test-public-key',
  timestamp: Date.now(),
  vectorClock: {},
  previousCid: undefined
};

// Test put
console.log('6. Testing put...');
try {
  const cid = await adapter.put(testData);
  console.log('7. Put successful, CID:', cid);
  
  // Test get
  console.log('8. Testing get...');
  const result = await adapter.get(cid);
  console.log('9. Get result:', result ? 'Success' : 'Failed');
  
  if (result) {
    console.log('10. Retrieved data:', JSON.stringify(result, null, 2));
  }
  
  console.log('11. Test completed successfully');
} catch (error) {
  console.error('Test failed:', error);
  process.exit(1);
}
