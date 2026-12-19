// Simple test for HybridStorage
const { HybridStorage, MemoryStorageAdapter } = require('./HybridStorage.cjs');

// Create test data
function createTestData(id) {
  return {
    cid: `test-cid-${id}`,
    data: {
      type: 'test',
      title: `Test Item ${id}`,
      content: `This is test item ${id}`,
      authorId: 'user-123'
    },
    signature: `test-signature-${id}`,
    publicKey: 'test-public-key',
    timestamp: Date.now() + id, // Ensure unique timestamps
    vectorClock: {},
  };
}

async function runTest() {
  console.log('=== Starting HybridStorage Test ===');
  
  try {
    // Create adapters
    console.log('1. Creating adapters...');
    const adapter1 = new MemoryStorageAdapter({ debug: true, namespace: 'adapter1' });
    const adapter2 = new MemoryStorageAdapter({ debug: true, namespace: 'adapter2' });
    
    // Create hybrid storage
    console.log('2. Creating HybridStorage...');
    const hybridStorage = new HybridStorage([adapter1, adapter2], { debug: true });
    
    // Test data
    const testData1 = createTestData(1);
    const testData2 = createTestData(2);
    
    // Test put
    console.log('3. Testing put...');
    const cid1 = await hybridStorage.put(testData1);
    console.log('   Stored with CID:', cid1);
    
    // Test get
    console.log('4. Testing get...');
    const retrieved1 = await hybridStorage.get(cid1);
    console.log('   Retrieved:', retrieved1 ? 'Success' : 'Failed');
    
    if (!retrieved1) {
      throw new Error('Failed to retrieve stored data');
    }
    
    // Test query
    console.log('5. Testing query...');
    await hybridStorage.put(testData2);
    const results = await hybridStorage.query({
      type: 'test',
      authorId: 'user-123'
    });
    console.log(`   Found ${results.length} items`);
    
    if (results.length !== 2) {
      throw new Error(`Expected 2 items, got ${results.length}`);
    }
    
    // Test sync status
    console.log('6. Testing sync status...');
    const testStatus = { lastSync: Date.now(), status: 'success' };
    await hybridStorage.setSyncStatus('test-status', testStatus);
    const status = await hybridStorage.getSyncStatus('test-status');
    console.log('   Retrieved status:', JSON.stringify(status, null, 2));
    
    // Test delete
    console.log('7. Testing delete...');
    const deleted = await hybridStorage.delete(cid1);
    console.log('   Delete', deleted ? 'succeeded' : 'failed');
    
    // Verify delete
    const shouldBeMissing = await hybridStorage.get(cid1);
    if (shouldBeMissing) {
      throw new Error('Data was not deleted');
    }
    
    // Test with one failing adapter
    console.log('8. Testing with failing adapter...');
    const failingAdapter = {
      put: async () => { throw new Error('Failed on purpose'); },
      get: async () => { throw new Error('Failed on purpose'); },
      query: async () => { throw new Error('Failed on purpose'); },
      delete: async () => { throw new Error('Failed on purpose'); },
      clear: async () => { throw new Error('Failed on purpose'); },
      getSyncStatus: async () => { throw new Error('Failed on purpose'); },
      setSyncStatus: async () => { throw new Error('Failed on purpose'); }
    };
    
    const resilientHybrid = new HybridStorage(
      [failingAdapter, adapter1, adapter2],
      { debug: true, continueOnError: true }
    );
    
    // This should work because it will use the working adapters
    const cid2 = await resilientHybrid.put(createTestData(3));
    console.log('   Successfully stored with failing adapter in chain');
    
    const result = await resilientHybrid.get(cid2);
    console.log('   Successfully retrieved with failing adapter in chain:', result ? 'Success' : 'Failed');
    
    console.log('=== All tests passed ===');
    return true;
  } catch (error) {
    console.error('=== Test failed ===');
    console.error(error);
    throw error;
  }
}

// Run the test
runTest()
  .then(() => console.log('Test completed'))
  .catch(() => console.error('Test failed'));
