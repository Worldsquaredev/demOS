import { readFileSync } from 'fs';
import { join } from 'path';
import { parseChangelog, publishedEntries } from './lib/changelog';
import { PUBLICATION, wording } from './lib/publication';
import { introduceContent, insertExample, exampleShareText, faqShareText } from './lib/introduce-content';
import { SITE_URL } from './lib/site-facts';

const doc = parseChangelog(readFileSync(join(__dirname, '..', '..', 'CHANGELOG.md'), 'utf8'));
const latest = publishedEntries(doc)[0];

describe('publication facts and the wording they allow', () => {
  it('before the source is public: no "open source", no source, license or name-policy links', () => {
    const w = wording('0.1.6', { sourcePublic: false, teamOnlyTesting: true });
    expect(w.trustLine).toBe('Free · No ads or data mining');
    expect(w.toolForEveryone).toBe('Free to use and guided by a public Charter, demOS is being developed for the benefit of everyone.');
    expect([w.sourceUrl, w.licenseUrl, w.trademarkUrl, w.docsUrl]).toEqual([null, null, null, null]);
  });

  it('before the scanner-free release: the tracking sentence is not used', () => {
    expect(wording('0.1.6').dataSentence).toBe('demOS has no advertising.');
    expect(wording('0.1.6').scannerFree).toBe(false);
    expect(wording(PUBLICATION.scannerFreeFrom).dataSentence).toBe('demOS operates without advertising, tracking or data mining.');
  });

  it('once both are true: the approved wording and links', () => {
    const w = wording('0.1.7', { sourcePublic: true, teamOnlyTesting: true });
    expect(w.trustLine).toBe('Free · Open source · No ads or data mining');
    expect(w.toolForEveryone).toMatch(/^Free to use, open source and guided by a public Charter/);
    expect(w.sourceUrl).toBe('https://github.com/Worldsquaredev/demOS');
    expect(w.trademarkUrl).toBe('https://github.com/Worldsquaredev/demOS/blob/main/TRADEMARKS.md');
  });

  it('the switch and the release record agree: an open-source release is published only with a public source', () => {
    const openSourceRelease = publishedEntries(doc).some((e) => /open source/i.test(e.headline));
    if (openSourceRelease) expect(PUBLICATION.sourcePublic).toBe(true);
    expect(latest).toBeDefined();
  });
});

describe('Introduce demOS to your group', () => {
  const c = introduceContent({ sourcePublic: false, teamOnlyTesting: true });
  const open = introduceContent({ sourcePublic: true, teamOnlyTesting: false });
  const all = (x: typeof c) => [...x.messages.map((m) => m.text), ...x.faqs.flatMap((g) => g.items.flatMap((f) => [f.q, ...f.a]))].join('\n');

  it('has 3 messages, 5 examples and 14 questions in 4 groups', () => {
    expect(c.messages.map((m) => m.label)).toEqual(['Short', 'Conversational', 'Formal']);
    expect(c.examples).toHaveLength(5);
    expect(c.faqs.map((g) => g.title)).toEqual(['Getting started', 'Working together', 'Privacy and trust', 'Development and reliability']);
    expect(c.faqs.flatMap((g) => g.items).map((f) => f.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  });

  it('every message ends with the one site address and still holds its closing line', () => {
    for (const m of [...c.messages, ...open.messages]) {
      expect(m.text.endsWith(SITE_URL)).toBe(true);
      expect(m.text.split(SITE_URL)).toHaveLength(2);
      expect(m.text).toContain(m.closing);
    }
  });

  it('says "open source" only when the source is public', () => {
    expect(all(c)).not.toMatch(/open.source/i);
    expect(all(open)).toMatch(/open source/);
    expect(open.faqs[2].items[3].a[0]).toMatch(/^demOS is an independent, open-source project/);
    expect(c.faqs[2].items[3].a[0]).toMatch(/^demOS is an independent project guided by a public Charter\./);
  });

  it('while testing is limited to the team: no invitation to pilot, and no reliance for official decisions', () => {
    expect(c.faqs[0].items[3].a[0]).toContain('The current testing program is limited to the development team.');
    expect(c.faqs[0].items[3].a[0]).not.toContain('experiment with a few members');
    expect(c.faqs[3].items[1].a[0]).toMatch(/^Use your established procedures for official decisions and elections\./);
    expect(open.faqs[3].items[1].a[0]).toMatch(/^While demOS is in Beta, we recommend/);
    expect(c.faqs[3].items[2].q).toBe('How can we report a problem?');
    expect(c.faqs[3].items[2].reportLink).toBe(true);
  });

  it('adds an example before the closing line, once, without touching edits or the address', () => {
    const m = c.messages[1];
    const edited = m.text.replace('I came across', 'Friends, I came across');
    const r = insertExample(edited, c.examples[0].text, m.closing);
    expect(r.added).toBe(true);
    expect(r.text).toContain('Friends, I came across');
    expect(r.text.indexOf(c.examples[0].text)).toBeLessThan(r.text.indexOf(m.closing));
    expect(r.text.split(SITE_URL)).toHaveLength(2);
    expect(insertExample(r.text, c.examples[0].text, m.closing)).toEqual({ text: r.text, added: false });
  });

  it('when the closing line was edited away, the example goes before the address, or at the end', () => {
    const m = c.messages[0];
    const noClosing = m.text.replace(m.closing, 'Thoughts?');
    const r = insertExample(noClosing, 'An example.', m.closing);
    expect(r.text.indexOf('An example.')).toBeLessThan(r.text.indexOf(SITE_URL));
    expect(r.text).toContain('Thoughts?');
    expect(insertExample('Just my words', 'An example.', m.closing).text).toBe('Just my words\n\nAn example.');
    expect(insertExample('', 'An example.', m.closing).text).toBe('An example.');
    expect(insertExample(m.text, '   ', m.closing).added).toBe(false);
  });

  it('shared examples and answers carry the question context and the site address once', () => {
    expect(exampleShareText('Imagine.')).toBe(`Imagine.\n\n${SITE_URL}`);
    expect(exampleShareText(`Imagine. ${SITE_URL}`)).toBe(`Imagine. ${SITE_URL}`);
    const f = c.faqs[3].items[2];
    const t = faqShareText(f);
    expect(t.startsWith(f.q)).toBe(true);
    expect(t).toContain('Windows: Help → Report a problem');
    expect(t.endsWith(SITE_URL)).toBe(true);
  });
});

it('describes connections from any network only once the latest release has them (0.1.7)', () => {
  expect(wording('0.1.6').anywhere).toBe(false);
  expect(wording('0.1.7').anywhere).toBe(true);
  expect(wording('0.1.10').anywhere).toBe(true);
});
