#!/usr/bin/env node
/**
 * Regenerates the demos/app/app/ wrapper directory.
 *
 * This project keeps its Next.js App Router route tree at the package root
 * (flattened out of demos/app/app in commit 630fa7e). Next.js requires a
 * directory literally named `app` (or `pages`) under the project root, so
 * `next dev` cannot boot without it. This script mirrors every root-level
 * route file (page/layout/route/loading/error/not-found/template/default)
 * into app/ as a thin re-export wrapper, preserving relative imports in the
 * original files.
 *
 * Run from demos/app:  node scripts/generate-app-dir.mjs
 */
import { readdirSync, mkdirSync, writeFileSync, rmSync, statSync } from 'fs';
import { join, dirname, relative, sep } from 'path';

const ROOT = process.cwd();
const OUT = join(ROOT, 'app');
const ROUTE_FILES = new Set([
  'page.tsx', 'page.ts', 'layout.tsx', 'route.ts', 'loading.tsx',
  'error.tsx', 'not-found.tsx', 'template.tsx', 'default.tsx',
  'global-error.tsx',
]);
const SKIP_DIRS = new Set([
  'app', 'node_modules', 'coverage', 'components', 'lib', 'emails',
  'test', '.next', '.data', '.git', 'scripts', 'styles', 'types',
  'hooks', 'contexts', 'middleware', 'providers', 'docs', 'prisma',
  '__mocks__', 'patches',
]);

const found = [];
function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(entry)) walk(full);
    } else if (ROUTE_FILES.has(entry)) {
      found.push(full);
    }
  }
}
walk(ROOT);

rmSync(OUT, { recursive: true, force: true });
for (const file of found) {
  const rel = relative(ROOT, file).split(sep).join('/');
  const target = join(OUT, rel);
  mkdirSync(dirname(target), { recursive: true });
  const depth = rel.split('/').length; // segments incl. filename
  const prefix = '../'.repeat(depth);
  const mod = rel.replace(/\.[^.]+$/, '');
  const isApiRoute = rel.endsWith('route.ts');
  const body = isApiRoute
    ? `export * from "${prefix}${mod}";\n`
    : `export * from "${prefix}${mod}";\nexport { default } from "${prefix}${mod}";\n`;
  writeFileSync(target, body);
}
console.log(`Generated ${found.length} wrappers in ${OUT}`);
