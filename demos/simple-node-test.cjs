// Simple Node.js test without any test framework
const assert = require('assert');

console.log('Running simple test...');

// Simple test
assert.strictEqual(1 + 1, 2, '1 + 1 should equal 2');

// Async test
(async () => {
  const result = await Promise.resolve(42);
  assert.strictEqual(result, 42, 'Promise should resolve to 42');
  console.log('All tests passed!');
})().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
