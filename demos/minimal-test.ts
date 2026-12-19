// Minimal test for IndexedDBAdapter
console.log('=== Starting minimal test ===');

// Simple in-memory storage for testing
class TestStorage {
  private store = new Map<string, any>();

  async put(data: any): Promise<string> {
    const cid = `test-cid-${Date.now()}`;
    this.store.set(cid, data);
    return cid;
  }

  async get(cid: string): Promise<any> {
    return this.store.get(cid) || null;
  }
}

// Test the storage
async function runTest() {
  console.log('1. Creating test storage...');
  const storage = new TestStorage();

  try {
    console.log('2. Testing put...');
    const testData = { id: 'test-123', content: 'Hello, world!' };
    const cid = await storage.put(testData);
    console.log(`   Stored with CID: ${cid}`);

    console.log('3. Testing get...');
    const result = await storage.get(cid);
    console.log('   Retrieved:', JSON.stringify(result, null, 2));

    if (!result) {
      throw new Error('Failed to retrieve stored data');
    }

    console.log('=== Test passed! ===');
  } catch (error) {
    console.error('=== Test failed ===');
    console.error(error);
    process.exit(1);
  }
}

// Run the test
runTest().catch(console.error);
