/**
 * Replace Ethers.js Components Script
 * 
 * This script helps replace imports and usages of ethers.js-based components
 * with their viem-based equivalents throughout the codebase.
 * 
 * Usage:
 * node scripts/replace-ethers-components.mjs
 */

import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

// Get directory name in ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Define the components to replace
const componentsToReplace = [
  {
    oldImport: "import { BlockchainService } from '@/lib/blockchain/blockchain.service';",
    newImport: "import { BlockchainViemService } from '@/lib/blockchain/blockchain.viem.service';",
    oldUsage: /BlockchainService/g,
    newUsage: "BlockchainViemService"
  },
  {
    oldImport: "import { WalletConnect } from '@/components/Wallet/WalletConnect';",
    newImport: "import { WalletConnectV2 } from '@/components/Wallet/WalletConnectV2';",
    oldUsage: /<WalletConnect(\s+[^>]*>|\s*\/?>)/g,
    newUsage: "<WalletConnectV2$1"
  },
  {
    oldImport: "import CrossPlatformDataSigningService from '@/app/lib/did/cross-platform-data-signing';",
    newImport: "import CrossPlatformDataSigningServiceViem from '@/app/lib/did/cross-platform-data-signing.viem';",
    oldUsage: /CrossPlatformDataSigningService/g,
    newUsage: "CrossPlatformDataSigningServiceViem"
  },
  {
    oldImport: "import CryptoUtils from '@/app/lib/hybrid/crypto-utils';",
    newImport: "import CryptoUtilsViem from '@/app/lib/hybrid/crypto-utils.viem';",
    oldUsage: /CryptoUtils/g,
    newUsage: "CryptoUtilsViem"
  },
  {
    oldImport: "import MobileAuthService from '@/app/lib/auth/mobile/mobile-auth';",
    newImport: "import MobileAuthServiceViem from '@/app/lib/auth/mobile/mobile-auth.viem';",
    oldUsage: /MobileAuthService/g,
    newUsage: "MobileAuthServiceViem"
  },
  {
    oldImport: "import CrossPlatformDataSigningService from '@/app/auth/did/cross-platform-data-signing-service';",
    newImport: "import CrossPlatformDataSigningServiceViem from '@/app/auth/did/cross-platform-data-signing-service.viem';",
    oldUsage: /CrossPlatformDataSigningService/g,
    newUsage: "CrossPlatformDataSigningServiceViem"
  },
  {
    oldImport: "import { ethers } from 'ethers';",
    newImport: "// Migrated from ethers.js to viem",
    oldUsage: /ethers\./g,
    newUsage: "// Migrated from ethers.js to viem: "
  }
];

// Define directories to exclude
const excludeDirs = [
  'node_modules',
  '.next',
  '.git',
  'scripts',
  'types/typechain-types'
];

// Define file extensions to process
const fileExtensions = ['.ts', '.tsx', '.js', '.jsx'];

// Function to process a file
function processFile(filePath) {
  try {
    // Read the file content
    let content = fs.readFileSync(filePath, 'utf8');
    let modified = false;

    // Check if the file contains any of the components to replace
    for (const component of componentsToReplace) {
      if (content.includes(component.oldImport)) {
        content = content.replace(component.oldImport, component.newImport);
        modified = true;
      }

      // Replace usages
      if (component.oldUsage.test(content)) {
        content = content.replace(component.oldUsage, component.newUsage);
        modified = true;
      }
    }

    // Write the modified content back to the file
    if (modified) {
      fs.writeFileSync(filePath, content, 'utf8');
      console.log(`Modified: ${filePath}`);
    }
  } catch (error) {
    console.error(`Error processing file ${filePath}:`, error);
  }
}

// Function to recursively process directories
function processDirectory(dirPath) {
  // Get all files and directories in the current directory
  const items = fs.readdirSync(dirPath);

  // Process each item
  for (const item of items) {
    const itemPath = path.join(dirPath, item);
    const stats = fs.statSync(itemPath);

    if (stats.isDirectory()) {
      // Skip excluded directories
      if (excludeDirs.includes(item)) {
        continue;
      }

      // Process subdirectory
      processDirectory(itemPath);
    } else if (stats.isFile()) {
      // Process file if it has a supported extension
      const ext = path.extname(itemPath);
      if (fileExtensions.includes(ext)) {
        processFile(itemPath);
      }
    }
  }
}

// Main function
function main() {
  const rootDir = path.resolve(__dirname, '..');
  console.log('Starting component replacement...');
  processDirectory(rootDir);
  console.log('Component replacement completed!');
}

// Run the script
main();
