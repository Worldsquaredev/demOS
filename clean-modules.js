const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Paths to clean
const pathsToClean = [
  path.join(__dirname, 'node_modules'),
  path.join(__dirname, 'packages', 'mobile', 'node_modules'),
  path.join(__dirname, 'packages', 'web', 'node_modules'),
  path.join(__dirname, 'packages', 'desktop', 'node_modules'),
  path.join(__dirname, 'packages', 'ui', 'node_modules'),
  path.join(__dirname, 'packages', 'node_modules')
];

// Delete package-lock.json
const packageLockPath = path.join(__dirname, 'package-lock.json');
if (fs.existsSync(packageLockPath)) {
  try {
    fs.unlinkSync(packageLockPath);
    console.log('Deleted package-lock.json');
  } catch (err) {
    console.error(`Error deleting package-lock.json: ${err.message}`);
  }
}

// Clean each directory
pathsToClean.forEach(dirPath => {
  if (fs.existsSync(dirPath)) {
    console.log(`Cleaning ${dirPath}...`);
    try {
      // Use rimraf-like approach with Node.js
      if (process.platform === 'win32') {
        // On Windows, use rd /s /q which is more reliable for deep paths
        execSync(`rd /s /q "${dirPath}"`, { stdio: 'inherit' });
      } else {
        // On Unix systems
        execSync(`rm -rf "${dirPath}"`, { stdio: 'inherit' });
      }
      console.log(`Successfully cleaned ${dirPath}`);
    } catch (err) {
      console.error(`Error cleaning ${dirPath}: ${err.message}`);
    }
  } else {
    console.log(`Directory does not exist: ${dirPath}`);
  }
});

console.log('Cleaning complete!');
