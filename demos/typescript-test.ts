// Simple TypeScript test
console.log('=== Starting TypeScript test ===');

interface TestData {
  id: string;
  name: string;
  value: number;
}

function createTestData(name: string, value: number): TestData {
  return {
    id: `test-${Date.now()}`,
    name,
    value
  };
}
const testData = createTestData('Test', 42);
console.log('Created test data:', testData);

// Simple assertion
const assert = require('assert');
assert.strictEqual(testData.name, 'Test');
assert.strictEqual(testData.value, 42);

console.log('TypeScript test passed!');
