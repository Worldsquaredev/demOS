import path from 'path';

/**
 * Resolves a path relative to the app directory
 * @param importPath The path relative to the app directory (e.g., 'lib/prisma')
 * @returns The resolved absolute path
 */
export function resolveAppImport(importPath: string): string {
  // This assumes the file is in the app/api directory
  const currentDir = __dirname;
  const appDir = path.join(currentDir, '..');
  return path.join(appDir, importPath);
}

// Example usage:
// const prismaPath = resolveAppImport('lib/prisma');
// const prisma = await import(prismaPath);
