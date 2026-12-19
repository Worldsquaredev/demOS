/**
 * The mobile port of demos/app/lib/design-contrast.test.ts: the same
 * pairs the site guards — body/label text ≥ 4.5:1 on its surface, and
 * input borders + focus rings ≥ 3:1 against the surface behind them —
 * asserted on the hex values src/theme.ts computes from globals.css.
 */
import { light, dark, contrast, type Theme } from '../theme';

const TEXT_MIN = 4.5;
const LINE_MIN = 3.0;

function pairs(t: Theme) {
  return {
    'foreground/background': contrast(t.foreground, t.background),
    'foreground/card': contrast(t.foreground, t.card),
    'muted-foreground/background': contrast(t.mutedForeground, t.background),
    'muted-foreground/card': contrast(t.mutedForeground, t.card),
    'primary-foreground/primary': contrast(t.primaryForeground, t.primary),
    'secondary-foreground/secondary': contrast(t.secondaryForeground, t.secondary),
    'accent-foreground/accent': contrast(t.accentForeground, t.accent),
    'destructive-foreground/destructive': contrast(t.destructiveForeground, t.destructive),
    'destructive (text)/card': contrast(t.destructive, t.card),
    'warning (text)/card': contrast(t.warning, t.card),
    'info (text)/accent': contrast(t.info, t.accent),
    'success (text)/background': contrast(t.success, t.background),
    'link/background': contrast(t.link, t.background),
    'link/card': contrast(t.link, t.card),
  };
}

function linePairs(t: Theme) {
  return {
    'input/background': contrast(t.input, t.background),
    'input/card': contrast(t.input, t.card),
    'ring/background': contrast(t.ring, t.background),
    'ring/card': contrast(t.ring, t.card),
  };
}

describe.each([['light', light], ['dark', dark]] as const)('%s theme', (name, t) => {
  it.each(Object.entries(pairs(t)))('text pair %s ≥ 4.5:1', (_k, ratio) => {
    expect(ratio).toBeGreaterThanOrEqual(TEXT_MIN);
  });
  it.each(Object.entries(linePairs(t)))('line pair %s ≥ 3:1', (_k, ratio) => {
    expect(ratio).toBeGreaterThanOrEqual(LINE_MIN);
  });
});
