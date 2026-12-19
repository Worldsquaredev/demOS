const fs = require('fs').promises;
const path = require('path');

const filesToUpdate = [
  'app/app/profile/page.tsx',
  'app/app/profile/verify/page.tsx',
  'app/app/login/page.tsx',
  'app/app/polls/create/page.tsx',
  'app/app/donate/page.tsx',
  'app/app/initiatives/create/page.tsx',
  'app/app/forgot-password/page.tsx',
  'app/app/events/create/page.tsx',
  'app/app/events/[id]/page.tsx',
  'app/app/elections/create/page.tsx',
  'app/app/download/page.tsx',
  'app/app/documentation/electron-windows/page.tsx',
  'app/app/documentation/react-native-android/page.tsx',
  'app/app/documentation/electron-mac/page.tsx',
  'app/app/api/page.tsx'
];

async function updateImports() {
  const rootDir = path.join(__dirname, '..');
  
  for (const filePath of filesToUpdate) {
    const fullPath = path.join(rootDir, filePath);
    
    try {
      let content = await fs.readFile(fullPath, 'utf8');
      const updatedContent = content.replace(
        /from ["']@\/hooks\/use-toast["']/g,
        'from "@/components/ui/use-toast"'
      );
      
      if (content !== updatedContent) {
        await fs.writeFile(fullPath, updatedContent, 'utf8');
        console.log(`Updated imports in ${filePath}`);
      } else {
        console.log(`No changes needed for ${filePath}`);
      }
    } catch (error) {
      console.error(`Error processing ${filePath}:`, error);
    }
  }
  
  console.log('Import updates complete!');
}

updateImports().catch(console.error);
