import { HybridStorage, createHybridStorage } from './HybridStorage';
import { MemoryStorageAdapter } from './memoryAdapter';
import { LocalStorageAdapter, createLocalStorageAdapter } from './LocalStorageAdapter';
import { SessionStorageAdapter, createSessionStorageAdapter } from './SessionStorageAdapter';
import { IndexedDBAdapter, createIndexedDBAdapter } from './indexedDBAdapter';

// Helper function to create test data
function createTestData(id: string) {
  return {
    cid: `test-${id}`,
    data: {
      type: 'test',
      authorId: 'test-author',
      title: `Test ${id}`,
      content: `This is test content ${id}`
    },
    timestamp: Date.now(),
    signature: `sig-${id}`,
    publicKey: `pubkey-${id}`
  };
}

async function testHybridStorage() {
  console.log('=== Starting HybridStorage with Multiple Adapters Test ===');
  
  try {
    // 1. Create adapters with debug logging enabled
    console.log('1. Creating adapters...');
    const memoryAdapter = new MemoryStorageAdapter({ debug: true });
    const localStorageAdapter = createLocalStorageAdapter({ 
      namespace: 'demos-test',
      debug: true 
    });
    const sessionStorageAdapter = createSessionStorageAdapter({
      namespace: 'demos-test-session',
      debug: true
    });
    const indexedDBAdapter = await createIndexedDBAdapter({
      dbName: 'demos-test-db',
      debug: true
    });

    // 2. Create HybridStorage with all adapters
    console.log('2. Creating HybridStorage with adapters...');
    const hybridStorage = createHybridStorage(
      [
        memoryAdapter,           // Highest priority (fastest, in-memory)
        sessionStorageAdapter,   // Medium priority (session-persistent)
        localStorageAdapter,     // Lower priority (persistent)
        indexedDBAdapter         // Lowest priority (persistent, queryable)
      ],
      { debug: true, continueOnError: true }
    );

    // 3. Test basic operations
    console.log('3. Testing basic operations...');
    const testId = `item-${Date.now()}`;
    const testData = createTestData(testId);

    // Put data
    console.log('Putting test data...');
    const cid = await hybridStorage.put(testData);
    console.log(`Stored data with CID: ${cid}`);

    // Get data
    console.log('Retrieving data...');
    const retrieved = await hybridStorage.get(cid);
    console.log('Retrieved data:', retrieved);

    // Query data
    console.log('Querying data...');
    const queryResults = await hybridStorage.query({
      type: 'test',
      authorId: 'test-author'
    });
    console.log(`Found ${queryResults.length} matching items`);

    // Test sync status
    console.log('Testing sync status...');
    const statusKey = `status-${testId}`;
    await hybridStorage.setSyncStatus(statusKey, { synced: true, timestamp: Date.now() });
    const status = await hybridStorage.getSyncStatus(statusKey);
    console.log('Retrieved sync status:', status);

    // Test delete
    console.log('Deleting test data...');
    const deleted = await hybridStorage.delete(cid);
    console.log(`Data ${deleted ? 'successfully deleted' : 'failed to delete'}`);

    // Verify delete
    const shouldBeDeleted = await hybridStorage.get(cid);
    console.log(`Data after deletion: ${shouldBeDeleted ? 'exists' : 'not found'}`);

    // Test clear
    console.log('Clearing all data...');
    await hybridStorage.clear();
    console.log('All data cleared');

    console.log('=== All tests completed successfully ===');
  } catch (error) {
    console.error('Test failed:', error);
    throw error;
  }
}

// Run the test
if (require.main === module) {
  testHybridStorage().catch(console.error);
}

export { testHybridStorage };
