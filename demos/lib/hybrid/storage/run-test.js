const { createSimpleMemoryAdapter } = require('./simple-memory-adapter');
const { createHybridStorage } = require('./simple-hybrid');

async function runTest() {
  console.log('=== Starting Hybrid Storage Test ===');
  
  try {
    // Create two memory adapters
    const adapter1 = createSimpleMemoryAdapter({ debug: true, namespace: 'adapter1' });
    const adapter2 = createSimpleMemoryAdapter({ debug: true, namespace: 'adapter2' });

    // Create hybrid storage with both adapters
    const storage = createHybridStorage([adapter1, adapter2], { 
      debug: true,
      continueOnError: true
    });

    // Test data
    const testData = {
      cid: `test-${Date.now()}`,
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
    console.log('1. Testing put...');
    const cid = await storage.put(testData);
    console.log(`Stored with CID: ${cid}`);

    // Test get
    console.log('\n2. Testing get...');
    const retrieved = await storage.get(cid);
    console.log('Retrieved:', retrieved ? 'Success' : 'Failed');

    // Test query
    console.log('\n3. Testing query...');
    const results = await storage.query({
      type: 'test',
      authorId: 'test-user'
    });
    console.log(`Found ${results.length} results`);

    // Test sync status
    console.log('\n4. Testing sync status...');
    const statusKey = 'test-status';
    await storage.setSyncStatus(statusKey, { synced: true, timestamp: Date.now() });
    const status = await storage.getSyncStatus(statusKey);
    console.log('Retrieved status:', status);

    // Test delete
    console.log('\n5. Testing delete...');
    const deleted = await storage.delete(cid);
    console.log(`Delete ${deleted ? 'succeeded' : 'failed'}`);

    // Verify delete
    console.log('\n6. Verifying delete...');
    const shouldBeGone = await storage.get(cid);
    console.log(`Data ${shouldBeGone ? 'still exists' : 'successfully deleted'}`);

    // Test clear
    console.log('\n7. Testing clear...');
    await storage.clear();
    console.log('All data cleared');

    console.log('\n=== Test completed successfully ===');
  } catch (error) {
    console.error('Test failed:', error);
    process.exit(1);
  }
}

// Run the test
runTest().catch(console.error);
