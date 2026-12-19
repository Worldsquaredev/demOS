import { readFileSync, readdirSync, statSync } from 'fs';
import { join, sep } from 'path';

/**
 * ADR 046 presentation guard: the catalogue polls are presented as
 * ordinary polls — no "built-in" / "Twenty questions" wording may
 * reappear in user-facing sources on any surface (mobile screens,
 * demos/app pages and components, the public site). Internal comments
 * and identifiers (gpoll ids, /api/global-polls paths) are not copy.
 */
const BANNED = [/built-in/i, /builtin/i, /twenty questions/i];

const ROOTS = [
  // demos/app — every user-facing surface
  join(__dirname, '..'),
  // mobile screens + app shell
  join(__dirname, '..', '..', '..', 'packages', 'mobile', 'src', 'screens'),
  join(__dirname, '..', '..', '..', 'packages', 'mobile', 'src', 'App.tsx'),
  // public site
  join(__dirname, '..', '..', '..', 'site', 'app'),
  join(__dirname, '..', '..', '..', 'site', 'src', 'components'),
];

const SKIP_DIRS = new Set(['node_modules', '__tests__', 'test-utils', 'src-tauri', 'desktop']);
const SKIP_FILE = /(\.test\.|\.spec\.|\.d\.ts$)/;
/** Server/API internals and shared libs are not rendered copy. */
const SKIP_PREFIXES = [
  join('app', 'api'), join('app', 'lib'), join('app', 'scripts'),
].map((p) => join(__dirname, '..', p));

const isCommentLine = (line: string) => {
  const t = line.trim();
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*');
};

function* walk(root: string): Generator<string> {
  if (statSync(root).isFile()) { yield root; return; }
  for (const name of readdirSync(root)) {
    if (SKIP_DIRS.has(name) || name.startsWith('.next')) continue;
    const p = join(root, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (/\.(tsx?|jsx?)$/.test(name) && !SKIP_FILE.test(name)) yield p;
  }
}

describe('ADR 046 presentation copy', () => {
  const files: string[] = [];
  for (const root of ROOTS) {
    for (const file of walk(root)) {
      if (SKIP_PREFIXES.some((p) => file.startsWith(p + sep))) continue;
      files.push(file);
    }
  }

  it('scans a non-trivial set of user-facing sources', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it('no user-facing source says "built-in" or "Twenty questions"', () => {
    const violations: string[] = [];
    for (const file of files) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (isCommentLine(line)) return;
        for (const phrase of BANNED) {
          if (phrase.test(line)) violations.push(`${file}:${i + 1}: ${line.trim()}`);
        }
      });
    }
    expect(violations).toEqual([]);
  });
});
