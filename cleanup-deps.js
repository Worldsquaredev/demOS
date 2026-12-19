const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Paths to clean
const pathsToClean = [
  // Root node_modules and package-lock.json
  path.join(__dirname, 'node_modules'),
  path.join(__dirname, 'package-lock.json'),
  
  // Package-specific node_modules and package-lock.json files
  path.join(__dirname, 'packages', 'mobile', 'node_modules'),
  path.join(__dirname, 'packages', 'mobile', 'package-lock.json'),
  path.join(__dirname, 'packages', 'ui', 'node_modules'),
  path.join(__dirname, 'packages', 'ui', 'package-lock.json'),
  path.join(__dirname, 'packages', 'web', 'node_modules'),
  path.join(__dirname, 'packages', 'web', 'package-lock.json'),
  path.join(__dirname, 'packages', 'desktop', 'node_modules'),
  path.join(__dirname, 'packages', 'desktop', 'package-lock.json'),
];

console.log('Starting cleanup of node_modules and package-lock.json files...');

// Clean each path
pathsToClean.forEach(pathToClean => {
  try {
    if (fs.existsSync(pathToClean)) {
      console.log(`Removing ${pathToClean}...`);
      
      if (fs.statSync(pathToClean).isDirectory()) {
        // For directories (node_modules), use fs.rmSync with recursive option
        fs.rmSync(pathToClean, { recursive: true, force: true });
      } else {
        // For files (package-lock.json), simply unlink
        fs.unlinkSync(pathToClean);
      }
      
      console.log(`Successfully removed ${pathToClean}`);
    } else {
      console.log(`Path ${pathToClean} does not exist, skipping...`);
    }
  } catch (error) {
    console.error(`Error removing ${pathToClean}:`, error.message);
  }
});

console.log('Cleanup completed.');
console.log('Now updating the root package.json with stronger React version overrides...');
