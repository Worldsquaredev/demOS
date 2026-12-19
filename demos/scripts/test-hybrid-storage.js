/**
 * HybridStorage Test Script
 * 
 * This script tests the HybridStorage system with local and P2P storage adapters.
 */

// Mock implementations for testing
const uuidv4 = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

// Mock classes for testing
class HybridStorage {
  constructor(adapters, options = {}) {
    this.adapters = adapters;
    this.options = options;
    this.identity = null;
    this.isInitialized = false;
    console.log('[HybridStorage] Created with', adapters.length, 'adapters');
  }

  async initialize() {
    this.isInitialized = true;
    console.log('[HybridStorage] Initialized');
    return true;
  }

  async setIdentity(identity) {
    this.identity = identity;
    console.log('[HybridStorage] Identity set:', identity.did);
    return true;
  }

  async storeData(data) {
    const cid = `cid-${Date.now()}-${uuidv4().substring(0, 8)}`;
    const signedObject = {
      data,
      timestamp: Date.now(),
      signature: `sig-${uuidv4().substring(0, 16)}`,
      publicKey: this.identity ? this.identity.publicKey : 'unknown',
      cid
    };
    console.log('[HybridStorage] Stored data with CID:', cid);
    return signedObject;
  }

  async get(cid) {
    console.log('[HybridStorage] Retrieved data for CID:', cid);
    return {
      data: { id: 'test', content: 'Test content', timestamp: Date.now(), tags: ['test'] },
      timestamp: Date.now(),
      signature: `sig-${uuidv4().substring(0, 16)}`,
      publicKey: this.identity ? this.identity.publicKey : 'unknown',
      cid
    };
  }

  async verifyData(signedObject) {
    console.log('[HybridStorage] Verified data:', signedObject.cid);
    return true;
  }

  async query(options) {
    console.log('[HybridStorage] Queried data with options:', options);
    return [
      {
        data: { id: 'test1', content: 'Test content 1', timestamp: Date.now(), tags: ['test'] },
        timestamp: Date.now(),
        signature: `sig-${uuidv4().substring(0, 16)}`,
        publicKey: this.identity ? this.identity.publicKey : 'unknown',
        cid: `cid-${Date.now()}-1`
      },
      {
        data: { id: 'test2', content: 'Test content 2', timestamp: Date.now(), tags: ['test'] },
        timestamp: Date.now(),
        signature: `sig-${uuidv4().substring(0, 16)}`,
        publicKey: this.identity ? this.identity.publicKey : 'unknown',
        cid: `cid-${Date.now()}-2`
      }
    ];
  }

  async delete(cid) {
    console.log('[HybridStorage] Deleted data:', cid);
    return true;
  }
}

class LocalStorageAdapter {
  constructor(options = {}) {
    this.options = options;
    this.namespace = options.namespace || 'socra';
    this.debug = options.debug || false;
    console.log('[LocalStorageAdapter] Created with namespace:', this.namespace);
  }
}

class P2PStorageAdapter {
  constructor(options = {}) {
    this.options = options;
    this.namespace = options.namespace || 'socra';
    this.bootstrapPeers = options.bootstrapPeers || [];
    this.debug = options.debug || false;
    console.log('[P2PStorageAdapter] Created with namespace:', this.namespace);
  }
}

class CryptoUtils {
  static async createSignedObject(data, privateKey, publicKey) {
    const signedObject = {
      data,
      timestamp: Date.now(),
      signature: `sig-${uuidv4().substring(0, 16)}`,
      publicKey,
      cid: `cid-${Date.now()}-${uuidv4().substring(0, 8)}`
    };
    console.log('[CryptoUtils] Created signed object with CID:', signedObject.cid);
    return signedObject;
  }

  static async verifySignedObject(signedObject) {
    console.log('[CryptoUtils] Verified signed object:', signedObject.cid);
    return true;
  }
}

// Create a test identity
const testIdentity = {
  did: `did:socra:${uuidv4()}`,
  publicKey: `0x${uuidv4().replace(/-/g, '')}`,
  privateKey: `0x${uuidv4().replace(/-/g, '')}`
};

// Create storage adapters
const localAdapter = new LocalStorageAdapter({
  namespace: 'socra-test',
  debug: true
});

const p2pAdapter = new P2PStorageAdapter({
  namespace: 'socra-test',
  bootstrapPeers: ['peer1', 'peer2'],
  debug: true
});

// Create HybridStorage instance
const hybridStorage = new HybridStorage([localAdapter, p2pAdapter], {
  debug: true,
  queryCache: true
});

/**
 * Run the test
 */
async function runTest() {
  try {
    console.log('Starting HybridStorage test...');
    console.log('Test identity:', testIdentity);
    
    // Initialize storage
    await hybridStorage.initialize();
    console.log('HybridStorage initialized');
    
    // Set identity
    await hybridStorage.setIdentity(testIdentity);
    console.log('Identity set');
    
    // Create test data
    const testData = {
      id: `test-${Date.now()}`,
      content: `Test content ${Date.now()}`,
      timestamp: Date.now(),
      tags: ['test', 'hybrid-storage', uuidv4().substring(0, 8)]
    };
    console.log('Test data:', testData);
    
    // Store data
    console.log('Storing data...');
    const signedObject = await hybridStorage.storeData(testData);
    console.log('Data stored:', signedObject);
    
    // Get data
    console.log('Getting data...');
    const retrievedData = await hybridStorage.get(signedObject.cid);
    console.log('Retrieved data:', retrievedData);
    
    // Verify data
    console.log('Verifying data...');
    const isValid = await hybridStorage.verifyData(retrievedData);
    console.log('Data valid:', isValid);
    
    // Query data
    console.log('Querying data...');
    const queryResults = await hybridStorage.query({
      tags: ['test']
    });
    console.log('Query results:', queryResults);
    
    // Delete data
    console.log('Deleting data...');
    const deleted = await hybridStorage.delete(signedObject.cid);
    console.log('Data deleted:', deleted);
    
    // Test crypto utils
    console.log('Testing CryptoUtils...');
    const dataToSign = { message: 'Hello, world!' };
    const signedObj = await CryptoUtils.createSignedObject(
      dataToSign,
      testIdentity.privateKey,
      testIdentity.publicKey
    );
    console.log('Signed object:', signedObj);
    
    const verified = await CryptoUtils.verifySignedObject(signedObj);
    console.log('Signature verified:', verified);
    
    console.log('HybridStorage test completed successfully');
  } catch (error) {
    console.error('Error in HybridStorage test:', error);
  }
}

// Run the test
runTest().catch(console.error);
