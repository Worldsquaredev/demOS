// Remote Server Adapter for Hybrid Storage
class RemoteServerAdapter {
  constructor(options = {}) {
    if (!options.baseUrl) {
      throw new Error('baseUrl is required for RemoteServerAdapter');
    }

    this.baseUrl = options.baseUrl.replace(/\/+$/, ''); // Remove trailing slashes
    this.namespace = options.namespace || 'default';
    this.debug = options.debug || false;
    this.authToken = options.authToken || null;
    this.timeout = options.timeout || 10000; // 10 seconds default timeout
    this.offlineStorage = options.offlineStorage || null;
    this.syncQueue = [];
    this.isOnline = true;
    this.syncInProgress = false;
    
    // Setup online/offline detection
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.handleOnline());
      window.addEventListener('offline', () => this.handleOffline());
      this.isOnline = navigator.onLine;
    }
    
    // Initialize offline storage if provided
    if (this.offlineStorage) {
      this.initializeOfflineStorage();
    }
    
    this.log('Initialized RemoteServerAdapter');
  }

  // Log a debug message if debug mode is enabled
  log(...args) {
    if (this.debug) {
      console.log(`[RemoteServer:${this.namespace}]`, ...args);
    }
  }

  // Handle online event
  handleOnline() {
    this.isOnline = true;
    this.log('Network status: online');
    this.processSyncQueue();
  }

  // Handle offline event
  handleOffline() {
    this.isOnline = false;
    this.log('Network status: offline');
  }

  // Initialize offline storage
  async initializeOfflineStorage() {
    try {
      if (typeof this.offlineStorage.initialize === 'function') {
        await this.offlineStorage.initialize();
        this.log('Offline storage initialized');
      }
    } catch (error) {
      this.log('Error initializing offline storage:', error);
    }
  }

  // Make an HTTP request with proper headers and error handling
  async request(endpoint, options = {}) {
    const url = `${this.baseUrl}${endpoint}`;
    const headers = {
      'Content-Type': 'application/json',
      'X-Namespace': this.namespace,
      ...(this.authToken && { 'Authorization': `Bearer ${this.authToken}` }),
      ...(options.headers || {})
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const error = new Error(`HTTP error! status: ${response.status}`);
        error.status = response.status;
        error.response = response;
        throw error;
      }

      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        return await response.json();
      }
      return await response.text();
    } catch (error) {
      clearTimeout(timeoutId);
      this.log(`Request failed (${url}):`, error.message);
      
      // If offline and we have offline storage, queue the operation
      if ((!this.isOnline || error.name === 'AbortError') && this.offlineStorage) {
        this.log('Queueing operation for later sync');
        return this.queueOperation(endpoint, options);
      }
      
      throw error;
    }
  }

  // Queue an operation for later sync
  async queueOperation(endpoint, options) {
    const operation = { endpoint, options, timestamp: Date.now() };
    this.syncQueue.push(operation);
    
    // Save to offline storage if available
    if (this.offlineStorage) {
      try {
        await this.offlineStorage.setItem(`queue:${operation.timestamp}`, operation);
        this.log('Operation queued for sync');
      } catch (error) {
        this.log('Error saving operation to offline storage:', error);
      }
    }
    
    // Return a placeholder response that indicates the operation is queued
    return { status: 'queued', timestamp: operation.timestamp };
  }

  // Process the sync queue
  async processSyncQueue() {
    if (this.syncInProgress || !this.isOnline || this.syncQueue.length === 0) {
      return;
    }
    
    this.syncInProgress = true;
    this.log(`Processing sync queue (${this.syncQueue.length} items)`);
    
    try {
      // Process each operation in the queue
      while (this.syncQueue.length > 0) {
        const operation = this.syncQueue[0];
        
        try {
          // Try to process the operation
          const result = await this.request(operation.endpoint, operation.options);
          this.log('Operation synced successfully:', operation.endpoint);
          
          // Remove from queue and offline storage if successful
          this.syncQueue.shift();
          if (this.offlineStorage) {
            await this.offlineStorage.removeItem(`queue:${operation.timestamp}`);
          }
          
          // Notify any listeners
          this.emit('sync', { 
            operation: operation.endpoint, 
            status: 'success',
            result 
          });
          
        } catch (error) {
          // If we get a network error, stop processing and wait for next online event
          if (!this.isOnline || error.name === 'AbortError') {
            this.log('Sync paused due to network issues');
            break;
          }
          
          // For other errors, log and continue with next operation
          this.log('Error syncing operation:', error);
          this.syncQueue.shift();
          
          // Notify error
          this.emit('error', { 
            operation: operation.endpoint, 
            error: error.message,
            retry: false // Don't retry on non-network errors
          });
        }
      }
      
    } finally {
      this.syncInProgress = false;
      
      // If there are still items in the queue, schedule the next sync
      if (this.syncQueue.length > 0) {
        setTimeout(() => this.processSyncQueue(), 30000); // Retry in 30 seconds
      }
    }
  }

  // Event emitter pattern for sync events
  on(event, listener) {
    if (!this._events) this._events = {};
    if (!this._events[event]) this._events[event] = [];
    this._events[event].push(listener);
    return () => this.off(event, listener);
  }
  
  off(event, listener) {
    if (!this._events || !this._events[event]) return;
    const index = this._events[event].indexOf(listener);
    if (index > -1) this._events[event].splice(index, 1);
  }
  
  emit(event, ...args) {
    if (!this._events || !this._events[event]) return;
    for (const listener of this._events[event]) {
      try {
        listener(...args);
      } catch (error) {
        this.log('Error in event listener:', error);
      }
    }
  }

  // Store an object on the remote server
  async put(data) {
    const cid = data.cid || `remote-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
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
    
    const response = await this.request(`/objects/${encodeURIComponent(cid)}`, {
      method: 'PUT',
      body: JSON.stringify(entity)
    });
    
    this.log(`Stored object with CID: ${cid}`);
    return cid;
  }

  // Retrieve an object by CID
  async get(cid) {
    this.log(`Getting object with CID: ${cid}`);
    
    try {
      // Try to get from offline storage first if available
      if (this.offlineStorage) {
        try {
          const cached = await this.offlineStorage.getItem(`object:${cid}`);
          if (cached) {
            this.log(`Retrieved from offline storage: ${cid}`);
            return cached;
          }
        } catch (error) {
          this.log('Error reading from offline storage:', error);
        }
      }
      
      // If online, fetch from server
      if (this.isOnline) {
        const entity = await this.request(`/objects/${encodeURIComponent(cid)}`);
        
        // Cache in offline storage
        if (this.offlineStorage) {
          try {
            await this.offlineStorage.setItem(`object:${cid}`, entity);
          } catch (error) {
            this.log('Error caching in offline storage:', error);
          }
        }
        
        return entity;
      }
      
      // If offline and not in cache
      throw new Error('Offline and data not available in cache');
      
    } catch (error) {
      this.log(`Failed to get object ${cid}:`, error.message);
      throw error;
    }
  }

  // Query objects by type and/or authorId
  async query({ type, authorId } = {}) {
    this.log(`Querying objects with type: ${type}, authorId: ${authorId}`);
    
    const params = new URLSearchParams();
    if (type) params.append('type', type);
    if (authorId) params.append('authorId', authorId);
    
    try {
      // Try to get from offline storage first if available
      if (this.offlineStorage && typeof this.offlineStorage.query === 'function') {
        try {
          const cachedResults = await this.offlineStorage.query({ type, authorId });
          if (cachedResults && cachedResults.length > 0) {
            this.log(`Retrieved ${cachedResults.length} items from offline storage`);
            return cachedResults;
          }
        } catch (error) {
          this.log('Error querying offline storage:', error);
        }
      }
      
      // If online, fetch from server
      if (this.isOnline) {
        const results = await this.request(`/objects?${params.toString()}`);
        
        // Cache results in offline storage
        if (this.offlineStorage) {
          try {
            await Promise.all(
              results.map(item => 
                this.offlineStorage.setItem(`object:${item.cid}`, item)
              )
            );
          } catch (error) {
            this.log('Error caching query results:', error);
          }
        }
        
        return results;
      }
      
      // If offline and no cached results
      return [];
      
    } catch (error) {
      this.log('Query failed:', error.message);
      throw error;
    }
  }

  // Delete an object by CID
  async delete(cid) {
    this.log(`Deleting object with CID: ${cid}`);
    
    try {
      await this.request(`/objects/${encodeURIComponent(cid)}`, {
        method: 'DELETE'
      });
      
      // Remove from offline storage if present
      if (this.offlineStorage) {
        try {
          await this.offlineStorage.removeItem(`object:${cid}`);
        } catch (error) {
          this.log('Error removing from offline storage:', error);
        }
      }
      
      this.log(`Deleted object with CID: ${cid}`);
      return true;
      
    } catch (error) {
      this.log(`Failed to delete object ${cid}:`, error.message);
      throw error;
    }
  }

  // Clear all data in the namespace (use with caution!)
  async clear() {
    this.log('Clearing all data in namespace');
    
    try {
      await this.request('/objects', {
        method: 'DELETE'
      });
      
      // Clear offline storage if available
      if (this.offlineStorage && typeof this.offlineStorage.clear === 'function') {
        try {
          await this.offlineStorage.clear();
        } catch (error) {
          this.log('Error clearing offline storage:', error);
        }
      }
      
      this.log('Cleared all data in namespace');
      return true;
      
    } catch (error) {
      this.log('Failed to clear data:', error.message);
      throw error;
    }
  }

  // Get sync status for a key
  async getSyncStatus(key) {
    this.log(`Getting sync status for key: ${key}`);
    
    try {
      // Try to get from offline storage first if available
      if (this.offlineStorage) {
        try {
          const cachedStatus = await this.offlineStorage.getItem(`status:${key}`);
          if (cachedStatus !== null) {
            return cachedStatus;
          }
        } catch (error) {
          this.log('Error reading status from offline storage:', error);
        }
      }
      
      // If online, fetch from server
      if (this.isOnline) {
        const status = await this.request(`/status/${encodeURIComponent(key)}`);
        
        // Cache in offline storage
        if (this.offlineStorage) {
          try {
            await this.offlineStorage.setItem(`status:${key}`, status);
          } catch (error) {
            this.log('Error caching status in offline storage:', error);
          }
        }
        
        return status;
      }
      
      // If offline and not in cache
      return null;
      
    } catch (error) {
      this.log(`Failed to get sync status for key ${key}:`, error.message);
      return null;
    }
  }

  // Set sync status for a key
  async setSyncStatus(key, value) {
    this.log(`Setting sync status for key: ${key}`);
    
    try {
      // Update offline storage immediately for responsiveness
      if (this.offlineStorage) {
        try {
          await this.offlineStorage.setItem(`status:${key}`, value);
        } catch (error) {
          this.log('Error updating status in offline storage:', error);
        }
      }
      
      // If online, update server
      if (this.isOnline) {
        await this.request(`/status/${encodeURIComponent(key)}`, {
          method: 'PUT',
          body: JSON.stringify({ value })
        });
      } else {
        // If offline, queue the update
        await this.queueOperation(`/status/${encodeURIComponent(key)}`, {
          method: 'PUT',
          body: JSON.stringify({ value })
        });
      }
      
      this.log(`Set sync status for key: ${key}`);
      return true;
      
    } catch (error) {
      this.log(`Failed to set sync status for key ${key}:`, error.message);
      throw error;
    }
  }
  
  // Manually trigger a sync of queued operations
  async sync() {
    return this.processSyncQueue();
  }
  
  // Get the current sync queue length
  getQueueLength() {
    return this.syncQueue.length;
  }
  
  // Check if a sync is in progress
  isSyncing() {
    return this.syncInProgress;
  }
}

// Create a new instance of RemoteServerAdapter
function createRemoteServerAdapter(options = {}) {
  return new RemoteServerAdapter(options);
}

// Export for CommonJS and browser
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    RemoteServerAdapter,
    createRemoteServerAdapter
  };
} else if (typeof window !== 'undefined') {
  // Make available globally in browser
  window.HybridStorage = window.HybridStorage || {};
  window.HybridStorage.RemoteServerAdapter = RemoteServerAdapter;
  window.HybridStorage.createRemoteServerAdapter = createRemoteServerAdapter;
}
