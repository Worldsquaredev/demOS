import { MemoryStorageAdapter } from './lib/hybrid/storage/memoryAdapter';

// Enable debug logging
(global as any).DEBUG = true;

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
  const log = (message: string, ...args: any[]) => {
    console.log(`[${new Date().toISOString()}] ${message}`, ...args);
  };

  log('=== Starting MemoryStorageAdapter Test ===');
  
  try {
    // Create instance
    log('1. Creating MemoryStorageAdapter instance...');
    const adapter = new MemoryStorageAdapter({ debug: true });
    log('   Instance created successfully');
    
    // Test put
    log('2. Testing put...');
    log('   Input data:', JSON.stringify(testData, null, 2));
    const cid = await adapter.put(testData);
    log(`   Stored with CID: ${cid}`);
    
    // Test get
    log('3. Testing get...');
    const retrieved = await adapter.get(cid);
    log('   Retrieved data:', JSON.stringify(retrieved, null, 2));
    
    if (!retrieved) {
      throw new Error('Failed to retrieve stored data');
    }
    
    if (JSON.stringify(retrieved.data) !== JSON.stringify(testData.data)) {
      throw new Error('Retrieved data does not match original data');
    }
    
    // Test query
    log('4. Testing query...');
    const query = { type: 'test', authorId: 'user-123' };
    log('   Querying with:', JSON.stringify(query, null, 2));
    const results = await adapter.query(query);
    log(`   Found ${results.length} matching items`);
    
    if (results.length === 0) {
      throw new Error('Query returned no results');
    }
    
    // Test sync status
    log('5. Testing sync status...');
    const testStatus = { lastSync: Date.now(), status: 'success' };
    log('   Setting status:', JSON.stringify(testStatus, null, 2));
    await adapter.setSyncStatus('lastSync', testStatus);
    
    const lastSync = await adapter.getSyncStatus('lastSync');
    log('   Retrieved status:', JSON.stringify(lastSync, null, 2));
    
    if (JSON.stringify(lastSync) !== JSON.stringify(testStatus)) {
      throw new Error('Retrieved status does not match set status');
    }
    
    // Test delete
    log('6. Testing delete...');
    const deleted = await adapter.delete(cid);
    log(`   Delete operation ${deleted ? 'succeeded' : 'failed'}`);
    
    if (!deleted) {
      throw new Error('Delete operation returned false');
    }
    
    // Verify delete
    const shouldBeMissing = await adapter.get(cid);
    if (shouldBeMissing) {
      throw new Error('Data was not deleted');
    }
    
    log('=== Test completed successfully ===');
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
