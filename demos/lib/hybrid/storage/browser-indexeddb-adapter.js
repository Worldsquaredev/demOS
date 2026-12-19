// IndexedDB adapter for browser environments
class IndexedDBAdapter {
  constructor(options = {}) {
    if (typeof window === 'undefined' || !window.indexedDB) {
      throw new Error('IndexedDB is not available in this environment');
    }

    this.dbName = options.dbName || 'hybrid-storage-db';
    this.storeName = options.storeName || 'objects';
    this.statusStoreName = options.statusStoreName || 'sync-status';
    this.dbVersion = options.version || 1;
    this.namespace = options.namespace || 'default';
    this.debug = options.debug || false;
    
    this.db = null;
    this.initialized = false;
    this.initPromise = this.initializeDB();
    
    this.log('Initialized IndexedDBAdapter');
  }

  // Log a debug message if debug mode is enabled
  log(...args) {
    if (this.debug) {
      console.log(`[IndexedDB:${this.namespace}]`, ...args);
    }
  }

  // Initialize the database
  initializeDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.dbVersion);
      
      request.onerror = (event) => {
        this.log('Error opening database:', event.target.error);
        reject(new Error(`Failed to open database: ${event.target.error}`));
      };
      
      request.onsuccess = (event) => {
        this.db = event.target.result;
        this.initialized = true;
        this.log('Database opened successfully');
        resolve(this);
      };
      
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        this.log(`Upgrading database to version ${event.newVersion}`);
        
        // Create object store if it doesn't exist
        if (!db.objectStoreNames.contains(this.storeName)) {
          const store = db.createObjectStore(this.storeName, { keyPath: 'cid' });
          // Create indexes for querying
          store.createIndex('type', 'type', { unique: false });
          store.createIndex('authorId', 'authorId', { unique: false });
          store.createIndex('timestamp', 'timestamp', { unique: false });
          this.log(`Created object store: ${this.storeName}`);
        }
        
        // Create status store if it doesn't exist
        if (!db.objectStoreNames.contains(this.statusStoreName)) {
          db.createObjectStore(this.statusStoreName, { keyPath: 'key' });
          this.log(`Created status store: ${this.statusStoreName}`);
        }
      };
    });
  }

  // Helper to get a transaction for read/write operations
  async getTransaction(storeNames, mode = 'readonly') {
    if (!this.initialized) {
      await this.initPromise;
    }
    
    const storeNameArray = Array.isArray(storeNames) ? storeNames : [storeNames];
    const transaction = this.db.transaction(storeNameArray, mode);
    
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = (event) => {
        this.log('Transaction error:', event.target.error);
        reject(event.target.error);
      };
      
      resolve(transaction);
    });
  }

  // Get an object store
  getStore(transaction, storeName) {
    return transaction.objectStore(storeName);
  }

  // Store an object in IndexedDB
  async put(data) {
    const cid = data.cid || `idb-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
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
      const transaction = await this.getTransaction(this.storeName, 'readwrite');
      const store = this.getStore(transaction, this.storeName);
      
      return new Promise((resolve, reject) => {
        const request = store.put(entity);
        
        request.onsuccess = () => {
          this.log(`Stored object with CID: ${cid}`);
          resolve(cid);
        };
        
        request.onerror = (event) => {
          this.log('Error storing object:', event.target.error);
          reject(event.target.error);
        };
      });
    } catch (error) {
      this.log('Error in put operation:', error);
      throw error;
    }
  }

  // Retrieve an object by CID
  async get(cid) {
    this.log(`Getting object with CID: ${cid}`);
    
    try {
      const transaction = await this.getTransaction(this.storeName, 'readonly');
      const store = this.getStore(transaction, this.storeName);
      
      return new Promise((resolve) => {
        const request = store.get(cid);
        
        request.onsuccess = () => {
          if (!request.result) {
            this.log(`Object with CID ${cid} not found`);
            resolve(null);
            return;
          }
          
          const entity = request.result;
          const result = {
            cid: entity.cid,
            data: entity.data,
            timestamp: entity.timestamp,
            signature: entity.signature,
            publicKey: entity.publicKey
          };
          
          resolve(result);
        };
        
        request.onerror = (event) => {
          this.log('Error getting object:', event.target.error);
          resolve(null);
        };
      });
    } catch (error) {
      this.log('Error in get operation:', error);
      return null;
    }
  }

  // Query objects by type and/or authorId
  async query({ type, authorId } = {}) {
    this.log(`Querying objects with type: ${type}, authorId: ${authorId}`);
    
    try {
      const transaction = await this.getTransaction(this.storeName, 'readonly');
      const store = this.getStore(transaction, this.storeName);
      
      return new Promise((resolve) => {
        let index;
        let keyRange;
        
        if (type && authorId) {
          // If both type and authorId are provided, we need to filter in memory
          index = store.index('type');
          keyRange = IDBKeyRange.only(type);
        } else if (type) {
          index = store.index('type');
          keyRange = IDBKeyRange.only(type);
        } else if (authorId) {
          index = store.index('authorId');
          keyRange = IDBKeyRange.only(authorId);
        } else {
          // No filters, get all
          index = store;
          keyRange = null;
        }
        
        const request = keyRange ? index.openCursor(keyRange) : index.openCursor();
        const results = [];
        
        request.onsuccess = (event) => {
          const cursor = event.target.result;
          
          if (cursor) {
            const entity = cursor.value;
            
            // If we're filtering by both type and authorId, we need to check both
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
            
            cursor.continue();
          } else {
            this.log(`Found ${results.length} matching objects`);
            resolve(results);
          }
        };
        
        request.onerror = (event) => {
          this.log('Error querying objects:', event.target.error);
          resolve([]);
        };
      });
    } catch (error) {
      this.log('Error in query operation:', error);
      return [];
    }
  }

  // Delete an object by CID
  async delete(cid) {
    this.log(`Deleting object with CID: ${cid}`);
    
    try {
      const transaction = await this.getTransaction(this.storeName, 'readwrite');
      const store = this.getStore(transaction, this.storeName);
      
      return new Promise((resolve) => {
        const request = store.delete(cid);
        
        request.onsuccess = () => {
          this.log(`Deleted object with CID: ${cid}`);
          resolve(true);
        };
        
        request.onerror = (event) => {
          this.log('Error deleting object:', event.target.error);
          resolve(false);
        };
      });
    } catch (error) {
      this.log('Error in delete operation:', error);
      return false;
    }
  }

  // Clear all data in the object store
  async clear() {
    this.log('Clearing all data');
    
    try {
      const transaction = await this.getTransaction(this.storeName, 'readwrite');
      const store = this.getStore(transaction, this.storeName);
      
      return new Promise((resolve) => {
        const request = store.clear();
        
        request.onsuccess = () => {
          this.log('Cleared all data');
          resolve(true);
        };
        
        request.onerror = (event) => {
          this.log('Error clearing data:', event.target.error);
          resolve(false);
        };
      });
    } catch (error) {
      this.log('Error in clear operation:', error);
      return false;
    }
  }

  // Get sync status for a key
  async getSyncStatus(key) {
    this.log(`Getting sync status for key: ${key}`);
    
    try {
      const transaction = await this.getTransaction(this.statusStoreName, 'readonly');
      const store = this.getStore(transaction, this.statusStoreName);
      
      return new Promise((resolve) => {
        const request = store.get(key);
        
        request.onsuccess = () => {
          const result = request.result;
          resolve(result ? result.value : null);
        };
        
        request.onerror = (event) => {
          this.log('Error getting sync status:', event.target.error);
          resolve(null);
        };
      });
    } catch (error) {
      this.log('Error in getSyncStatus operation:', error);
      return null;
    }
  }

  // Set sync status for a key
  async setSyncStatus(key, value) {
    this.log(`Setting sync status for key: ${key}`);
    
    try {
      const transaction = await this.getTransaction(this.statusStoreName, 'readwrite');
      const store = this.getStore(transaction, this.statusStoreName);
      
      return new Promise((resolve) => {
        const request = store.put({ key, value });
        
        request.onsuccess = () => {
          this.log(`Set sync status for key: ${key}`);
          resolve(true);
        };
        
        request.onerror = (event) => {
          this.log('Error setting sync status:', event.target.error);
          resolve(false);
        };
      });
    } catch (error) {
      this.log('Error in setSyncStatus operation:', error);
      return false;
    }
  }
}

// Create a new instance of IndexedDBAdapter
function createIndexedDBAdapter(options = {}) {
  return new IndexedDBAdapter(options);
}

// Export for CommonJS and browser
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    IndexedDBAdapter,
    createIndexedDBAdapter
  };
} else if (typeof window !== 'undefined') {
  // Make available globally in browser
  window.HybridStorage = window.HybridStorage || {};
  window.HybridStorage.IndexedDBAdapter = IndexedDBAdapter;
  window.HybridStorage.createIndexedDBAdapter = createIndexedDBAdapter;
}
