const { HybridStorage } = require('./HybridStorage.cjs');
const { MemoryStorageAdapter } = require('./memoryAdapter');

// Simple test
async function runTest() {
  console.log('=== Starting Simple HybridStorage Test ===');
  
  try {
    // Create adapters
    console.log('1. Creating adapters...');
    const memory1 = new MemoryStorageAdapter({ debug: true });
    const memory2 = new MemoryStorageAdapter({ debug: true });

    // Create HybridStorage
    console.log('2. Creating HybridStorage...');
    const hybrid = new HybridStorage([memory1, memory2], { 
      debug: true, 
      continueOnError: true 
    });

    // Test data
    const testData = {
      cid: 'test-123',
      data: {
        type: 'test',
        authorId: 'test-user',
        content: 'Hello, Hybrid Storage!'
      },
      timestamp: Date.now(),
      signature: 'test-sig',
      publicKey: 'test-pubkey'
    };

    // Test put
    console.log('3. Testing put...');
    const cid = await hybrid.put(testData);
    console.log(`Stored with CID: ${cid}`);

    // Test get
    console.log('4. Testing get...');
    const retrieved = await hybrid.get(cid);
    console.log('Retrieved:', retrieved ? 'Success' : 'Failed');

    // Test query
    console.log('5. Testing query...');
    const results = await hybrid.query({
      type: 'test',
      authorId: 'test-user'
    });
    console.log(`Found ${results.length} results`);

    // Test delete
    console.log('6. Testing delete...');
    const deleted = await hybrid.delete(cid);
    console.log(`Delete ${deleted ? 'succeeded' : 'failed'}`);

    // Verify delete
    console.log('7. Verifying delete...');
    const shouldBeGone = await hybrid.get(cid);
    console.log(`Data ${shouldBeGone ? 'still exists' : 'successfully deleted'}`);

    console.log('=== Test completed successfully ===');
  } catch (error) {
    console.error('Test failed:', error);
    process.exit(1);
  }
}

// Run the test
runTest().catch(console.error);
