// Simple test adapter that doesn't rely on IndexedDB
console.log('=== Starting adapter test ===');

// Simple in-memory storage
class SimpleStorage {
  private store: Map<string, any> = new Map();

  async put(data: any): Promise<string> {
    const cid = `test-cid-${Date.now()}`;
    this.store.set(cid, data);
    return cid;
  }

  async get(cid: string): Promise<any> {
    return this.store.get(cid) || null;
  }

  async query(type: string, filter: Record<string, any> = {}): Promise<any[]> {
    return Array.from(this.store.values())
      .filter(item => item.data && item.data.type === type)
      .filter(item => 
        Object.entries(filter).every(([key, value]) => item.data[key] === value)
      );
  }

  async getStatus(): Promise<{ lastSync: number }> {
    return { lastSync: Date.now() };
  }
}

// Test the simple storage
async function runTest() {
  console.log('Creating storage instance...');
  const storage = new SimpleStorage();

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

  try {
    // Test put
    console.log('Testing put...');
    const cid = await storage.put(testData);
    console.log(`Stored with CID: ${cid}`);
    
    // Test get
    console.log('Testing get...');
    const retrieved = await storage.get(cid);
    console.log('Retrieved:', JSON.stringify(retrieved, null, 2));
    
    if (!retrieved) {
      throw new Error('Failed to retrieve stored data');
    }
    
    // Test query
    console.log('Testing query...');
    const results = await storage.query('test', { authorId: 'user-123' });
    console.log(`Query results (${results.length} items):`, JSON.stringify(results, null, 2));
    
    // Test status
    console.log('Testing status...');
    const status = await storage.getStatus();
    console.log('Status:', status);
    
    console.log('\n=== All tests passed! ===');
  } catch (error) {
    console.error('\n=== Test failed ===');
    console.error(error);
    process.exit(1);
  }
}

// Run the test
runTest().catch(console.error);
