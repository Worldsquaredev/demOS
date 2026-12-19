import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Collect every .ts file under src/ (node, screens, vendor, helpers). */
function* tsFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue;
      yield* tsFiles(path);
    } else if (name.endsWith('.ts') || name.endsWith('.tsx')) yield path;
  }
}

describe('Hermes runtime compatibility', () => {
  // RN Hermes has no AbortSignal.timeout — calls throw on-device while
  // Jest (Node) happily resolves them. link.ts and kit.ts show the
  // established manual-AbortController fallback pattern.
  it('does not call AbortSignal.timeout outside guarded fallbacks', () => {
    const src = join(__dirname, '..');
    const offenders: string[] = [];
    for (const file of tsFiles(src)) {
      if (file.includes('kit.ts')) continue; // guarded by a runtime check
      const text = readFileSync(file, 'utf8');
      if (/AbortSignal\.timeout\(/.test(text)) offenders.push(file.slice(src.length + 1));
    }
    expect(offenders).toEqual([]);
  });
});
