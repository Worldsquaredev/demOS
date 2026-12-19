#!/usr/bin/env node
/**
 * sync-vendor.cjs — copy shared sources into packages/mobile/src/vendor.
 *
 * Metro cannot resolve cross-package imports, so the mobile app vendors a
 * snapshot of the shared core. Run after changing any upstream source:
 *   node packages/mobile/scripts/sync-vendor.cjs
 * demos/lib/core/vendor-drift.test.ts fails when the trees diverge.
 */
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const SRC = {
  core: path.join(REPO_ROOT, 'demos', 'lib', 'core'),
  hybrid: path.join(REPO_ROOT, 'demos', 'lib', 'hybrid'),
  appLib: path.join(REPO_ROOT, 'demos', 'app', 'lib'),
};
const VENDOR = path.join(REPO_ROOT, 'packages', 'mobile', 'src', 'vendor');

const HYBRID_FILES = [
  'crypto.ts',
  'identity.ts',
  'types.ts',
  'walletSign.ts',
  'storage/HybridStorage.ts',
  'storage/InMemoryAdapter.ts',
  'storage/types.ts',
];

// Line-level rewrites applied while copying, keyed by vendored relative
// path. Needed because the vendored tree sits at a different depth.
const TRANSFORMS = {
  'app/crdt-merge.ts': (text) =>
    text.replace(
      "from '../../lib/hybrid/storage/types'",
      "from '../hybrid/storage/types'",
    ),
};

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(p);
    else yield p;
  }
}

function copyFile(srcAbs, destAbs, transform) {
  let text = fs.readFileSync(srcAbs, 'utf8');
  if (transform) text = transform(text);
  fs.mkdirSync(path.dirname(destAbs), { recursive: true });
  fs.writeFileSync(destAbs, text);
  console.log(`  ${path.relative(REPO_ROOT, destAbs)}`);
}

function syncCore() {
  const dest = path.join(VENDOR, 'core');
  // Remove stale files so vendor/core mirrors the source exactly.
  if (fs.existsSync(dest)) {
    for (const p of walk(dest)) fs.unlinkSync(p);
  }
  for (const src of walk(SRC.core)) {
    if (src.endsWith('.test.ts') || src.endsWith('.test.tsx')) continue;
    const rel = path.relative(SRC.core, src);
    copyFile(src, path.join(dest, rel));
  }
}

function syncHybrid() {
  for (const rel of HYBRID_FILES) {
    copyFile(path.join(SRC.hybrid, rel), path.join(VENDOR, 'hybrid', rel));
  }
}

function syncAppLib() {
  copyFile(
    path.join(SRC.core, 'crdt-merge.ts'),
    path.join(VENDOR, 'app', 'crdt-merge.ts'),
    TRANSFORMS['app/crdt-merge.ts'],
  );
}

console.log('Syncing vendor tree:');
syncCore();
syncHybrid();
syncAppLib();
console.log('Done.');
