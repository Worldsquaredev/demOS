/** @jest-environment node */
/**
 * Drift guard for the mobile vendor snapshot. packages/mobile/src/vendor is
 * a copy of shared sources — this test fails when they diverge. Fix by
 * running: node packages/mobile/scripts/sync-vendor.cjs
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join, relative, resolve, sep } from 'path';

const REPO_ROOT = resolve(__dirname, '..', '..', '..');
const SRC_CORE = join(REPO_ROOT, 'demos', 'lib', 'core');
const SRC_HYBRID = join(REPO_ROOT, 'demos', 'lib', 'hybrid');
const VENDOR = join(REPO_ROOT, 'packages', 'mobile', 'src', 'vendor');

const HINT = 'run node packages/mobile/scripts/sync-vendor.cjs';

const HYBRID_FILES = [
  'crypto.ts',
  'identity.ts',
  'types.ts',
  'walletSign.ts',
  'storage/HybridStorage.ts',
  'storage/InMemoryAdapter.ts',
  'storage/types.ts',
];

// Mirrors TRANSFORMS in packages/mobile/scripts/sync-vendor.cjs.
const TRANSFORMS: Record<string, (text: string) => string> = {
  'app/crdt-merge.ts': (text) =>
    text.replace("from '../../lib/hybrid/storage/types'", "from '../hybrid/storage/types'"),
};

const norm = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(p);
    else yield p;
  }
}

function expectSynced(srcAbs: string, vendorRel: string) {
  const destAbs = join(VENDOR, vendorRel);
  const transform = TRANSFORMS[vendorRel];
  if (!existsSync(destAbs)) {
    throw new Error(`vendored file missing: ${vendorRel} — ${HINT}`);
  }
  if (vendorRel.startsWith(`core${sep}`)) {
    expect(readFileSync(destAbs).equals(readFileSync(srcAbs))).toBe(true);
  }
  let expected = norm(srcAbs);
  if (transform) expected = transform(expected);
  const actual = norm(destAbs);
  if (actual !== expected) {
    throw new Error(`vendored file out of sync: ${vendorRel} — ${HINT}`);
  }
}

describe('mobile vendor drift', () => {
  it('vendor/core mirrors demos/lib/core (minus tests), no extra files', () => {
    const wanted = new Set<string>();
    for (const src of walk(SRC_CORE)) {
      if (src.endsWith('.test.ts') || src.endsWith('.test.tsx')) continue;
      wanted.add(join('core', relative(SRC_CORE, src)));
      expectSynced(src, join('core', relative(SRC_CORE, src)));
    }
    const dest = join(VENDOR, 'core');
    if (existsSync(dest)) {
      for (const p of walk(dest)) {
        const rel = relative(VENDOR, p);
        if (!wanted.has(rel)) {
          throw new Error(`unexpected extra vendored file: ${rel} — ${HINT}`);
        }
      }
    }
  });

  it('vendored hybrid files are byte-identical to demos/lib/hybrid', () => {
    for (const rel of HYBRID_FILES) {
      expectSynced(join(SRC_HYBRID, rel), join('hybrid', rel));
    }
  });

  it('vendor/app/crdt-merge.ts matches demos/lib/core/crdt-merge.ts', () => {
    expectSynced(join(REPO_ROOT, 'demos', 'lib', 'core', 'crdt-merge.ts'), 'app/crdt-merge.ts');
  });
});
