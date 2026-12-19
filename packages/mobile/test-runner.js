const { execSync } = require('child_process');

const services = [
  'DidService',
  'CrossChainService', 
  'SecurityService'
];

console.log('Running individual service tests to capture specific errors...\n');

services.forEach(service => {
  console.log(`\n=== ${service} Test Results ===`);
  try {
    const result = execSync(`npm test -- src/services/__tests__/${service}.test.ts --verbose --forceExit`, {
      encoding: 'utf8',
      stdio: 'pipe'
    });
    console.log(result);
  } catch (error) {
    console.log('STDOUT:', error.stdout);
    console.log('STDERR:', error.stderr);
  }
});
