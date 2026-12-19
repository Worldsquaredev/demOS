import { readFileSync } from 'fs';
import { join } from 'path';

const FILES = [
  join(__dirname, '../../../site/src/components/report.tsx'),
  join(__dirname, '../components/help/report-problem.tsx'),
  join(__dirname, '../../../packages/mobile/src/screens/bug-report.tsx'),
];

describe('report contact placeholder', () => {
  it.each(FILES)('%s asks for an email only', (file) => {
    const src = readFileSync(file, 'utf8');
    expect(src).toContain('Email if you want a follow-up');
    expect(src).not.toContain('Email or handle');
  });
});
