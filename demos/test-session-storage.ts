import assert from 'assert';
import { SessionStorageAdapter } from './lib/hybrid/storage/SessionStorageAdapter';
import type { SignedObject } from './lib/hybrid/storage/types';

// Simple mock for sessionStorage that implements the Storage interface
class MockStorage implements Storage {
  private store: Record<string, string> = {};

  getItem(key: string): string | null {
    return this.store[key] || null;
  }

  setItem(key: string, value: string): void {
    this.store[key] = String(value);
  }

  removeItem(key: string): void {
    delete this.store[key];
  }

  clear(): void {
    this.store = {};
  }

  key(index: number): string | null {
    return Object.keys(this.store)[index] || null;
  }

  get length(): number {
    return Object.keys(this.store).length;
  }
}

// Create a mock sessionStorage
const sessionStorageMock = new MockStorage();

// Override the global sessionStorage for testing
Object.defineProperty(global, 'sessionStorage', {
  value: sessionStorageMock,
  configurable: true,
  enumerable: true,
  writable: true
});

// Simple test
(async () => {
  try {
    console.log('Running SessionStorageAdapter tests...');
    
    // Create a new instance
    const adapter = new SessionStorageAdapter({ namespace: 'test-namespace', debug: true });
    
    // Define test data type that includes the base properties
    type TestData = {
      id: string;
      value: string;
      // Base properties required by SignedObject
      type: string;
      authorId: string;
      timestamp: number;
    };

    // Create test data with all required properties
    const testData: TestData = {
      id: 'test1',
      value: 'test value',
      type: 'test',
      authorId: 'test-author',
      timestamp: Date.now()
    };

    // Create a signed object that matches the SignedObject interface
    const testObject: SignedObject<Omit<TestData, 'type' | 'authorId' | 'timestamp'>> = {
      cid: 'test1',
      data: testData,
      signature: 'test-signature',
      publicKey: 'test-public-key',
      timestamp: Date.now(),
      vectorClock: { 'test-author': 1 }
    };
    
    // Test put and get
    const cid = await adapter.put(testObject);
    assert.strictEqual(cid, 'test1', 'Should return the CID');
    
    const retrieved = await adapter.get('test1');
    assert.deepStrictEqual(retrieved, testObject, 'Retrieved data should match stored data');
    
    // Verify the data was stored in sessionStorage
    const storedData = JSON.parse(sessionStorageMock.getItem('test-namespace:test1') || 'null');
    assert.deepStrictEqual(storedData, testObject, 'Data should be stored in sessionStorage');
    
    // Test delete
    await adapter.delete('test1');
    const afterDelete = await adapter.get('test1');
    assert.strictEqual(afterDelete, undefined, 'Data should be deleted');
    
    console.log('All SessionStorageAdapter tests passed!');
  } catch (error) {
    console.error('Test failed:', error);
    process.exit(1);
  }
})();
