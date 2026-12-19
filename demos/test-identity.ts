import { test, expect } from 'vitest';
import { IdentityService } from './lib/hybrid/identity';

// Simple test to verify identity creation
test('should create a new identity', async () => {
  // Mock localStorage for testing
  const mockStorage: Record<string, string> = {};
  
  // @ts-ignore - Mocking global objects
  global.localStorage = {
    getItem: (key: string) => mockStorage[key] || null,
    setItem: (key: string, value: string) => {
      mockStorage[key] = value;
    },
    removeItem: (key: string) => {
      delete mockStorage[key];
    },
    clear: () => {
      Object.keys(mockStorage).forEach(key => delete mockStorage[key]);
    },
    length: Object.keys(mockStorage).length,
    key: (index: number) => Object.keys(mockStorage)[index] || null,
  };

  // Create a test identity
  const identity = await IdentityService.createIdentity('test-user');
  
  // Basic assertions
  expect(identity).toBeDefined();
  expect(identity.did).toBeDefined();
  expect(identity.publicKey).toBeDefined();
  expect(identity.name).toBe('test-user');
  
  // Verify the identity was saved
  const savedIdentity = await IdentityService.getIdentity(identity.did);
  expect(savedIdentity).toEqual(identity);
});
