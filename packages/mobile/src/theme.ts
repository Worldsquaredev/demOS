/**
 * demOS mobile design tokens — a faithful port of the site themes in
 * demos/app/globals.css. Light ":root" is "Open clarity"; dark ".dark"
 * is "Immersive depth". Values are the same HSL triplets, converted to
 * hex at load (RN accepts no `hsl(var(--t)/a)` custom-property form).
 *
 * Contrast expectations are ported by hand from
 * demos/app/lib/design-contrast.test.ts: body/label text ≥ 4.5:1 on its
 * surface, input borders and focus rings ≥ 3:1 against the surface
 * behind them. `luminance`/`contrast` exist so Jest can check the same
 * pairs without React Native.
 */
import { useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';

/** Loaded lazily: this module is also imported by pure token tests that run
 *  without a React Native runtime, so the native AsyncStorage module must not
 *  be touched at import time. */
type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};
const storage = (): Storage => require('@react-native-async-storage/async-storage').default;

/** hsl triplet (deg, %, %) → #rrggbb. */
export function hsl(h: number, s: number, l: number): string {
  const sat = s / 100, lig = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) =>
    lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}

/** WCAG relative luminance of a #rrggbb colour. */
export function luminance(hex: string): number {
  const n = hex.replace('#', '');
  const ch = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** WCAG contrast ratio between two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Minimum touch target (dp) for every control. */
export const TOUCH = 48;

export interface Theme {
  scheme: 'light' | 'dark';
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  popover: string;
  popoverForeground: string;
  surface2: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  destructive: string;
  destructiveForeground: string;
  link: string;
  border: string;
  input: string;
  ring: string;
  success: string;
  warning: string;
  info: string;
  /** Faint top-edge highlight that stands in for the web's inset
   *  `--highlight` shadow (drawn as the card's top border). */
  highlight: string;
  brand: {
    navy: string; blue: string; electric: string; violet: string;
    teal: string; amber: string; coral: string;
  };
}

export const light: Theme = {
  scheme: 'light',
  background: hsl(230, 45, 98),
  foreground: hsl(231, 48, 12),
  card: hsl(0, 0, 100),
  cardForeground: hsl(231, 48, 12),
  popover: hsl(0, 0, 100),
  popoverForeground: hsl(231, 48, 12),
  surface2: hsl(230, 40, 96),
  primary: hsl(262, 70, 50),
  primaryForeground: hsl(0, 0, 100),
  secondary: hsl(230, 38, 94),
  secondaryForeground: hsl(231, 48, 16),
  muted: hsl(230, 33, 95),
  mutedForeground: hsl(230, 18, 40),
  accent: hsl(262, 72, 96),
  accentForeground: hsl(262, 62, 38),
  destructive: hsl(0, 72, 46),
  destructiveForeground: hsl(0, 0, 100),
  link: hsl(262, 70, 46),
  border: hsl(230, 30, 89),
  input: hsl(230, 14, 58),
  ring: hsl(222, 92, 52),
  success: hsl(166, 82, 25),
  warning: hsl(31, 92, 33),
  info: hsl(214, 84, 42),
  highlight: 'rgba(255,255,255,0.7)',
  brand: {
    navy: hsl(231, 62, 9),
    blue: hsl(226, 92, 58),
    electric: hsl(199, 100, 50),
    violet: hsl(262, 83, 62),
    teal: hsl(170, 72, 42),
    amber: hsl(38, 96, 55),
    coral: hsl(16, 92, 60),
  },
};

export const dark: Theme = {
  scheme: 'dark',
  background: hsl(231, 55, 6),
  foreground: hsl(228, 60, 96),
  card: hsl(231, 46, 10),
  cardForeground: hsl(228, 60, 96),
  popover: hsl(231, 44, 11),
  popoverForeground: hsl(228, 60, 96),
  surface2: hsl(231, 40, 14),
  primary: hsl(258, 92, 76),
  primaryForeground: hsl(231, 55, 8),
  secondary: hsl(231, 36, 16),
  secondaryForeground: hsl(228, 60, 94),
  muted: hsl(231, 36, 14),
  mutedForeground: hsl(228, 24, 72),
  accent: hsl(258, 40, 20),
  accentForeground: hsl(258, 95, 88),
  destructive: hsl(0, 84, 66),
  destructiveForeground: hsl(231, 55, 8),
  link: hsl(258, 95, 80),
  border: hsl(231, 32, 20),
  input: hsl(231, 20, 48),
  ring: hsl(199, 100, 60),
  success: hsl(162, 68, 56),
  warning: hsl(38, 95, 64),
  info: hsl(210, 95, 72),
  highlight: 'rgba(255,255,255,0.06)',
  brand: {
    navy: hsl(231, 62, 9),
    blue: hsl(226, 92, 58),
    electric: hsl(199, 100, 50),
    violet: hsl(262, 83, 62),
    teal: hsl(170, 72, 42),
    amber: hsl(38, 96, 55),
    coral: hsl(16, 92, 60),
  },
};

/** --radius: 1rem (16px); radius-sm ≈ 12; pills/chips use radius-full. */
export const radius = { lg: 16, sm: 12, full: 999 } as const;

/** RN can't paint CSS shadows; Android elevation approximates the
 *  site's soft navy layers. Keep it subtle — 1, no more. */
export const elevation = { card: 1 } as const;

export type ThemePreference = 'light' | 'dark' | 'system';

const THEME_PREF_KEY = 'demos.theme.pref.v1';
let themePref: ThemePreference = 'system';
let prefLoaded = false;
const prefListeners = new Set<() => void>();

export function getThemePreference(): ThemePreference {
  return themePref;
}

export async function setThemePreference(p: ThemePreference): Promise<void> {
  themePref = p;
  try { await storage().setItem(THEME_PREF_KEY, p); } catch { /* best-effort */ }
  prefListeners.forEach(l => l());
}

function usePrefState(): ThemePreference {
  const [pref, setPref] = useState(themePref);
  useEffect(() => {
    if (!prefLoaded) {
      prefLoaded = true;
      void storage().getItem(THEME_PREF_KEY)
        .then(raw => {
          if (raw === 'light' || raw === 'dark' || raw === 'system') themePref = raw;
          prefListeners.forEach(l => l());
        })
        .catch(() => {});
    }
    const l = () => setPref(themePref);
    prefListeners.add(l);
    return () => { prefListeners.delete(l); };
  }, []);
  return pref;
}

export function useThemePreference(): ThemePreference {
  return usePrefState();
}

export function useTheme(): Theme {
  const os = useColorScheme();
  const pref = usePrefState();
  const effective = pref === 'system' ? os : pref;
  return effective === 'light' ? light : dark;
}
