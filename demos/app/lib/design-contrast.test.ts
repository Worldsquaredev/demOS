import { readFileSync } from "fs";
import { join } from "path";

/**
 * Design-token contrast guard (WCAG 2.2). Both themes must stay comfortable
 * for extended reading: text pairs need 4.5:1 (AA); focus rings and input
 * boundaries need 3:1 (non-text contrast, SC 1.4.11).
 */
const css = readFileSync(join(__dirname, "..", "globals.css"), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Missing ${selector} block`);
  const body = css.slice(start, css.indexOf("}", start));
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
  return vars;
}

const light = block(":root");
const dark = { ...light, ...block(".dark") };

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

// Composite a tint (e.g. bg-success/10) over a surface.
const blend = (fg: RGB, bg: RGB, alpha: number): RGB =>
  [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha)) as RGB;

const TEXT_PAIRS: Array<[string, string]> = [
  ["foreground", "background"],
  ["foreground", "card"],
  ["foreground", "surface-2"],
  ["card-foreground", "card"],
  ["popover-foreground", "popover"],
  ["muted-foreground", "background"],
  ["muted-foreground", "card"],
  ["muted-foreground", "muted"],
  ["primary-foreground", "primary"],
  ["secondary-foreground", "secondary"],
  ["accent-foreground", "accent"],
  ["destructive-foreground", "destructive"],
  ["primary", "background"],
  ["primary", "card"],
  ["link", "background"],
  ["link", "card"],
  ["success", "card"],
  ["warning", "card"],
  ["info", "card"],
  ["destructive", "card"],
];

const NON_TEXT_PAIRS: Array<[string, string]> = [
  ["ring", "background"],
  ["ring", "card"],
  ["input", "card"],
  ["input", "background"],
];

describe.each([
  ["light", light],
  ["dark", dark],
])("%s theme contrast", (_name, vars) => {
  const rgb = (token: string) => hslToRgb(vars[token]);

  it.each(TEXT_PAIRS)("%s on %s meets 4.5:1", (fg, bg) => {
    expect(ratio(rgb(fg), rgb(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(NON_TEXT_PAIRS)("%s against %s meets 3:1", (fg, bg) => {
    expect(ratio(rgb(fg), rgb(bg))).toBeGreaterThanOrEqual(3);
  });

  it.each(["success", "warning", "info", "primary", "destructive"])(
    "%s text on its own 12%% tint meets 4.5:1",
    (token) => {
      const tint = blend(rgb(token), rgb("card"), 0.12);
      expect(ratio(rgb(token), tint)).toBeGreaterThanOrEqual(4.5);
    }
  );
});
