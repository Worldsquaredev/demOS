import { readFileSync } from 'fs';
import { join } from 'path';
import { parseChangelog, plain, publishedEntries, validateChangelog, dateLabel } from './lib/changelog';

const md = readFileSync(join(__dirname, '..', '..', 'CHANGELOG.md'), 'utf8');
const doc = parseChangelog(md);
const entry = (v: string) => doc.entries.find((e) => e.version === v)!;

describe('CHANGELOG.md (one record per version for the site and the release notes)', () => {
  it('has a title, an intro, and every version from 0.1.0, newest first', () => {
    expect(doc.title).toBe("What's new in demOS");
    expect(doc.intro.length).toBeGreaterThan(0);
    const versions = doc.entries.map((e) => e.version);
    expect(versions.at(-1)).toBe('0.1.0');
    for (const v of ['0.1.0', '0.1.1', '0.1.2', '0.1.3', '0.1.4', '0.1.5', '0.1.6']) expect(versions).toContain(v);
  });

  it('passes build-time validation: order, dates, one draft at most, headline and summary', () => {
    expect(validateChangelog(doc)).toEqual([]);
  });

  it('validation names what is wrong', () => {
    const bad = parseChangelog('# t\n\n## 0.1.2 (draft)\n\n> Summary: s\n\n## 0.1.3 (yesterday)\n\n> Headline: h\n');
    const problems = validateChangelog(bad).join('\n');
    expect(problems).toContain('0.1.2: needs a Headline');
    expect(problems).toContain('0.1.3: entries must be newest first');
    expect(problems).toContain('0.1.3: a published entry needs a date');
    expect(problems).toContain('0.1.3: needs a Summary');
    expect(() => parseChangelog('# t\n\n## 0.1.0 (1 May 2026)\n\n> Sumary: typo\n')).toThrow('unknown line');
  });

  it('a draft is never a published entry', () => {
    const drafts = doc.entries.filter((e) => e.draft);
    expect(drafts.length).toBeLessThanOrEqual(1);
    expect(publishedEntries(doc).some((e) => e.draft)).toBe(false);
    expect(publishedEntries(doc).length).toBe(doc.entries.length - drafts.length);
    const withDraft = parseChangelog('# t\n\n## 0.2.0 (draft, not released)\n\n> Headline: Secret\n> Summary: s\n\n## 0.1.0 (1 May 2026)\n\n> Headline: h\n> Summary: s\n');
    expect(publishedEntries(withDraft).map((e) => e.version)).toEqual(['0.1.0']);
  });

  it('every entry has content, and no em dashes (house style)', () => {
    for (const e of doc.entries) expect(e.blocks.length + e.summary.length).toBeGreaterThan(0);
    expect(md).not.toMatch(/\u2014/);
  });

  it('0.1.6 carries the approved headline, summary, three highlights and two notices', () => {
    const e = entry('0.1.6');
    expect(e.headline).toBe('More ways to govern together');
    expect(e.dateLabel).toBe('December 16, 2026');
    expect(plain(e.summary)).toMatch(/^Communities can now establish their own rules/);
    expect(e.highlights.map((h) => plain(h).split('.')[0])).toEqual(['Decide on your own terms', 'Develop ideas together', 'Stay accountable']);
    expect(e.notices.map((n) => n.title)).toEqual(['Before you update', 'Global polls have been reset']);
    expect(e.blocks[0]).toEqual({ kind: 'heading', text: 'Before you update' });
    expect(e.blocks[1].kind).toBe('list');
    expect(e.record).toBe('https://github.com/Worldsquaredev/demOS-releases/releases/tag/v0.1.6-beta.9');
  });

  it('keeps the provenance of 0.1.0 to 0.1.2 and claims no public record for them', () => {
    for (const v of ['0.1.0', '0.1.1', '0.1.2']) {
      expect(entry(v).provenance).toContain('reconstructed these notes from the project history');
      expect(entry(v).record).toBe('');
    }
    for (const v of ['0.1.3', '0.1.4', '0.1.5']) expect(entry(v).record).toContain('/demOS-releases/releases/tag/v');
  });

  it('formats dates for display and leaves other notes alone', () => {
    expect(dateLabel('7 December 2026')).toBe('December 7, 2026');
    expect(dateLabel('draft, not released')).toBe('draft, not released');
  });
});
