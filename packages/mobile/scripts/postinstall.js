const fs = require('fs');
const path = require('path');

// Paths
const patchedFilePath = path.resolve(__dirname, '../patches/react-native/Libraries/Image/AssetRegistry.js');
const targetFilePath = path.resolve(__dirname, '../../../node_modules/react-native/Libraries/Image/AssetRegistry.js');

// Ensure directories exist
const targetDir = path.dirname(targetFilePath);
if (!fs.existsSync(targetDir)) {
  console.log(`Target directory ${targetDir} does not exist. Creating...`);
  fs.mkdirSync(targetDir, { recursive: true });
}

// Copy patched file to node_modules
try {
  const patchedContent = fs.readFileSync(patchedFilePath, 'utf8');
  fs.writeFileSync(targetFilePath, patchedContent);
  console.log(`Successfully patched ${targetFilePath}`);
} catch (error) {
  console.error(`Error patching file: ${error.message}`);
  process.exit(1);
}
