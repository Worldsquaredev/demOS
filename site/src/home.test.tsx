import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'fs';
import { join } from 'path';
import { BENEFITS, HERO_GROUPS, HomeSections, STEPS, USE_CASES, trustCards } from './components/home';
import { SiteShell } from './components/shell';
import { parseChangelog, publishedEntries } from './lib/changelog';
import { wording } from './lib/publication';
import { OPTIONS } from './lib/demo';

jest.mock('./components/site-nav', () => ({ SiteNav: () => null }));
jest.mock('../../demos/app/public/logo-color.png', () => ({ src: '/logo.png' }));

const doc = parseChangelog(readFileSync(join(__dirname, '..', '..', 'CHANGELOG.md'), 'utf8'));
const latest = publishedEntries(doc)[0];
const BEFORE = wording('0.1.6', { sourcePublic: false, teamOnlyTesting: true });
const AFTER = wording('0.1.7', { sourcePublic: true, teamOnlyTesting: false });
// The site before the open-source release showed 0.1.6 as its latest entry.
const previous = publishedEntries(doc).find((e) => e.version === '0.1.6')!;
const render = (w = wording(latest.version)) => renderToStaticMarkup(<HomeSections latest={w === BEFORE ? previous : latest} wording={w} />);
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
/** The Charter is quoted in full in its dialog and says "open-source" itself; leave it out of wording checks. */
const withoutCharter = (html: string) => html.replace(/<dialog class="charter-dialog" aria-labelledby="charter-dialog-title"[\s\S]*?<\/dialog>/g, '');

describe('homepage content (website brief, 2026-12-17)', () => {
  const html = render();
  const t = text(html);

  it('has the approved counts: 9 groups, 6 benefits, 4 stages, 6 trust cards, 5 organizations, 3 ballot choices', () => {
    expect(HERO_GROUPS).toHaveLength(9);
    expect(BENEFITS).toHaveLength(6);
    expect(STEPS).toHaveLength(4);
    expect(trustCards(BEFORE)).toHaveLength(6);
    expect(USE_CASES).toHaveLength(5);
    expect(OPTIONS).toHaveLength(3);
  });

  it('follows the page order', () => {
    const order = ['id="hero-title"', 'id="possible"', 'id="how-it-works"', 'id="trust"', 'The network is us.', 'id="today"', 'id="demo"', 'id="looking-ahead"', 'Bring your group in'];
    const at = order.map((s) => html.indexOf(s));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('removed what the brief removed', () => {
    expect(html).not.toContain('where-today');
    expect(t).not.toContain('What works today');
    expect(t).not.toContain('Watch a decision happen');
    expect(t).not.toContain('What you can do today');
    // Global stays out of the pitch; the release notice inside the What's new panel is required and stays.
    expect(text(html.replace(/<dialog[\s\S]*?<\/dialog>/g, ''))).not.toMatch(/Global poll/);
  });

  it('uses "Built to earn trust" as a heading once, and gives Try it now an accessible name', () => {
    expect(html.match(/<h2[^>]*>Built to earn trust<\/h2>/g)).toHaveLength(1);
    expect(html).toMatch(/<section id="demo" aria-labelledby="demo-title"/);
    expect(html).toMatch(/<h2 id="demo-title"[^>]*>Try it now<\/h2>/);
  });

  it('questions are native disclosures, closed by default, with their answers in the page', () => {
    const qa = html.match(/<details class="qa[^"]*"/g) ?? [];
    expect(qa.length).toBeGreaterThanOrEqual(18);
    expect(html).not.toMatch(/<details class="qa[^"]*" open/);
    expect(t).toContain('What is consent?');
    expect(t).toContain('By default, new groups give members 72 hours to respond anonymously.');
    expect(t).toContain('By default, that period is seven days.');
  });

  it('the hero opens the latest published release, never a draft', () => {
    expect(latest.draft).toBe(false);
    expect(t).toContain(`What’s new in ${latest.version}`);
    for (const d of doc.entries.filter((e) => e.draft)) {
      expect(html).not.toContain(d.version);
      expect(t).not.toContain(d.headline);
    }
  });

  it('says only what is true before the source is public and before the scanner-free release', () => {
    const before = text(withoutCharter(render(BEFORE)));
    expect(before).not.toMatch(/open.source/i);
    expect(before).toContain('demOS has no advertising.');
    expect(before).toContain('sends Google usage and performance data about the scanner');
    expect(before).toContain('This Beta is still being tested by the development team.');
    const after = text(render(AFTER));
    expect(after).toContain('Free · Open source · No ads or data mining');
    expect(after).toContain('demOS operates without advertising, tracking or data mining.');
    // The data-section disclosure is gone; the 0.1.7 release notice may still
    // explain, in the past tense, what the old scanner did.
    expect(after).not.toContain('sends Google usage and performance data about the scanner');
    expect(after).not.toContain('still being tested by the development team');
  });

  it('keeps photo credits and licenses for all five cards', () => {
    for (const u of USE_CASES) {
      expect(u.photo.credit).toBeTruthy();
      expect(u.photo.sourceUrl).toMatch(/^https:\/\/commons\.wikimedia\.org\//);
      expect(u.photo.licenseUrl).toMatch(/^https:\/\/creativecommons\.org\//);
    }
  });
});

describe('footer', () => {
  it('before the source is public: the trust line, the Charter, Report a problem and Return to top; no source links', () => {
    const html = renderToStaticMarkup(<SiteShell wording={BEFORE}>x</SiteShell>);
    const t = text(withoutCharter(html));
    expect(t).toContain('Free · No ads or data mining');
    expect(t).toContain('Read the demOS Charter');
    expect(html).toMatch(/<a [^>]*href="\/report\/?"[^>]*>Report a problem<\/a>/);
    expect(t).toContain('Return to top');
    expect(html).not.toContain('github.com');
    expect(html).not.toContain('/changelog');
  });

  it('once it is public: copyright, license, source and name-and-logo links', () => {
    const html = renderToStaticMarkup(<SiteShell wording={AFTER}>x</SiteShell>);
    expect(html).toContain('© 2025-2026 Josef Sellers and demOS contributors');
    expect(html).toContain('href="https://github.com/Worldsquaredev/demOS"');
    expect(html).toContain('href="https://github.com/Worldsquaredev/demOS/blob/main/TRADEMARKS.md"');
    expect(html).toContain('GNU AGPL v3 or later');
  });
});
