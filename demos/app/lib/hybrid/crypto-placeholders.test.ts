import { readFileSync } from 'fs';
import { join } from 'path';

it.each(['crypto-utils.ts', 'crypto-utils.viem.ts'])('does not expose fake hash or proof APIs in %s', file => {
  const source = readFileSync(join(__dirname, file), 'utf8');
  expect(source).not.toMatch(/static\s+async\s+(hashData|createProof|verifyProof)\s*\(/);
});
