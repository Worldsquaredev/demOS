import '@testing-library/jest-dom';

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value.toString();
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

// Mock indexedDB
class MockIDBFactory {
  private dbs: Record<string, IDBDatabase> = {};
  
  open(name: string, version?: number): IDBOpenDBRequest {
    return {
      onupgradeneeded: null,
      onblocked: null,
      onsuccess: null,
      onerror: null,
      error: null,
      readyState: 'done',
      result: {
        objectStoreNames: { contains: () => false, item: () => null, length: 0 } as any,
        createObjectStore: () => ({}),
        transaction: () => ({
          objectStore: () => ({
            put: () => ({}),
            get: () => ({}),
            getAll: () => ([]),
            delete: () => ({})
          })
        })
      } as any,
      source: null,
      transaction: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    } as any;
  }
  
  deleteDatabase(name: string): IDBOpenDBRequest {
    delete this.dbs[name];
    return {
      onsuccess: null,
      onerror: null,
      onblocked: null,
      readyState: 'done',
      result: undefined,
      error: null,
      source: null,
      transaction: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    } as any;
  }
}

// Add mocks to global scope
global.localStorage = localStorageMock as any;
global.indexedDB = new MockIDBFactory() as any;

// Mock Next.js globals
global.Request = class MockRequest {
  constructor(public url: string, public init?: any) {}
  json() { return Promise.resolve({}); }
  text() { return Promise.resolve(''); }
} as any;

global.Response = class MockResponse {
  constructor(public body?: any, public init?: any) {}
  json() { return Promise.resolve(this.body); }
  text() { return Promise.resolve(this.body); }
  static json(data: any) { return new MockResponse(data); }
} as any;

// Mock fetch
global.fetch = jest.fn(() =>
  Promise.resolve({
    ok: true,
    json: () => Promise.resolve({}),
    text: () => Promise.resolve(''),
  })
) as jest.MockedFunction<typeof fetch>;

// Only set crypto if it doesn't exist
if (!global.crypto) {
  global.crypto = {
    subtle: {
      digest: async () => new ArrayBuffer(32),
      generateKey: async () => ({}),
      exportKey: async () => ({}),
      sign: async () => new ArrayBuffer(64),
      verify: async () => true,
    },
    getRandomValues: (array: Uint8Array) => {
      for (let i = 0; i < array.length; i++) {
        array[i] = Math.floor(Math.random() * 256);
      }
      return array;
    },
  } as any;
}
