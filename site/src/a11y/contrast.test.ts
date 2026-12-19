import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Site design-token contrast guard — same WCAG 2.2 thresholds as the app's
 * demos/app/lib/design-contrast.test.ts (text pairs ≥ 4.5:1 AA; focus ring
 * and input boundaries ≥ 3:1, SC 1.4.11), run against site/app/globals.css,
 * which ports the same light/dark token triplets. Keep this green whenever
 * the site tokens change so both themes stay readable.
 */
const css = readFileSync(join(__dirname, '..', '..', 'app', 'globals.css'), 'utf8');

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Missing ${selector} block`);
  const body = css.slice(start, css.indexOf('}', start));
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
  return vars;
}

const light = block(':root');
const dark = { ...light, ...block('.dark') };

type RGB = [number, number, number];

function hslToRgb(value: string): RGB {
  const m = value.match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
  if (!m) throw new Error(`Not an HSL triplet: ${value}`);
  const h = Number(m[1]) / 360;
  const s = Number(m[2]) / 100;
  const l = Number(m[3]) / 100;
  const hue = (t: number) => {
    const p = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const q = 2 * l - p;
    t = (t + 1) % 1;
    if (t < 1 / 6) return q + (p - q) * 6 * t;
    if (t < 1 / 2) return p;
    if (t < 2 / 3) return q + (p - q) * (2 / 3 - t) * 6;
    return q;
  };
  return s === 0 ? [l, l, l] : [hue(h + 1 / 3), hue(h), hue(h - 1 / 3)];
}

const luminance = ([r, g, b]: RGB) => {
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

const ratio = (a: RGB, b: RGB) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const blend = (fg: RGB, bg: RGB, alpha: number): RGB =>
  [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha)) as RGB;

// Pairs actually rendered by the site: body/card/callout text, nav and badge
// text on muted surfaces, links on every surface they appear on, the brand
// button and skip link (primary-foreground on primary), status text on cards.
const TEXT_PAIRS: Array<[string, string]> = [
  ['foreground', 'background'],
  ['foreground', 'card'],
  ['foreground', 'surface-2'],
  ['card-foreground', 'card'],
  ['muted-foreground', 'background'],
  ['muted-foreground', 'card'],
  ['muted-foreground', 'surface-2'],
  ['muted-foreground', 'muted'],
  ['primary-foreground', 'primary'],
  ['accent-foreground', 'accent'],
  ['destructive-foreground', 'destructive'],
  ['link', 'background'],
  ['link', 'card'],
  ['link', 'surface-2'],
  ['info', 'surface-2'],
  ['warning', 'surface-2'],
];

// Same scope as the app test: focus rings and input boundaries need 3:1
// (SC 1.4.11). Hairline card borders are decorative separators, not
// meaningful UI boundaries, so they are not held to 3:1.
const NON_TEXT_PAIRS: Array<[string, string]> = [
  ['ring', 'background'],
  ['ring', 'card'],
  ['input', 'card'],
  ['input', 'background'],
];

describe.each([
  ['light', light],
  ['dark', dark],
])('%s theme contrast', (_name, vars) => {
  const rgb = (token: string) => hslToRgb(vars[token]);

  it.each(TEXT_PAIRS)('%s on %s meets 4.5:1', (fg, bg) => {
    expect(ratio(rgb(fg), rgb(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(NON_TEXT_PAIRS)('%s against %s meets 3:1', (fg, bg) => {
    expect(ratio(rgb(fg), rgb(bg))).toBeGreaterThanOrEqual(3);
  });

  it.each(['primary', 'destructive'])(
    '%s text on its own 12% tint over card meets 4.5:1',
    (token) => {
      const tint = blend(rgb(token), rgb('card'), 0.12);
      expect(ratio(rgb(token), tint)).toBeGreaterThanOrEqual(4.5);
    }
  );
});
