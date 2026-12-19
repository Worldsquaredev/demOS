/**
 * Direct test for IndexedDBAdapter
 * Run with: npx ts-node direct-indexeddb-test.ts
 */

console.log('=== Starting direct IndexedDB test ===');

// Simple test data
const testProposal = {
  id: 'test-id-123',
  title: 'Test Proposal',
  description: 'This is a test proposal',
  content: 'Test content',
  authorId: 'test-user-123',
  status: 'draft' as const,
  tags: ['test'],
  metadata: {},
  createdAt: Date.now(),
  updatedAt: Date.now()
};

// Simple signed object
const signedObject = {
  data: testProposal,
  signature: 'test-signature',
  publicKey: 'test-public-key',
  timestamp: Date.now(),
  vectorClock: {},
  cid: `test-cid-${Date.now()}`,
  type: 'proposal' as const
};

async function runTest() {
  console.log('Loading IndexedDBAdapter...');
  const { IndexedDBAdapter } = await import('./lib/hybrid/storage/indexedDBAdapter');
  console.log('IndexedDBAdapter loaded');
  
  const adapter = new IndexedDBAdapter();
  
  try {
    // Test storage
    console.log('Storing object...');
    const storedCid = await adapter.put(signedObject);
    console.log(`Stored object with CID: ${storedCid}`);
    
    // Test retrieval
    console.log('Retrieving object...');
    const retrieved = await adapter.get(storedCid);
    console.log('Retrieved object:', JSON.stringify(retrieved, null, 2));
    
    // Simple assertion
    console.log('Running assertions...');
    if (!retrieved) {
      throw new Error('Failed to retrieve the stored object');
    }
    
    if (retrieved.data.title !== testProposal.title) {
      throw new Error(`Title mismatch: expected "${testProposal.title}", got "${retrieved.data.title}"`);
    }
    
    console.log('Test passed!');
  } catch (error) {
    console.error('Test failed:', error);
    process.exit(1);
  }
}

// Run the test
runTest().catch(error => {
  console.error('Unhandled error:', error);
  process.exit(1);
});
