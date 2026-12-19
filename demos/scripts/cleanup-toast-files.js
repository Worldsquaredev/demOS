const fs = require('fs').promises;
const path = require('path');

async function cleanupToastFiles() {
  const rootDir = path.join(__dirname, '..');
  
  // Files to keep
  const keepFile = path.join(rootDir, 'app', 'components', 'ui', 'use-toast.ts');
  
  // Files to remove
  const filesToRemove = [
    path.join(rootDir, 'hooks', 'use-toast.ts'),
    path.join(rootDir, 'app', 'hooks', 'use-toast.ts'),
    path.join(rootDir, 'components', 'ui', 'use-toast.ts')
  ];

  // Check if the keep file exists
  try {
    await fs.access(keepFile);
  } catch (error) {
    console.error('Error: The main use-toast.ts file does not exist at the expected location.');
    process.exit(1);
  }

  // Remove duplicate files
  for (const filePath of filesToRemove) {
    try {
      await fs.unlink(filePath);
      console.log(`Removed: ${filePath}`);
    } catch (error) {
      if (error.code === 'ENOENT') {
        console.log(`Not found (already removed?): ${filePath}`);
      } else {
        console.error(`Error removing ${filePath}:`, error);
      }
    }
  }

  console.log('\nCleanup complete!');
  console.log('\nMake sure all imports point to: @/components/ui/use-toast');
}

cleanupToastFiles().catch(console.error);
