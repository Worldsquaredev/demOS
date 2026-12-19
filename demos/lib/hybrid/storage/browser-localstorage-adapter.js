// LocalStorage adapter for browser environments
class LocalStorageAdapter {
  constructor(options = {}) {
    if (typeof window === 'undefined' || !window.localStorage) {
      throw new Error('LocalStorage is not available in this environment');
    }

    this.storage = window.localStorage;
    this.namespace = options.namespace || 'hybrid-storage';
    this.debug = options.debug || false;
    this.keyPrefix = `${this.namespace}:`;
    this.statusPrefix = `${this.namespace}:status:`;
    
    this.log('Initialized LocalStorageAdapter');
  }

  // Log a debug message if debug mode is enabled
  log(...args) {
    if (this.debug) {
      console.log(`[LocalStorage:${this.namespace}]`, ...args);
    }
  }

  // Generate a storage key
  getStorageKey(cid) {
    return `${this.keyPrefix}${cid}`;
  }

  // Generate a status key
  getStatusKey(key) {
    return `${this.statusPrefix}${key}`;
  }

  // Store an object in localStorage
  async put(data) {
    const cid = data.cid || `local-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    this.log(`Storing object with CID: ${cid}`);
    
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

    try {
      this.storage.setItem(this.getStorageKey(cid), JSON.stringify(entity));
      this.log(`Stored object with CID: ${cid}`);
      return cid;
    } catch (error) {
      if (error.name === 'QuotaExceededError') {
        this.log('LocalStorage quota exceeded');
        throw new Error('LocalStorage quota exceeded');
      }
      throw error;
    }
  }

  // Retrieve an object by CID
  async get(cid) {
    this.log(`Getting object with CID: ${cid}`);
    const key = this.getStorageKey(cid);
    const item = this.storage.getItem(key);
    
    if (!item) {
      this.log(`Object with CID ${cid} not found`);
      return null;
    }

    try {
      const entity = JSON.parse(item);
      return {
        cid: entity.cid,
        data: entity.data,
        timestamp: entity.timestamp,
        signature: entity.signature,
        publicKey: entity.publicKey
      };
    } catch (error) {
      this.log(`Error parsing stored data for CID ${cid}:`, error);
      return null;
    }
  }

  // Query objects by type and/or authorId
  async query({ type, authorId } = {}) {
    this.log(`Querying objects with type: ${type}, authorId: ${authorId}`);
    
    const results = [];
    const prefix = this.keyPrefix;
    const prefixLength = prefix.length;
    
    for (let i = 0; i < this.storage.length; i++) {
      const key = this.storage.key(i);
      
      // Skip keys that don't match our prefix
      if (!key.startsWith(prefix) || key.startsWith(this.statusPrefix)) {
        continue;
      }
      
      try {
        const entity = JSON.parse(this.storage.getItem(key));
        
        // Check if entity matches query
        if ((!type || entity.type === type) && 
            (!authorId || entity.authorId === authorId)) {
          results.push({
            cid: entity.cid,
            data: entity.data,
            timestamp: entity.timestamp,
            signature: entity.signature,
            publicKey: entity.publicKey
          });
        }
      } catch (error) {
        this.log(`Error parsing stored data for key ${key}:`, error);
      }
    }
    
    this.log(`Found ${results.length} matching objects`);
    return results;
  }

  // Delete an object by CID
  async delete(cid) {
    this.log(`Deleting object with CID: ${cid}`);
    try {
      this.storage.removeItem(this.getStorageKey(cid));
      return true;
    } catch (error) {
      this.log(`Error deleting object with CID ${cid}:`, error);
      return false;
    }
  }

  // Clear all data in this namespace
  async clear() {
    this.log('Clearing all data');
    const prefix = this.keyPrefix;
    const keysToRemove = [];
    
    // First collect all keys to avoid modifying storage during iteration
    for (let i = 0; i < this.storage.length; i++) {
      const key = this.storage.key(i);
      if (key.startsWith(prefix) || key.startsWith(this.statusPrefix)) {
        keysToRemove.push(key);
      }
    }
    
    // Then remove them
    for (const key of keysToRemove) {
      this.storage.removeItem(key);
    }
    
    this.log(`Cleared ${keysToRemove.length} items`);
  }

  // Get sync status for a key
  async getSyncStatus(key) {
    this.log(`Getting sync status for key: ${key}`);
    try {
      const status = this.storage.getItem(this.getStatusKey(key));
      return status ? JSON.parse(status) : null;
    } catch (error) {
      this.log(`Error getting sync status for key ${key}:`, error);
      return null;
    }
  }

  // Set sync status for a key
  async setSyncStatus(key, value) {
    this.log(`Setting sync status for key: ${key}`, value);
    try {
      this.storage.setItem(this.getStatusKey(key), JSON.stringify(value));
      return true;
    } catch (error) {
      this.log(`Error setting sync status for key ${key}:`, error);
      return false;
    }
  }
}

// Create a new instance of LocalStorageAdapter
function createLocalStorageAdapter(options = {}) {
  return new LocalStorageAdapter(options);
}

// Export for CommonJS
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    LocalStorageAdapter,
    createLocalStorageAdapter
  };
} else if (typeof window !== 'undefined') {
  // Make available globally in browser
  window.HybridStorage = window.HybridStorage || {};
  window.HybridStorage.LocalStorageAdapter = LocalStorageAdapter;
  window.HybridStorage.createLocalStorageAdapter = createLocalStorageAdapter;
}
