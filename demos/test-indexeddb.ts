// Test file for IndexedDBAdapter
console.log('1. Starting test script...');

// Enable debug logging
console.log('2. Setting up environment...');
(global as any).DEBUG = true;

// Import the adapter after setting up environment
console.log('3. Importing IndexedDBAdapter...');
import { IndexedDBAdapter } from './lib/hybrid/storage/indexedDBAdapter';
console.log('4. IndexedDBAdapter imported successfully');

// Test data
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

async function runTest() {
  console.log('5. === Starting IndexedDB Adapter Test ===');
  
  try {
    // Create instance
    console.log('6. Creating IndexedDBAdapter instance...');
    const adapter = new IndexedDBAdapter();
    console.log('7. IndexedDBAdapter instance created');
    
    // Test put
    console.log('8. Testing put...');
    console.log('   Test data:', JSON.stringify(testData, null, 2));
    const cid = await adapter.put(testData);
    console.log(`9. Stored with CID: ${cid}`);
    
    // Test get
    console.log('10. Testing get...');
    const retrieved = await adapter.get(cid);
    console.log('11. Retrieved:', JSON.stringify(retrieved, null, 2));
    
    if (!retrieved) {
      throw new Error('Failed to retrieve stored data');
    }
    
    // Test query
    console.log('12. Testing query...');
    const results = await adapter.query({
      type: 'test',
      authorId: 'user-123'
    });
    console.log(`13. Found ${results.length} matching items`);
    
    console.log('14. === Test completed successfully ===');
    return true;
  } catch (error) {
    console.error('=== Test failed ===');
    console.error(error);
    throw error;
  }
}

// Run the test
runTest()
  .then(() => process.exit(0))
  .catch(() => process.exit(1));
