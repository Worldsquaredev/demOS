#!/usr/bin/env ts-node
/**
 * Ethers.js to Viem Migration Script
 * 
 * This script helps identify ethers.js usage in the codebase and suggests viem replacements.
 * It scans the codebase for common ethers.js patterns and outputs a report with migration suggestions.
 * 
 * Usage:
 * npx ts-node scripts/migrate-ethers-to-viem.ts [--fix] [--path=./path/to/scan]
 * 
 * Options:
 * --fix: Attempt to automatically fix some common patterns (use with caution)
 * --path: Specify a custom path to scan (default: ./demos)
 */

import * as fs from 'fs';
import * as path from 'path';
import * as util from 'util';
import { exec } from 'child_process';

const execPromise = util.promisify(exec);

// Migration patterns
const MIGRATION_PATTERNS = [
  {
    name: 'Import statement',
    ethersPattern: /import\s+.*?(?:from\s+['"]ethers['"]|['"]ethers['"])/g,
    viemReplacement: 'import { ... } from \'viem\'',
    autoFix: (content: string) => {
      return content.replace(
        /import\s+\{\s*(.*?)\s*\}\s+from\s+['"]ethers['"];?/g,
        (match, imports) => {
          // Map ethers imports to viem equivalents
          const importMap: Record<string, string> = {
            'providers': '// Import specific clients: createPublicClient, createWalletClient',
            'Contract': 'getContract',
            'BigNumber': '// Use native bigint instead',
            'utils': '// Import specific utils: formatEther, parseEther, etc.',
            'Wallet': 'createWalletClient',
            'providers.JsonRpcProvider': 'createPublicClient, http',
            'providers.Web3Provider': 'createWalletClient, custom'
          };

          const mappedImports = imports.split(',')
            .map(i => i.trim())
            .map(i => {
              const replacement = importMap[i] || i;
              return `// ethers: ${i}\n// viem equivalent: ${replacement}`;
            })
            .join('\n');

          return `// TODO: Replace ethers imports with viem\n// ${match}\n// Suggested viem imports:\n${mappedImports}\n// import { ... } from 'viem';`;
        }
      );
    }
  },
  {
    name: 'Provider creation',
    ethersPattern: /new\s+ethers\.providers\.(JsonRpcProvider|Web3Provider|Provider)\s*\(/g,
    viemReplacement: 'createPublicClient({ chain, transport: http(url) })',
    autoFix: (content: string) => {
      return content.replace(
        /new\s+ethers\.providers\.JsonRpcProvider\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
        '// TODO: Replace ethers provider with viem client\n' +
        '// createPublicClient({\n' +
        '//   chain: mainnet, // Import from viem/chains\n' +
        '//   transport: http(\'$1\')\n' +
        '// })'
      ).replace(
        /new\s+ethers\.providers\.Web3Provider\s*\(\s*window\.ethereum\s*\)/g,
        '// TODO: Replace ethers Web3Provider with viem wallet client\n' +
        '// createWalletClient({\n' +
        '//   chain: mainnet, // Import from viem/chains\n' +
        '//   transport: custom(window.ethereum)\n' +
        '// })'
      );
    }
  },
  {
    name: 'Contract creation',
    ethersPattern: /new\s+ethers\.Contract\s*\(/g,
    viemReplacement: 'getContract({ address, abi, publicClient, walletClient })',
    autoFix: (content: string) => {
      return content.replace(
        /new\s+ethers\.Contract\s*\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\s*\)/g,
        '// TODO: Replace ethers Contract with viem getContract\n' +
        '// getContract({\n' +
        '//   address: $1,\n' +
        '//   abi: $2,\n' +
        '//   publicClient, // For read operations\n' +
        '//   walletClient // For write operations\n' +
        '// })'
      );
    }
  },
  {
    name: 'BigNumber usage',
    ethersPattern: /ethers\.BigNumber\.from\s*\(/g,
    viemReplacement: 'Use native bigint: BigInt(...) or 123n',
    autoFix: (content: string) => {
      return content.replace(
        /ethers\.BigNumber\.from\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
        'BigInt(\'$1\') /* Replaced ethers.BigNumber.from */'
      ).replace(
        /ethers\.BigNumber\.from\s*\(\s*(\d+)\s*\)/g,
        '$1n /* Replaced ethers.BigNumber.from */'
      );
    }
  },
  {
    name: 'Utility functions',
    ethersPattern: /ethers\.utils\.(formatEther|parseEther|formatUnits|parseUnits|arrayify|hexlify)/g,
    viemReplacement: 'Import specific functions from viem: formatEther, parseEther, etc.',
    autoFix: (content: string) => {
      return content.replace(
        /ethers\.utils\.formatEther\s*\(\s*([^)]+)\s*\)/g,
        'formatEther($1) /* Replaced ethers.utils.formatEther */'
      ).replace(
        /ethers\.utils\.parseEther\s*\(\s*([^)]+)\s*\)/g,
        'parseEther($1) /* Replaced ethers.utils.parseEther */'
      ).replace(
        /ethers\.utils\.formatUnits\s*\(\s*([^,]+),\s*['"]?(\w+)['"]?\s*\)/g,
        'format$2($1) /* Replaced ethers.utils.formatUnits */'
      ).replace(
        /ethers\.utils\.parseUnits\s*\(\s*([^,]+),\s*['"]?(\w+)['"]?\s*\)/g,
        'parse$2($1) /* Replaced ethers.utils.parseUnits */'
      ).replace(
        /ethers\.utils\.arrayify\s*\(\s*([^)]+)\s*\)/g,
        'toBytes($1) /* Replaced ethers.utils.arrayify */'
      ).replace(
        /ethers\.utils\.hexlify\s*\(\s*([^)]+)\s*\)/g,
        'toHex($1) /* Replaced ethers.utils.hexlify */'
      );
    }
  },
  {
    name: 'Contract method calls',
    ethersPattern: /await\s+\w+\.\w+\s*\([^)]*\)\s*(?:\.then|\.catch)?/g,
    viemReplacement: 'For read: await contract.read.methodName([args])\nFor write: await contract.write.methodName([args])',
    autoFix: null // Too complex for simple regex replacement
  },
  {
    name: 'Transaction waiting',
    ethersPattern: /await\s+\w+\.wait\s*\(\s*\)/g,
    viemReplacement: 'await publicClient.waitForTransactionReceipt({ hash })',
    autoFix: (content: string) => {
      return content.replace(
        /await\s+(\w+)\.wait\s*\(\s*\)/g,
        'await publicClient.waitForTransactionReceipt({ hash: $1 }) /* Replaced tx.wait() */'
      );
    }
  },
  {
    name: 'Event listeners',
    ethersPattern: /\w+\.on\s*\(\s*['"][^'"]+['"],/g,
    viemReplacement: 'publicClient.watchContractEvent({ address, abi, eventName, onLogs })',
    autoFix: null // Too complex for simple regex replacement
  }
];

// File extensions to scan
const FILE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'];

// Files/directories to ignore
const IGNORE_PATTERNS = [
  'node_modules',
  'dist',
  '.next',
  'build',
  'coverage',
  'viem'
];

// Results storage
interface MigrationResult {
  file: string;
  pattern: string;
  line: number;
  match: string;
  suggestion: string;
}

const results: MigrationResult[] = [];

/**
 * Check if a file should be ignored
 */
function shouldIgnore(filePath: string): boolean {
  return IGNORE_PATTERNS.some(pattern => filePath.includes(pattern));
}

/**
 * Scan a file for ethers.js patterns
 */
async function scanFile(filePath: string, autoFix: boolean): Promise<void> {
  try {
    let content = fs.readFileSync(filePath, 'utf8');
    const originalContent = content;
    let hasChanges = false;

    // Check for ethers.js import first
    const hasEthersImport = /import.*?['"]ethers['"]/.test(content);
    
    if (!hasEthersImport) {
      return; // Skip files without ethers import
    }

    console.log(`Scanning ${filePath}...`);
    
    const lines = content.split('\n');
    
    for (const pattern of MIGRATION_PATTERNS) {
      const regex = pattern.ethersPattern;
      let match;
      
      // Reset regex lastIndex
      if (regex instanceof RegExp) {
        regex.lastIndex = 0;
      }
      
      // Find all matches in the file
      while ((match = regex.exec(content)) !== null) {
        const matchText = match[0];
        
        // Find the line number of the match
        let lineNumber = 0;
        let charCount = 0;
        
        for (let i = 0; i < lines.length; i++) {
          if (charCount + lines[i].length >= match.index) {
            lineNumber = i + 1;
            break;
          }
          charCount += lines[i].length + 1; // +1 for newline
        }
        
        results.push({
          file: filePath,
          pattern: pattern.name,
          line: lineNumber,
          match: matchText,
          suggestion: pattern.viemReplacement
        });
      }
      
      // Apply auto-fix if enabled and available
      if (autoFix && pattern.autoFix) {
        const newContent = pattern.autoFix(content);
        if (newContent !== content) {
          content = newContent;
          hasChanges = true;
        }
      }
    }
    
    // Write changes back to file if auto-fix is enabled and changes were made
    if (autoFix && hasChanges) {
      fs.writeFileSync(filePath, content, 'utf8');
      console.log(`Applied auto-fixes to ${filePath}`);
    }
  } catch (error) {
    console.error(`Error scanning ${filePath}:`, error);
  }
}

/**
 * Recursively scan a directory for files
 */
async function scanDirectory(dirPath: string, autoFix: boolean): Promise<void> {
  if (shouldIgnore(dirPath)) {
    return;
  }
  
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    
    if (entry.isDirectory()) {
      await scanDirectory(fullPath, autoFix);
    } else if (entry.isFile() && FILE_EXTENSIONS.includes(path.extname(entry.name))) {
      await scanFile(fullPath, autoFix);
    }
  }
}

/**
 * Generate a migration report
 */
function generateReport(): void {
  console.log('\n===== Ethers.js to Viem Migration Report =====\n');
  
  if (results.length === 0) {
    console.log('No ethers.js usage found in the codebase.');
    return;
  }
  
  // Group results by file
  const fileGroups = results.reduce((groups, result) => {
    const file = result.file;
    if (!groups[file]) {
      groups[file] = [];
    }
    groups[file].push(result);
    return groups;
  }, {} as Record<string, MigrationResult[]>);
  
  // Print results by file
  for (const [file, fileResults] of Object.entries(fileGroups)) {
    console.log(`\nFile: ${file}`);
    console.log('-'.repeat(file.length + 6));
    
    for (const result of fileResults) {
      console.log(`Line ${result.line}: ${result.pattern}`);
      console.log(`  Found: ${result.match}`);
      console.log(`  Suggestion: ${result.suggestion}`);
      console.log();
    }
  }
  
  // Summary
  console.log('\n===== Migration Summary =====');
  console.log(`Total files with ethers.js usage: ${Object.keys(fileGroups).length}`);
  console.log(`Total instances to migrate: ${results.length}`);
  
  // Count by pattern
  const patternCounts = results.reduce((counts, result) => {
    const pattern = result.pattern;
    counts[pattern] = (counts[pattern] || 0) + 1;
    return counts;
  }, {} as Record<string, number>);
  
  console.log('\nInstances by pattern:');
  for (const [pattern, count] of Object.entries(patternCounts)) {
    console.log(`  ${pattern}: ${count}`);
  }
  
  console.log('\nNext steps:');
  console.log('1. Review the suggested changes');
  console.log('2. Refer to the migration guide: docs/ethers-to-viem-migration-guide.md');
  console.log('3. Update dependencies: npm uninstall ethers && npm install viem');
  console.log('4. Run this script with --fix to apply automatic fixes (use with caution)');
  console.log('5. Test thoroughly after migration');
}

/**
 * Main function
 */
async function main(): Promise<void> {
  // Parse command-line arguments
  const args = process.argv.slice(2);
  const autoFix = args.includes('--fix');
  const pathArg = args.find(arg => arg.startsWith('--path='));
  const scanPath = pathArg ? pathArg.split('=')[1] : './demos';
  
  console.log(`Scanning ${scanPath} for ethers.js usage...`);
  console.log(`Auto-fix: ${autoFix ? 'enabled' : 'disabled'}`);
  
  // Check if the path exists
  if (!fs.existsSync(scanPath)) {
    console.error(`Path not found: ${scanPath}`);
    process.exit(1);
  }
  
  // Scan the directory
  await scanDirectory(scanPath, autoFix);
  
  // Generate the report
  generateReport();
}

// Run the script
main().catch(error => {
  console.error('Error:', error);
  process.exit(1);
});
