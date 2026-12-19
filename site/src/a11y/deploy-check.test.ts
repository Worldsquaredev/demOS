/**
 * Runs scripts/deploy-check.mjs against the built export when out/ exists.
 * If the export hasn't been built yet the test reports pending — the script
 * itself is the gate (`npm run deploy-check`, run after `npm run build`).
 */
import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';

const OUT = join(__dirname, '..', '..', 'out');
const SCRIPT = join(__dirname, '..', '..', 'scripts', 'deploy-check.mjs');
const run = existsSync(OUT) ? it : it.skip;

run('deploy-check passes on the built export', () => {
  const out = execFileSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  expect(out).toContain('deploy-check passed');
});
