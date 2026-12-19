import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * The Global-community "binds nothing" notices were removed everywhere
 * (Charter Art. III: gauge-support copy overstated what a global poll
 * cannot do). This test fails if any of the old phrases come back.
 */
const BANNED = ['binds nothing', 'bind nothing', 'nothing is decided here', 'non-binding', 'title="Global community"'];

const FILES = [
  'components/polls/gpoll-body.tsx',
  'components/polls/poll-vote-body.tsx',
  'elections/[id]/page.tsx',
  'proposals/[id]/page.tsx',
  'communities/[id]/page.tsx',
  'lib/hybrid-storage-community.ts',
  'lib/feature-status.ts',
  'components/help/report-problem.tsx',
];

const MOBILE_FILES = [
  'screens/gpoll-body.tsx',
  'screens/vote-body.tsx',
  'screens/vote.tsx',
  'screens/proposal.tsx',
  'screens/community.tsx',
  'screens/settings.tsx',
  'node/api/communities.ts',
  'node/api/elections.ts',
];

const appRoot = join(__dirname, '..');
const mobileRoot = join(__dirname, '../../../packages/mobile/src');

describe('no Global "binds nothing" notices remain', () => {
  it.each(FILES)('app/%s', (file) => {
    const src = readFileSync(join(appRoot, file), 'utf8');
    for (const phrase of BANNED) expect(src).not.toContain(phrase);
  });
  it.each(MOBILE_FILES)('mobile %s', (file) => {
    const src = readFileSync(join(mobileRoot, file), 'utf8');
    for (const phrase of BANNED) expect(src).not.toContain(phrase);
  });
  it('site feature-status copy is clean too', () => {
    const src = readFileSync(join(__dirname, '../../../site/src/lib/feature-status.ts'), 'utf8');
    for (const phrase of BANNED) expect(src).not.toContain(phrase);
  });
});
