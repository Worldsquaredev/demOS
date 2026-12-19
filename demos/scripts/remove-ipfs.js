import { rm } from 'fs/promises';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, '..');

const pathsToRemove = [
  'app/api/ipfs',
  'app/components/ipfs',
  'app/hooks/use-ipfs-upload.ts',
  'app/ipfs-demo',
  'app/lib/ipfs.ts',
  'lib/ipfs',
  'lib/ipfs/ipfs.service.ts'
];

async function removePath(path) {
  const fullPath = join(rootDir, path);
  try {
    await rm(fullPath, { recursive: true, force: true });
    console.log(`✅ Removed: ${path}`);
  } catch (error) {
    if (error.code === 'ENOENT') {
      console.log(`ℹ️  Not found (skipped): ${path}`);
    } else {
      console.error(`❌ Error removing ${path}:`, error.message);
    }
  }
}

async function main() {
  console.log('🚀 Starting IPFS cleanup...');
  
  // Remove all paths in parallel
  await Promise.all(pathsToRemove.map(removePath));
  
  console.log('\n✨ IPFS cleanup completed!');
  console.log('\nNext steps:');
  console.log('1. Remove IPFS-related imports from your components');
  console.log('2. Update any code that was using IPFS functionality');
  console.log('3. Run `npm install` to update dependencies');
}

main().catch(console.error);
