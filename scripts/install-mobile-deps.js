const { execSync } = require('child_process');
const path = require('path');

console.log('Installing mobile optimization dependencies...');

const dependencies = [
  '@react-native-community/netinfo',
  'react-native-battery',
  '@react-native-async-storage/async-storage',
  'react-native-device-info',
];

try {
  // Change to mobile directory
  const mobileDir = path.join(__dirname, '..', 'packages', 'mobile');
  process.chdir(mobileDir);
  
  // Install dependencies
  console.log('Installing dependencies...');
  execSync(`yarn add ${dependencies.join(' ')}`, { stdio: 'inherit' });
  
  // Install type definitions for TypeScript
  console.log('Installing type definitions...');
  execSync('yarn add -D @types/react-native @types/node @types/react', { stdio: 'inherit' });
  
  console.log('Dependencies installed successfully!');
} catch (error) {
  console.error('Failed to install dependencies:', error);
  process.exit(1);
}
