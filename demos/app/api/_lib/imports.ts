import path from 'path';

/**
 * Helper function to get the correct import path for API routes
 * @param importPath The path relative to the app directory
 * @returns The correct import path
 */
export function getImportPath(importPath: string): string {
  // Calculate the number of directory levels we need to go up
  // to reach the app directory from the current file
  const levelsUp = importPath.split('/').filter(Boolean).length;
  const relativePath = path.join(
    __dirname,
    ...Array(levelsUp).fill('..'),
    'app',
    importPath
  );
  
  return relativePath;
}
