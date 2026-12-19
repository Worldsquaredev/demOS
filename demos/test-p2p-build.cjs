// Script to build and test the P2P module (CommonJS version)
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

console.log('=== P2P Module Build Test (CommonJS) ===');
console.log('Node.js version:', process.version);
console.log('Current directory:', process.cwd());

// Clean previous build
console.log('\nCleaning previous build...');
try {
  const distPath = path.join(__dirname, 'dist-p2p');
  if (fs.existsSync(distPath)) {
    fs.rmSync(distPath, { recursive: true, force: true });
  }
  console.log('✅ Cleaned previous build');
} catch (error) {
  console.error('❌ Error cleaning build:', error);
  process.exit(1);
}

// Compile the P2P module
console.log('\nCompiling P2P module...');
try {
  execSync('npx tsc -p tsconfig.p2p.json', { stdio: 'inherit' });
  console.log('✅ P2P module compiled successfully');
} catch (error) {
  console.error('❌ Error compiling P2P module:', error);
  process.exit(1);
}

// Verify the output
console.log('\nVerifying build output...');
try {
  const outputFiles = [
    'dist-p2p/lib/hybrid/p2p/CoreP2PService.js',
    'dist-p2p/lib/hybrid/p2p/CoreP2PService.d.ts'
  ];

  let allFilesExist = true;
  for (const file of outputFiles) {
    const fullPath = path.join(__dirname, file);
    const exists = fs.existsSync(fullPath);
    console.log(`${exists ? '✅' : '❌'} ${file} ${exists ? 'exists' : 'missing'}`);
    allFilesExist = allFilesExist && exists;
  }

  if (!allFilesExist) {
    throw new Error('Some output files are missing');
  }

  console.log('✅ All expected output files exist');
} catch (error) {
  console.error('❌ Error verifying build output:', error);
  process.exit(1);
}

console.log('\n=== Build test completed successfully ===');
