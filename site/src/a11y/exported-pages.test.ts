/**
 * Accessibility proof for the static export.
 *
 * Runs axe-core (WCAG 2.0/2.1 A+AA + best-practice rules, which is also the
 * rule set Lighthouse's accessibility category uses) over every prerendered
 * page in out/. jsdom has no layout engine, so color-contrast checks are
 * skipped here — contrast is covered instead by contrast.test.ts, which
 * enforces the same WCAG thresholds on the token triplets directly.
 *
 * Requires `npm run build` first. If out/ is missing the suite reports
 * pending rather than pretending a pass. The Lighthouse a11y score itself
 * still needs an owner run in a real browser (see README).
 */
import { existsSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { JSDOM } from 'jsdom';
import axe from 'axe-core';

const OUT = join(__dirname, '..', '..', 'out');

function htmlFiles(dir: string, prefix = ''): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (entry.name === '_next') continue;
      out.push(...htmlFiles(join(dir, entry.name), rel));
    } else if (entry.name.endsWith('.html')) {
      out.push(rel);
    }
  }
  return out;
}

const pages = existsSync(OUT) ? htmlFiles(OUT) : [];
const suite = pages.length ? describe : describe.skip;

suite('axe on exported pages', () => {
  it.each(pages)('%s has no WCAG A/AA or best-practice violations', async (rel) => {
    const html = readFileSync(join(OUT, rel), 'utf8');
    const dom = new JSDOM(html);
    const g = globalThis as any;
    const prev = { window: g.window, document: g.document };
    g.window = dom.window;
    g.document = dom.window.document;
    try {
      const results = await axe.run(dom.window.document.documentElement, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'best-practice'] },
        // jsdom has no layout/style engine; contrast is enforced by
        // contrast.test.ts on the token triplets instead.
        rules: { 'color-contrast': { enabled: false } },
      });
      const violations = results.violations.map(
        (v) => `${v.id}: ${v.help} (${v.nodes.length} node(s))`
      );
      expect(violations).toEqual([]);
    } finally {
      g.window = prev.window;
      g.document = prev.document;
    }
  });
});
