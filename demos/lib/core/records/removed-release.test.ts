/** @jest-environment node */
/**
 * ADR 077 release check: no listed test account and not the QA proposal
 * may appear in anything a release carries: app sources, bundled assets,
 * seed data, the site, or a staged kit. The list itself is the only
 * place these ids may be written.
 */
import { readdirSync, readFileSync, statSync, existsSync } from 'fs';
import { join, resolve, sep } from 'path';
import { REMOVED_ACCOUNTS, REMOVED_RECORD_IDS, REMOVED_CIDS } from './removed';

const REPO = resolve(__dirname, '..', '..', '..', '..');
const ROOTS = [
  'demos/app/public', 'demos/app/lib', 'demos/app/api', 'demos/app/components', 'demos/app/scripts',
  'demos/app/desktop', 'demos/app/src-tauri/runtime/kit', 'demos/lib',
  'packages/mobile/src', 'packages/mobile/assets', 'site/src', 'site/app', 'site/public',
];
const SKIP_DIRS = new Set(['node_modules', '.next', 'out', 'build', 'target']);
const TEXT = /\.(ts|tsx|js|cjs|mjs|json|txt|md|html|css)$/;
const LIST_FILES = new Set([
  join('demos', 'lib', 'core', 'records', 'removed.ts'),
  join('packages', 'mobile', 'src', 'vendor', 'core', 'records', 'removed.ts'),
]);
// Hex bodies, so a did written another way (without the prefix) still counts.
const NEEDLES = [
  ...[...REMOVED_ACCOUNTS].map((a) => a.slice('did:demos:'.length)),
  ...REMOVED_RECORD_IDS, ...REMOVED_CIDS,
];

function* files(dir: string): Generator<string> {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir)) {
    if (SKIP_DIRS.has(e)) continue;
    const p = join(dir, e);
    const st = statSync(p);
    if (st.isDirectory()) yield* files(p);
    else if (TEXT.test(e) && st.size < 5_000_000 && !/\.test\.[tj]sx?$/.test(e)) yield p;
  }
}

it('no shipped file names a removed account or record', () => {
  const hits: string[] = [];
  for (const root of ROOTS) {
    for (const f of files(join(REPO, root))) {
      const rel = f.slice(REPO.length + 1);
      if (LIST_FILES.has(rel.split('/').join(sep))) continue;
      const text = readFileSync(f, 'utf8');
      for (const n of NEEDLES) if (text.includes(n)) hits.push(`${rel}: ${n.slice(0, 12)}`);
    }
  }
  expect(hits).toEqual([]);
});
