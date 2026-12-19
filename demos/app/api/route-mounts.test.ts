// App-router stubs must re-export the real handlers in api/ — a route
// without a stub is unreachable (404) even though its source exists.
import fs from 'node:fs';
import path from 'node:path';

const APP_ROOT = path.join(__dirname, '..');
const STUBBED = [
  'api/proposals/[id]/challenge',
  'api/proposals/[id]/challenge-support',
  'api/proposals/[id]/follow',
  'api/proposals/[id]/follow-through',
  'api/polls/[id]/argument',
  'api/challenges/[id]/support',
];

const methods = (file: string) =>
  [...fs.readFileSync(file, 'utf8').matchAll(/export async function (GET|POST|DELETE|PATCH)/g)]
    .map((m) => m[1]);

describe('app/api route stubs (5b governance)', () => {
  for (const route of STUBBED) {
    test(`${route} stub exists and re-exports every handler`, () => {
      const stubPath = path.join(APP_ROOT, 'app', route, 'route.ts');
      const srcPath = path.join(APP_ROOT, route, 'route.ts');
      expect(fs.existsSync(stubPath)).toBe(true);
      const stub = fs.readFileSync(stubPath, 'utf8');
      for (const m of methods(srcPath)) {
        expect(stub).toContain(m);
      }
    });
  }
});
