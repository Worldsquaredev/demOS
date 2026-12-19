// Simple in-memory storage adapter for testing
class MemoryStorageAdapter {
  constructor(options = {}) {
    this.store = new Map();
    this.statusStore = new Map();
    this.debug = options.debug || false;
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

// Hybrid Storage implementation
class HybridStorage {
  constructor(adapters = [], options = {}) {
    this.adapters = [...adapters];
    this.options = {
      debug: options.debug || false,
      continueOnError: options.continueOnError !== false // Default to true
    };
    this.log('Initialized HybridStorage with', this.adapters.length, 'adapters');
  }

  log(...args) {
    if (this.options.debug) {
      console.log('[HybridStorage]', ...args);
    }
  }

  addAdapter(adapter, priority) {
    if (priority !== undefined) {
      this.adapters.splice(priority, 0, adapter);
    } else {
      this.adapters.push(adapter);
    }
    this.log('Added adapter at priority', priority || this.adapters.length - 1);
  }

  removeAdapter(adapter) {
    const index = this.adapters.indexOf(adapter);
    if (index !== -1) {
      this.adapters.splice(index, 1);
      this.log('Removed adapter at index', index);
    }
  }

  async executeOnAll(operation, { returnFirstSuccess = false } = {}) {
    const results = [];
    const errors = [];

    for (const [index, adapter] of this.adapters.entries()) {
      try {
        this.log(`Executing operation on adapter ${index}`);
        const result = await operation(adapter);
        results.push(result);
        
        if (returnFirstSuccess && results.length > 0) {
          this.log('Returning first successful result');
          return [result];
        }
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        this.log(`Error in adapter ${index}:`, errorMsg);
        errors.push(error);
        
        if (!this.options.continueOnError) {
          throw new Error(`Operation failed on adapter ${index}: ${errorMsg}`);
        }
      }
    }

    if (results.length === 0 && errors.length > 0) {
      const error = new Error('All storage adapters failed to execute the operation');
      error.errors = errors;
      throw error;
    }

    return results;
  }

  async put(data) {
    this.log('Putting object with CID:', data.cid);
    const results = await this.executeOnAll(adapter => adapter.put(data));
    return results[0];
  }

  async get(cid) {
    this.log('Getting object with CID:', cid);
    const results = await this.executeOnAll(
      async adapter => {
        const result = await adapter.get(cid);
        if (result) {
          this.propagateToOtherAdapters(cid, result).catch(error => {
            this.log('Error propagating to other adapters:', error);
          });
        }
        return result;
      },
      { returnFirstSuccess: true }
    );
    
    return results[0];
  }

  async propagateToOtherAdapters(cid, data) {
    this.log(`Propagating object ${cid} to other adapters`);
    
    for (let i = 1; i < this.adapters.length; i++) {
      try {
        const adapter = this.adapters[i];
        const exists = await adapter.get(cid);
        if (!exists) {
          await adapter.put(data);
          this.log(`Propagated to adapter ${i}`);
        }
      } catch (error) {
        this.log(`Error propagating to adapter ${i}:`, error);
        if (!this.options.continueOnError) throw error;
      }
    }
  }

  async query(options = {}) {
    this.log('Querying objects with options:', options);
    const results = await this.executeOnAll(adapter => adapter.query(options));
    
    // Merge and deduplicate results by CID
    const merged = new Map();
    
    for (const result of results.flat()) {
      if (!merged.has(result.cid)) {
        merged.set(result.cid, result);
      }
    }
    
    const uniqueResults = Array.from(merged.values());
    this.log(`Query returned ${uniqueResults.length} unique results`);
    
    return uniqueResults;
  }

  async delete(cid) {
    this.log('Deleting object with CID:', cid);
    const results = await this.executeOnAll(adapter => adapter.delete(cid));
    return results.some(Boolean);
  }

  async clear() {
    this.log('Clearing all adapters');
    await this.executeOnAll(adapter => adapter.clear());
  }

  async getSyncStatus(key) {
    this.log('Getting sync status for key:', key);
    const results = await this.executeOnAll(
      adapter => adapter.getSyncStatus(key),
      { returnFirstSuccess: true }
    );
    return results[0];
  }

  async setSyncStatus(key, value) {
    this.log('Setting sync status for key:', key, 'value:', value);
    await this.executeOnAll(adapter => adapter.setSyncStatus(key, value));
  }
}

// Create a new HybridStorage instance
function createHybridStorage(adapters = [], options = {}) {
  return new HybridStorage(adapters, options);
}

// Export for CommonJS
module.exports = {
  HybridStorage,
  MemoryStorageAdapter,
  createHybridStorage,
  default: HybridStorage
};
