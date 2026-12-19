// Simple in-memory storage adapter for testing
class SimpleMemoryAdapter {
  constructor(options = {}) {
    this.store = new Map();
    this.statusStore = new Map();
    this.debug = options.debug || false;
    this.namespace = options.namespace || 'default';
    this.log('Initialized SimpleMemoryAdapter');
  }

  // Log a debug message if debug mode is enabled
  log(...args) {
    if (this.debug) {
      console.log(`[SimpleMemory:${this.namespace}]`, ...args);
    }
  }

  // Store an object in memory
  async put(data) {
    const cid = data.cid || `mem-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    this.log(`Storing object with CID: ${cid}`);
    
    // Ensure data has required fields
    const entity = {
      cid,
      type: data.data?.type || 'unknown',
      authorId: data.data?.authorId || 'unknown',
      timestamp: data.timestamp || Date.now(),
      data: data.data || {},
      signature: data.signature || '',
      publicKey: data.publicKey || '',
      vectorClock: data.vectorClock || {},
      previousCid: data.previousCid
    };

    this.store.set(cid, entity);
    this.log(`Stored object with CID: ${cid}`);
    return cid;
  }

  // Retrieve an object by CID
  async get(cid) {
    this.log(`Getting object with CID: ${cid}`);
    const entity = this.store.get(cid);
    
    if (!entity) {
      this.log(`Object with CID ${cid} not found`);
      return null;
    }

    // Convert to expected format
    return {
      cid: entity.cid,
      data: entity.data,
      timestamp: entity.timestamp,
      signature: entity.signature,
      publicKey: entity.publicKey
    };
  }

  // Query objects by type and/or authorId
  async query(options = {}) {
    const { type, authorId } = options;
    this.log(`Querying objects with type: ${type}, authorId: ${authorId}`);
    
    const results = [];
    for (const [cid, entity] of this.store.entries()) {
      if ((!type || entity.type === type) && 
          (!authorId || entity.authorId === authorId)) {
        results.push({
          cid,
          data: entity.data,
          timestamp: entity.timestamp,
          signature: entity.signature,
          publicKey: entity.publicKey
        });
      }
    }
    
    this.log(`Found ${results.length} matching objects`);
    return results;
  }

  // Delete an object by CID
  async delete(cid) {
    this.log(`Deleting object with CID: ${cid}`);
    return this.store.delete(cid);
  }

  // Clear all data
  async clear() {
    this.store.clear();
    this.statusStore.clear();
    this.log('Cleared all data');
  }

  // Get sync status for a key
  async getSyncStatus(key) {
    this.log(`Getting sync status for key: ${key}`);
    return this.statusStore.get(key) || null;
  }

  // Set sync status for a key
  async setSyncStatus(key, value) {
    this.log(`Setting sync status for key: ${key}`, value);
    this.statusStore.set(key, value);
  }
}

// Create a new instance of SimpleMemoryAdapter
function createSimpleMemoryAdapter(options = {}) {
  return new SimpleMemoryAdapter(options);
}

// Export for CommonJS
module.exports = {
  SimpleMemoryAdapter,
  createSimpleMemoryAdapter
};
