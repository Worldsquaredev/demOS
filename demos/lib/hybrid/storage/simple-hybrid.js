// Simple HybridStorage implementation
class HybridStorage {
  constructor(adapters = [], options = {}) {
    this.adapters = adapters;
    this.debug = options.debug || false;
    this.continueOnError = options.continueOnError !== false; // Default true
    this.log('Initialized HybridStorage with', adapters.length, 'adapters');
  }

  // Log a debug message if debug mode is enabled
  log(...args) {
    if (this.debug) {
      console.log('[HybridStorage]', ...args);
    }
  }

  // Store data in all adapters
  async put(data) {
    this.log(`Putting data with CID: ${data.cid}`);
    
    let lastError = null;
    let successCount = 0;
    
    for (const [index, adapter] of this.adapters.entries()) {
      try {
        const cid = await adapter.put(data);
        this.log(`Successfully stored in adapter ${index}: ${cid}`);
        successCount++;
      } catch (error) {
        lastError = error;
        this.log(`Error storing in adapter ${index}:`, error.message);
        
        if (!this.continueOnError) {
          throw error;
        }
      }
    }
    
    if (successCount === 0 && lastError) {
      throw new Error(`All adapters failed: ${lastError.message}`);
    }
    
    return data.cid;
  }

  // Get data from adapters, trying each one until found
  async get(cid) {
    this.log(`Getting data for CID: ${cid}`);
    
    let lastError = null;
    
    for (const [index, adapter] of this.adapters.entries()) {
      try {
        const data = await adapter.get(cid);
        if (data) {
          this.log(`Found data in adapter ${index}`);
          return data;
        }
      } catch (error) {
        lastError = error;
        this.log(`Error getting from adapter ${index}:`, error.message);
        
        if (!this.continueOnError) {
          throw error;
        }
      }
    }
    
    this.log(`Data not found in any adapter for CID: ${cid}`);
    return null;
  }

  // Query all adapters and merge results
  async query(options = {}) {
    this.log('Querying with options:', options);
    const results = new Map();
    
    for (const [index, adapter] of this.adapters.entries()) {
      try {
        const items = await adapter.query(options);
        this.log(`Found ${items.length} items in adapter ${index}`);
        
        // Add to results, de-duplicating by CID
        for (const item of items) {
          if (!results.has(item.cid)) {
            results.set(item.cid, item);
          }
        }
      } catch (error) {
        this.log(`Error querying adapter ${index}:`, error.message);
        
        if (!this.continueOnError) {
          throw error;
        }
      }
    }
    
    return Array.from(results.values());
  }

  // Delete data from all adapters
  async delete(cid) {
    this.log(`Deleting data for CID: ${cid}`);
    
    let success = false;
    
    for (const [index, adapter] of this.adapters.entries()) {
      try {
        const result = await adapter.delete(cid);
        if (result) {
          this.log(`Successfully deleted from adapter ${index}`);
          success = true;
        }
      } catch (error) {
        this.log(`Error deleting from adapter ${index}:`, error.message);
        
        if (!this.continueOnError) {
          throw error;
        }
      }
    }
    
    return success;
  }

  // Clear all adapters
  async clear() {
    this.log('Clearing all data');
    
    for (const [index, adapter] of this.adapters.entries()) {
      try {
        await adapter.clear();
        this.log(`Cleared adapter ${index}`);
      } catch (error) {
        this.log(`Error clearing adapter ${index}:`, error.message);
        
        if (!this.continueOnError) {
          throw error;
        }
      }
    }
  }

  // Get sync status from first adapter that supports it
  async getSyncStatus(key) {
    this.log(`Getting sync status for key: ${key}`);
    
    for (const [index, adapter] of this.adapters.entries()) {
      if (typeof adapter.getSyncStatus === 'function') {
        try {
          const status = await adapter.getSyncStatus(key);
          if (status !== undefined) {
            this.log(`Got sync status from adapter ${index}`);
            return status;
          }
        } catch (error) {
          this.log(`Error getting sync status from adapter ${index}:`, error.message);
          
          if (!this.continueOnError) {
            throw error;
          }
        }
      }
    }
    
    return null;
  }

  // Set sync status in all adapters that support it
  async setSyncStatus(key, value) {
    this.log(`Setting sync status for key: ${key}`, value);
    
    let success = false;
    
    for (const [index, adapter] of this.adapters.entries()) {
      if (typeof adapter.setSyncStatus === 'function') {
        try {
          await adapter.setSyncStatus(key, value);
          this.log(`Set sync status in adapter ${index}`);
          success = true;
        } catch (error) {
          this.log(`Error setting sync status in adapter ${index}:`, error.message);
          
          if (!this.continueOnError) {
            throw error;
          }
        }
      }
    }
    
    return success;
  }
}

// Create a new instance of HybridStorage
function createHybridStorage(adapters = [], options = {}) {
  return new HybridStorage(adapters, options);
}

// Export for CommonJS
module.exports = {
  HybridStorage,
  createHybridStorage
};
