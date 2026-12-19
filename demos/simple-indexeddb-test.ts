// Simple test for IndexedDBAdapter
console.log('=== Starting simple IndexedDB test ===');

// Enable TypeScript support
require('ts-node/register');

// Test data
const testData = {
  data: {
    id: 'test-123',
    type: 'test',
    title: 'Test Item',
    content: 'This is a test',
    authorId: 'user-123'
  },
  signature: 'test-sig',
  publicKey: 'test-pubkey',
  timestamp: Date.now(),
  vectorClock: {},
  cid: ''
};

async function runTest() {
  console.log('1. Importing IndexedDBAdapter...');
  
  try {
    console.log('1.1. Requiring IndexedDBAdapter...');
    const { IndexedDBAdapter } = require('./lib/hybrid/storage/indexedDBAdapter');
    console.log('1.2. IndexedDBAdapter imported successfully');
    
    console.log('2. Creating IndexedDBAdapter instance...');
    const adapter = new IndexedDBAdapter();

    // Test put
    console.log('3. Testing put...');
    const cid = await adapter.put({
      ...testData,
      cid: `test-cid-${Date.now()}`
    });
    console.log(`   Stored with CID: ${cid}`);
    
    // Test get
    console.log('4. Testing get...');
    const retrieved = await adapter.get(cid);
    console.log('   Retrieved:', JSON.stringify(retrieved, null, 2));
    
    if (!retrieved) {
      throw new Error('Failed to retrieve stored data');
    }
    
    console.log('=== Test passed! ===');
    return true;
  } catch (error) {
    console.error('=== Test failed ===');
    console.error(error);
    throw error;
  }
}

// Run the test
console.log('=== Starting test execution ===');
runTest()
  .then(() => {
    console.log('=== Test completed successfully ===');
    process.exit(0);
  })
  .catch(error => {
    console.error('=== Test failed with error ===');
    console.error(error);
    process.exit(1);
  });
