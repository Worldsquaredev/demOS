// Simple test that includes the MemoryStorageAdapter directly

// Inline the MemoryStorageAdapter class
class MemoryStorageAdapter {
  constructor(options = {}) {
    this.store = new Map();
    this.statusStore = new Map();
    this.debug = options.debug ?? false;
    this.namespace = options.namespace || 'default';
    this.log('Initialized MemoryStorageAdapter');
  }

  log(...args) {
    if (this.debug) {
      console.log(`[MemoryStorage:${this.namespace}]`, ...args);
    }
  }

  async put(data) {
    const { cid } = data;
    this.log(`Storing object with CID: ${cid}`);
    
    const entity = {
      cid,
      type: data.data.type,
      authorId: data.data.authorId,
      timestamp: data.timestamp,
      data: data.data,
      signature: data.signature,
      publicKey: data.publicKey,
      vectorClock: data.vectorClock || {},
      previousCid: data.previousCid
    };

    this.store.set(cid, entity);
    this.log(`Stored object with CID: ${cid}`);
    return cid;
  }

  async get(cid) {
    this.log(`Getting object with CID: ${cid}`);
    const entity = this.store.get(cid);
    
    if (!entity) {
      this.log(`Object with CID ${cid} not found`);
      return undefined;
    }

    return {
      cid: entity.cid,
      data: entity.data,
      timestamp: entity.timestamp,
      signature: entity.signature,
      publicKey: entity.publicKey,
      vectorClock: entity.vectorClock,
      previousCid: entity.previousCid
    };
  }

  async query(options = {}) {
    this.log('Querying objects with options:', options);
    
    let results = Array.from(this.store.values())
      .map(entity => ({
        cid: entity.cid,
        data: entity.data,
        timestamp: entity.timestamp,
        signature: entity.signature,
        publicKey: entity.publicKey,
        vectorClock: entity.vectorClock,
        previousCid: entity.previousCid
      }));

    // Apply filters
    if (options.type) {
      results = results.filter(item => item.data.type === options.type);
    }

    if (options.authorId) {
      results = results.filter(item => item.data.authorId === options.authorId);
    }

    // Apply sorting
    if (options.sortBy) {
      const sortOrder = options.sortOrder === 'desc' ? -1 : 1;
      results.sort((a, b) => {
        if (options.sortBy === 'timestamp') {
          return (a.timestamp - b.timestamp) * sortOrder;
        } else {
          return a.cid.localeCompare(b.cid) * sortOrder;
        }
      });
    }

    // Apply pagination
    if (options.offset) {
      results = results.slice(options.offset);
    }

    if (options.limit) {
      results = results.slice(0, options.limit);
    }

    this.log(`Query returned ${results.length} results`);
    return results;
  }

  async delete(cid) {
    this.log(`Deleting object with CID: ${cid}`);
    return this.store.delete(cid);
  }

  async clear() {
    this.log('Clearing all data');
    this.store.clear();
    this.statusStore.clear();
  }

  async getSyncStatus(key) {
    this.log(`Getting sync status for key: ${key}`);
    return this.statusStore.get(key);
  }

  async setSyncStatus(key, value) {
    this.log(`Setting sync status for key ${key}:`, value);
    this.statusStore.set(key, value);
  }
}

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
  console.log('=== Starting MemoryStorageAdapter Test ===');
  
  try {
    // Create instance
    console.log('1. Creating MemoryStorageAdapter instance...');
    const adapter = new MemoryStorageAdapter({ debug: true });
    
    // Test put
    console.log('2. Testing put...');
    const cid = await adapter.put(testData);
    console.log(`   Stored with CID: ${cid}`);
    
    // Test get
    console.log('3. Testing get...');
    const retrieved = await adapter.get(cid);
    console.log('   Retrieved:', JSON.stringify(retrieved, null, 2));
    
    if (!retrieved) {
      throw new Error('Failed to retrieve stored data');
    }
    
    // Test query
    console.log('4. Testing query...');
    const results = await adapter.query({
      type: 'test',
      authorId: 'user-123'
    });
    console.log(`   Found ${results.length} matching items`);
    
    // Test sync status
    console.log('5. Testing sync status...');
    await adapter.setSyncStatus('lastSync', Date.now());
    const lastSync = await adapter.getSyncStatus('lastSync');
    console.log('   Last sync time:', lastSync);
    
    // Test delete
    console.log('6. Testing delete...');
    const deleted = await adapter.delete(cid);
    console.log(`   Delete ${deleted ? 'succeeded' : 'failed'}`);
    
    // Verify delete
    const shouldBeMissing = await adapter.get(cid);
    if (shouldBeMissing) {
      throw new Error('Data was not deleted');
    }
    
    console.log('=== Test completed successfully ===');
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
