'use client';

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Monitor, Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';

const OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
] as const;

/** Explicit Light / Dark / System preference (persisted by next-themes). */
export function ThemeSwitcher({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const current = mounted ? theme ?? 'system' : undefined;

  return (
    <div
      role="radiogroup"
      aria-label="Appearance"
      className={cn('inline-flex items-center gap-1 rounded-xl bg-muted p-1', className)}
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const checked = current === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={compact ? label : undefined}
            onClick={() => setTheme(value)}
            className={cn(
              'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg text-sm font-medium text-muted-foreground transition-[color,background-color,box-shadow] duration-2 hover:text-foreground focus-ring',
              compact ? 'w-9' : 'flex-1 px-3',
              checked && 'bg-card text-foreground shadow-sm'
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {!compact && label}
          </button>
        );
      })}
    </div>
  );
}

/** Keeps the browser UI color in step with the chosen theme. */
export function ThemeColorSync() {
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    if (!resolvedTheme) return;
    const color = resolvedTheme === 'dark' ? '#070b1f' : '#f7f8fd';
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', color));
  }, [resolvedTheme]);
  return null;
}
