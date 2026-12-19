/**
 * HybridStorage Test Script
 * 
 * This script tests the HybridStorage system with local and P2P storage adapters.
 */

import { v4 as uuidv4 } from 'uuid';
import HybridStorage from '../app/lib/hybrid/hybrid-storage';
import LocalStorageAdapter from '../app/lib/hybrid/adapters/local-storage-adapter';
import P2PStorageAdapter from '../app/lib/hybrid/adapters/p2p-storage-adapter';
import CryptoUtils from '../app/lib/hybrid/crypto-utils';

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

// Test data
interface TestData {
  id: string;
  content: string;
  timestamp: number;
  tags: string[];
}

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
    const testData: TestData = {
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
    const retrievedData = await hybridStorage.get<TestData>(signedObject.cid);
    console.log('Retrieved data:', retrievedData);
    
    // Verify data
    console.log('Verifying data...');
    const isValid = await hybridStorage.verifyData(retrievedData!);
    console.log('Data valid:', isValid);
    
    // Query data
    console.log('Querying data...');
    const queryResults = await hybridStorage.query<TestData>({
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
