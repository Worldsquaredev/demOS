/**
 * Test for IndexedDBAdapter with proper environment setup
 * Run with: npx ts-node --transpile-only test-indexeddb-adapter.ts
 */

console.log('=== Starting IndexedDB Adapter Test ===');

// Set up JSDOM for browser-like environment
console.log('1. Setting up JSDOM...');
try {
  console.log('1.1. Loading jsdom...');
  const { JSDOM } = require('jsdom');
  console.log('1.2. Loading util...');
  const { TextEncoder, TextDecoder } = require('util');

  console.log('1.3. Creating JSDOM instance...');
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
    url: 'http://localhost'
  });

  console.log('1.4. Setting global variables...');
  global.window = dom.window;
  global.document = dom.window.document;
  global.navigator = dom.window.navigator;
  global.TextEncoder = TextEncoder;
  global.TextDecoder = TextDecoder;
  console.log('1.5. JSDOM setup complete');
} catch (error) {
  console.error('Error setting up JSDOM:', error);
  process.exit(1);
}

// Mock IndexedDB
console.log('2. Setting up IndexedDB mock...');
try {
  console.log('2.1. Loading shelving-mock-indexeddb...');
  const mockIndexedDB = require('shelving-mock-indexeddb');
  
  console.log('2.2. Creating IDBFactory instance...');
  const { IDBFactory } = mockIndexedDB;
  global.indexedDB = new IDBFactory();
  
  console.log('2.3. Setting IDBKeyRange...');
  global.IDBKeyRange = mockIndexedDB.IDBKeyRange;
  
  console.log('2.4. IndexedDB mock setup complete');
} catch (error) {
  console.error('Error setting up IndexedDB mock:', error);
  process.exit(1);
}

// Import the adapter after setting up the environment
console.log('3. Importing IndexedDBAdapter...');
try {
  console.log('3.1. Requiring IndexedDBAdapter...');
  const { IndexedDBAdapter } = require('./lib/hybrid/storage/indexedDBAdapter');
  console.log('3.2. IndexedDBAdapter imported successfully');
  
  // Export for use in the test function
  module.exports = { IndexedDBAdapter };
} catch (error) {
  console.error('Error importing IndexedDBAdapter:', error);
  process.exit(1);
}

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

async function runTest() {
  console.log('4. Starting test...');
  
  try {
    console.log('4.1. Creating IndexedDBAdapter instance...');
    const { IndexedDBAdapter } = require('./lib/hybrid/storage/indexedDBAdapter');
    const adapter = new IndexedDBAdapter();
    console.log('4.2. IndexedDBAdapter instance created');
    
    // Test put
    console.log('Testing put...');
    const cid = await adapter.put({
      ...testData,
      cid: `test-cid-${Date.now()}`
    });
    console.log(`Stored with CID: ${cid}`);
    
    // Test get
    console.log('Testing get...');
    const retrieved = await adapter.get(cid);
    console.log('Retrieved:', JSON.stringify(retrieved, null, 2));
    
    if (!retrieved) {
      throw new Error('Failed to retrieve stored data');
    }
    
    // Test query
    console.log('Testing query...');
    const results = await adapter.query('test', { authorId: 'user-123' });
    console.log(`Query results (${results.length} items):`);
    results.forEach((result, i) => {
      console.log(`  ${i + 1}. ${result.data.title} (${result.cid})`);
    });
    
    // Test status
    console.log('Testing status...');
    const status = await adapter.getStatus();
    console.log('Status:', status);
    
    console.log('\n=== All tests passed! ===');
  } catch (error) {
    console.error('\n=== Test failed ===');
    console.error(error);
    process.exit(1);
  }
}

// Run the test
console.log('=== Starting test execution ===');
runTest()
  .then(() => {
    console.log('=== Test completed successfully ===');
    process.exit(0);
  })
  .catch(error => {
    console.error('=== Test failed with error ===');
    console.error(error);
    process.exit(1);
  });
