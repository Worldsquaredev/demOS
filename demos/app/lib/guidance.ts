// Optional, contextual tips. "Got it" hides a tip for this browser session;
// "Don't show again" hides it on this device until tips are reset from
// Settings or Help. Stored locally only.
const PREFIX = 'demos.tip.';

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return typeof window === 'undefined' ? fallback : fn();
  } catch {
    return fallback;
  }
}

export function isTipHidden(id: string): boolean {
  return safe(
    () => localStorage.getItem(PREFIX + id) === 'never' || sessionStorage.getItem(PREFIX + id) === 'dismissed',
    true
  );
}

export function dismissTip(id: string) {
  safe(() => sessionStorage.setItem(PREFIX + id, 'dismissed'), undefined);
}

export function neverShowTip(id: string) {
  safe(() => localStorage.setItem(PREFIX + id, 'never'), undefined);
}

export function resetTips() {
  safe(() => {
    for (const store of [localStorage, sessionStorage]) {
      Object.keys(store)
        .filter((k) => k.startsWith(PREFIX))
        .forEach((k) => store.removeItem(k));
    }
  }, undefined);
}
